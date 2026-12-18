"""REST endpoints for uploading and downloading note attachments.

Attachments are served at /files/{note-uuid}/{filename}. Their metadata
is stored in the database, the files themselves in the attachments
directory (see attachments_path()), named after the attachment's UUID.
"""

import logging
import os
from collections.abc import Iterable
from pathlib import Path
from typing import Any
from urllib.parse import quote
from uuid import UUID, uuid4

import aiofiles
import aiofiles.os
from starlette.endpoints import HTTPEndpoint
from starlette.requests import Request
from starlette.responses import (
    FileResponse,
    JSONResponse,
    PlainTextResponse,
    Response,
)
from starlette.routing import BaseRoute, Route

from hej.attachment import (
    MAX_FILE_SIZE,
    Attachment,
    attachment_mime_type,
    is_inline_mime_type,
    normalize_filename,
    validate_filename,
)
from hej.auth import authenticate
from hej.db import (
    attachment_exists,
    db_path,
    db_url,
    insert_attachment,
    open_transaction,
    replace_attachment,
    select_attachment,
    select_note,
)
from hej.exc import AuthorizationError, UnknownItemError

LOGGER = logging.getLogger(__name__)


def attachments_path(database: Path | None = None) -> Path:
    """Return the directory where attachment files are stored.

    This is HEJ_ATTACHMENTS_PATH if set. Otherwise, it's a directory next
    to the database, named after the database file with an "-attachments"
    suffix, e.g. "/app/data/hej-attachments" for "/app/data/hej.sqlite".
    The database is `database` if given, otherwise the default database.
    """
    path = os.getenv("HEJ_ATTACHMENTS_PATH")
    if path is not None:
        return Path(path)
    db = database if database is not None else db_path()
    return db.with_name(f"{db.stem}-attachments")


def file_url(note_uuid: UUID, filename: str) -> str:
    return f"/files/{note_uuid}/{quote(filename)}"


async def remove_attachment_files(
    attachments: Iterable[Attachment], *, database: Path | None = None
) -> None:
    """Remove the files of attachments from disk.

    Call this after the attachments were deleted from the database and the
    transaction was committed. `database` is passed to attachments_path().
    Missing files are ignored, other errors are logged, but not raised:
    the attachments are gone either way.
    """
    directory = attachments_path(database)
    for attachment in attachments:
        path = directory / str(attachment.uuid)
        try:
            await aiofiles.os.remove(path)
        except FileNotFoundError:
            pass
        except OSError as exc:
            LOGGER.error(f"Could not remove attachment file {path}: {exc}")


def file_routes() -> list[BaseRoute]:
    return [Route("/{note_uuid:uuid}/{filename}", FileEndpoint)]


