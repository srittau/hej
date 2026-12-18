import sqlite3
from pathlib import Path
from typing import Final
from uuid import UUID

import pytest
from click.testing import CliRunner

from hej.cli import cli

NOTE1: Final = UUID("4b6b1145-933d-47bd-ba7e-279751bb8f7b")
NOTE2: Final = UUID("b77f6851-058c-4847-90ad-a63ebb935b43")
FILE1: Final = UUID("fb79a130-798e-4e59-8230-e64cbc49a0b5")
FILE2: Final = UUID("a7233ac1-03b3-47d9-9dfb-95d9b3659d74")


def run_cli(db_path: Path, *args: str) -> None:
    result = CliRunner().invoke(
        cli, ["--database", str(db_path), *args], obj={}
    )
    assert result.exit_code == 0, result.output


class TestDelete:
    def test_delete_removes_attachment_files(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.delenv("HEJ_ATTACHMENTS_PATH", raising=False)
        db_path = tmp_path / "notes.sqlite"
        run_cli(db_path, "list")  # creates the database
        with sqlite3.connect(db_path) as db:
            for note in (NOTE1, NOTE2):
                db.execute(
                    "INSERT INTO notes(uuid, title, text, last_changed) "
                    "VALUES(?, '', '', '2000-01-01T12:00:00Z')",
                    [str(note)],
                )
            for file, note in ((FILE1, NOTE1), (FILE2, NOTE2)):
                db.execute(
                    "INSERT INTO attachments"
                    "(uuid, note_uuid, filename, mime_type, size, "
                    "upload_date) "
                    "VALUES(?, ?, 'a.txt', 'text/plain', 1, "
                    "'2000-01-01 12:00:00')",
                    [str(file), str(note)],
                )
        attachments_dir = tmp_path / "notes-attachments"
        attachments_dir.mkdir()
        (attachments_dir / str(FILE1)).write_bytes(b"1")
        (attachments_dir / str(FILE2)).write_bytes(b"2")

        run_cli(db_path, "delete", str(NOTE1))

        with sqlite3.connect(db_path) as db:
            rows = db.execute("SELECT uuid FROM attachments").fetchall()
        assert rows == [(str(FILE2),)]
        assert [p.name for p in attachments_dir.iterdir()] == [str(FILE2)]
