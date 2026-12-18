"""Operations that span the database and other storage.

Use these instead of the lower-level functions in `db` and `files` when an
operation must keep the database and the attachment files consistent. Each
function opens and commits its own transaction.
"""

from pathlib import Path
from uuid import UUID

from hej.db import (
    db_path,
    db_url,
    delete_note,
    open_transaction,
    select_attachments_by_note,
)
from hej.files import remove_attachment_files


async def delete_note_with_attachments(
    uuid: UUID, *, database: Path | None = None
) -> None:
    """Delete a note, including its attachments and their files.

    `database` is the path to the database file; it defaults to the
    configured database. The files are removed after the transaction was
    committed, so a failure never leaves attachments without files. Raise
    UnknownItemError if the note does not exist.
    """
    path = database if database is not None else db_path()
    async with open_transaction(db_url(str(path))) as db:
        attachments = await select_attachments_by_note(db, uuid)
        await delete_note(db, uuid)
    await remove_attachment_files(attachments, database=path)