class FileEndpoint(HTTPEndpoint):
    async def get(self, request: Request) -> Response:
        """Download an attachment.

        Filenames are matched case-insensitively.
        """
        if (response := await _check_auth(request)) is not None:
            return response
        note_uuid: UUID = request.path_params["note_uuid"]
        filename = normalize_filename(request.path_params["filename"])

        async with open_transaction(db_url()) as db:
            try:
                attachment = await select_attachment(db, note_uuid, filename)
            except UnknownItemError:
                return _error(404, "attachment not found")

        path = attachments_path() / str(attachment.uuid)
        if not path.is_file():
            LOGGER.error(
                f"File {path} for attachment '{attachment.filename}' of "
                f"note {note_uuid} is missing"
            )
            return _error(404, "attachment not found")

        headers = {
            "Cache-Control": "private, no-cache",
            "X-Content-Type-Options": "nosniff",
        }
        # Prevent uploaded files from running scripts in our origin, which
        # could read the session cookie. Browsers' PDF viewers don't work
        # in sandboxed documents, but don't give PDFs access to the page's
        # origin either.
        if not attachment.mime_type.lower().startswith("application/pdf"):
            headers["Content-Security-Policy"] = "sandbox"
        return FileResponse(
            path,
            headers=headers,
            media_type=attachment.mime_type,
            filename=attachment.filename,
            content_disposition_type=(
                "inline"
                if is_inline_mime_type(attachment.mime_type)
                else "attachment"
            ),
        )

    async def put(self, request: Request) -> Response:
        """Upload an attachment, replacing an existing one of the same name.

        The request body is the file's content. Its MIME type is taken
        from the Content-Type header or guessed from the filename. With
        "If-None-Match: *", an existing attachment is not replaced; the
        request fails with 412 instead. Files larger than MAX_FILE_SIZE
        are rejected with 413.

        Respond with 201 if the attachment was created, 200 if it was
        replaced, and the attachment's metadata as JSON in both cases.
        """
        if (response := await _check_auth(request)) is not None:
            return response
        note_uuid: UUID = request.path_params["note_uuid"]
        filename = normalize_filename(request.path_params["filename"])
        try:
            validate_filename(filename)
        except ValueError as exc:
            return _error(400, str(exc))
        if _content_length(request) > MAX_FILE_SIZE:
            return _file_too_large()
        create_only = request.headers.get("If-None-Match", "").strip() == "*"
        mime_type = attachment_mime_type(
            request.headers.get("Content-Type"), filename
        )

        # Check early, so that the client doesn't upload a file in vain.
        async with open_transaction(db_url()) as db:
            try:
                await select_note(db, note_uuid)
            except UnknownItemError:
                return _error(404, "note not found")
            if create_only and await attachment_exists(
                db, note_uuid, filename
            ):
                return _error(412, "attachment already exists")

        directory = attachments_path()
        await aiofiles.os.makedirs(directory, exist_ok=True)
        tmp_path = directory / f".upload-{uuid4()}"
        try:
            try:
                size = await _receive_file(request, tmp_path)
            except _FileTooLargeError:
                return _file_too_large()
            async with open_transaction(db_url()) as db:
                if not await attachment_exists(db, note_uuid, filename):
                    try:
                        attachment = await insert_attachment(
                            db, note_uuid, filename, mime_type, size
                        )
                    except UnknownItemError:
                        return _error(404, "note not found")
                    status = 201
                elif create_only:
                    return _error(412, "attachment already exists")
                else:
                    attachment = await replace_attachment(
                        db, note_uuid, filename, mime_type, size
                    )
                    status = 200
                # Move the file into place before committing, so the
                # metadata is rolled back if this fails.
                await aiofiles.os.replace(
                    tmp_path, directory / str(attachment.uuid)
                )
        finally:
            tmp_path.unlink(missing_ok=True)

        headers = {}
        if status == 201:
            headers["Location"] = file_url(note_uuid, attachment.filename)
        return JSONResponse(
            _attachment_json(attachment), status_code=status, headers=headers
        )


async def _check_auth(request: Request) -> Response | None:
    """Return an error response if the request is not authenticated."""
    try:
        await authenticate(request)
    except AuthorizationError as exc:
        return _error(401, str(exc))
    return None


def _content_length(request: Request) -> int:
    """Return the request's Content-Length, or 0 if missing or invalid."""
    try:
        return int(request.headers.get("Content-Length", ""))
    except ValueError:
        return 0


class _FileTooLargeError(Exception):
    pass


async def _receive_file(request: Request, path: Path) -> int:
    """Write the request body to a file and return its size in bytes.

    Raise _FileTooLargeError as soon as the body exceeds MAX_FILE_SIZE.
    """
    size = 0
    async with aiofiles.open(path, "wb") as f:
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_FILE_SIZE:
                raise _FileTooLargeError()
            await f.write(chunk)
    return size


def _file_too_large() -> Response:
    return _error(413, f"files must not be larger than {MAX_FILE_SIZE} bytes")


def _attachment_json(attachment: Attachment) -> dict[str, Any]:
    return {
        "filename": attachment.filename,
        "mimeType": attachment.mime_type,
        "size": attachment.size,
        "uploadDate": attachment.upload_date.isoformat()[:19] + "Z",
    }


def _error(status: int, message: str) -> Response:
    return PlainTextResponse(message, status_code=status)
