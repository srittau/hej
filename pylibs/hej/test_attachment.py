import pytest

from hej.attachment import (
    attachment_mime_type,
    is_inline_mime_type,
    normalize_filename,
    validate_filename,
)


@pytest.mark.parametrize(
    ("filename", "expected"),
    [
        ("a.txt", "a.txt"),
        ("B\u00e4r.png", "B\u00e4r.png"),  # already NFC
        ("Ba\u0308r.png", "B\u00e4r.png"),  # NFD
    ],
)
def test_normalize_filename(filename: str, expected: str) -> None:
    assert normalize_filename(filename) == expected


@pytest.mark.parametrize(
    "filename",
    ["a", "image.png", ".hidden", "a b.txt", "Übersicht ä.pdf", "a" * 255],
)
def test_validate_filename_valid(filename: str) -> None:
    validate_filename(filename)


@pytest.mark.parametrize(
    "filename",
    [
        "",
        ".",
        "..",
        "a" * 256,
        " a",
        "a ",
        "a/b",
        "a\\b",
        "a\x00b",
        "a\nb",
        "a\x7fb",
        "a\u2028b",
    ],
)
def test_validate_filename_invalid(filename: str) -> None:
    with pytest.raises(ValueError):
        validate_filename(filename)


@pytest.mark.parametrize(
    ("content_type", "filename", "expected"),
    [
        ("image/png", "a.jpg", "image/png"),
        ("text/plain; charset=utf-8", "a", "text/plain; charset=utf-8"),
        (None, "a.jpg", "image/jpeg"),
        ("", "a.jpg", "image/jpeg"),
        ("application/octet-stream", "a.pdf", "application/pdf"),
        ("Application/Octet-Stream", "a.pdf", "application/pdf"),
        (None, "a", "application/octet-stream"),
        (None, "a.unknown-extension", "application/octet-stream"),
    ],
)
def test_attachment_mime_type(
    content_type: str | None, filename: str, expected: str
) -> None:
    assert attachment_mime_type(content_type, filename) == expected


@pytest.mark.parametrize(
    ("mime_type", "expected"),
    [
        ("image/png", True),
        ("IMAGE/PNG", True),
        ("text/plain; charset=utf-8", True),
        ("application/pdf", True),
        ("video/mp4", True),
        ("audio/ogg", True),
        ("image/svg+xml", False),
        ("text/html", False),
        ("application/zip", False),
    ],
)
def test_is_inline_mime_type(mime_type: str, expected: bool) -> None:
    assert is_inline_mime_type(mime_type) == expected
