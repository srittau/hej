import { faEdit } from "@fortawesome/free-solid-svg-icons";
import { Box, Group, Paper } from "@mantine/core";
import { useCallback, useMemo } from "react";
import Markdown, { defaultUrlTransform } from "react-markdown";
import { useParams } from "react-router";

import AppLinkAction from "./AppLinkAction.tsx";
import { resolveNoteUrl } from "./Attachment.ts";
import FavoriteIcon from "./FavoriteIcon.tsx";
import { sortLabels } from "./Label.ts";
import { LabelChip } from "./LabelChip.tsx";
import NoteAttachments from "./NoteAttachments.tsx";
import classes from "./NoteView.module.css";
import UnknownNote from "./UnknownNote.tsx";
import { useNote } from "./gql.ts";

export default function NoteView() {
  const { uuid } = useParams<string>();
  const note = useNote(uuid ?? "");
  const labels = useMemo(() => sortLabels(note?.labels ?? []), [note?.labels]);
  const noteUUID = note?.uuid ?? "";
  // Resolve references to attachments, e.g. "![](diagram.png)".
  const urlTransform = useCallback(
    (url: string) => defaultUrlTransform(resolveNoteUrl(url, noteUUID)),
    [noteUUID],
  );

  if (!note) return <UnknownNote />;

  const cls = [classes.markdown];
  if (note.favorite) cls.push(classes.hasFavorite);

  return (
    <>
      <Paper shadow="xs" p="md" className={classes.noteView}>
        <Box className={classes.noteContainer}>
          {note.favorite && (
            <Box
              title="Favorite note"
              area-label="Favorite note"
              className={classes.favoriteIcon}
            >
              <FavoriteIcon starred />
            </Box>
          )}
          <Box className={cls.join(" ")}>
            <Markdown>{`# ${note.title}`}</Markdown>
            {labels.length > 0 && (
              <Group gap="xs" className={classes.labels}>
                {labels.map((label) => (
                  <LabelChip label={label} link key={label.uuid} />
                ))}
              </Group>
            )}
            <Markdown urlTransform={urlTransform}>{note.text}</Markdown>
          </Box>
        </Box>
      </Paper>
      <NoteAttachments noteUUID={note.uuid} noteText={note.text} />
      <AppLinkAction to={`/notes/${uuid}/editor`} replace icon={faEdit} />
    </>
  );
}
