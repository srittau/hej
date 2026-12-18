import datetime
import mimetypes
import unicodedata
from dataclasses import dataclass
from typing import Final
from uuid import UUID

MAX_FILENAME_LENGTH: Final = 255
MAX_FILE_SIZE: Final = 2**31 - 1
DEFAULT_MIME_TYPE: Final = "application/octet-stream"

# MIME types that browsers may display directly. All other attachments
# are served as downloads. SVG and HTML are deliberately missing: they can
# contain scripts.
_INLINE_MIME_TYPES: Final = frozenset(
    {
        "application/pdf",
        "image/avif",
        "image/bmp",
        "image/gif",
        "image/jpeg",
        "image/png",
        "image/webp",
        "text/plain",
    }
)
_INLINE_MIME_PREFIXES: Final = ("audio/", "video/")


@dataclass
class Attachment:
    uuid: UUID
    note_uuid: UUID
    filename: str
    mime_type: str
    size: int
    upload_date: datetime.datetime

    def __post_init__(self) -> None:
        if self.upload_date.tzinfo is None:
            raise ValueError(f"upload_date {self.upload_date} has no timezone")
        elif self.upload_date.tzinfo != datetime.UTC:
            raise ValueError(
                f"upload_date {self.upload_date} has non-UTC timezone"
            )


def normalize_filename(filename: str) -> str:
    """Normalize a filename to Unicode NFC form.

    Filenames can reach hej in different Unicode forms that look the same,
    e.g. macOS sends "ä" decomposed as "a" plus a combining diaeresis. All
    filenames are normalized before storing or looking them up, so that
    they match regardless of their form.
    """
    return unicodedata.normalize("NFC", filename)


def validate_filename(filename: str) -> None:
    """Raise ValueError if `filename` is not a valid attachment filename.

    The filename must already be normalized with normalize_filename().

    Valid filenames are not empty, at most MAX_FILENAME_LENGTH characters
    long, contain no slashes, backslashes, control characters, or line
    breaks, don't start or end with whitespace, and are neither "." nor
    "..".
    """
    if not filename:
        raise ValueError("filename must not be empty")
    if len(filename) > MAX_FILENAME_LENGTH:
        raise ValueError(
            f"filename must not be longer than {MAX_FILENAME_LENGTH} "
            "characters"
        )
    if filename in (".", ".."):
        raise ValueError(f"filename must not be '{filename}'")
    if filename.strip() != filename:
        raise ValueError("filename must not start or end with whitespace")
    for c in filename:
        if c in "/\\":
            raise ValueError("filename must not contain slashes")
        if unicodedata.category(c) in ("Cc", "Zl", "Zp"):
            raise ValueError("filename must not contain control characters")


def attachment_mime_type(content_type: str | None, filename: str) -> str:
    """Return the MIME type to store for an uploaded file.

    Use `content_type`, the Content-Type header sent by the client, unless
    it's missing or the generic "application/octet-stream". In that case
    guess the type from the filename's extension.
    """
    if content_type is not None:
        content_type = content_type.strip()
        if content_type and _base_mime_type(content_type) != DEFAULT_MIME_TYPE:
            return content_type
    guessed, _ = mimetypes.guess_type(filename, strict=False)
    return guessed or DEFAULT_MIME_TYPE


def is_inline_mime_type(mime_type: str) -> bool:
    """Return whether browsers may display files of this type directly."""
    base = _base_mime_type(mime_type)
    return base in _INLINE_MIME_TYPES or base.startswith(_INLINE_MIME_PREFIXES)


def _base_mime_type(mime_type: str) -> str:
    """Return the MIME type without parameters, in lower case."""
    return mime_type.split(";", 1)[0].strip().lower()
