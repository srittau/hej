import { faClose, faPaperclip } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  Alert,
  Box,
  Button,
  FileButton,
  Group,
  Loader,
  Stack,
  Text,
  TextInput,
  Textarea,
  UnstyledButton,
} from "@mantine/core";
import {
  Dispatch,
  RefObject,
  SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";
import { useParams } from "react-router";

import AppLinkAction from "./AppLinkAction.tsx";
import { insertReferences, markdownReference } from "./Attachment.ts";
import DeleteNote from "./DeleteNote.tsx";
import FavoriteIcon from "./FavoriteIcon.tsx";
import { Note } from "./Note.ts";
import classes from "./NoteEditor.module.css";
import NoteLabels from "./NoteLabels.tsx";
import UnknownNote from "./UnknownNote.tsx";
import {
  uploadNewAttachment,
  useMarkNoteAsFavorite,
  useNote,
  useUpdateNote,
  useUpdateNoteInCache,
} from "./gql.ts";
import { useDebouncedValue } from "./hooks.ts";

export default function NoteEditor() {
  const { uuid } = useParams<string>();
  const note = useNote(uuid ?? "");
  if (!note) return <UnknownNote />;
  return (
    <>
      <NoteContent note={note} key={uuid} />
      <AppLinkAction to={`/notes/${uuid}`} replace icon={faClose} />
    </>
  );
}

interface NoteContentProps {
  note: Note;
}

function NoteContent({ note }: NoteContentProps) {
  const { title, text, updateTitle, updateText, updating } =
    useDebouncedUpdate(note);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const { attachFiles, uploading, uploadError, clearUploadError } =
    useAttachFiles(note.uuid, textRef, updateText);

  return (
    <Stack className={classes.noteView}>
      <Group>
        <Favorite uuid={note.uuid} />
        <TextInput
          type="text"
          value={title}
          autoFocus
          aria-label="Note title"
          className={classes.noteTitle}
          onChange={(evt) => updateTitle(evt.target.value)}
        />
        <Box
          className={`${classes.noteSpinner} ${
            updating || uploading ? classes.active : classes.inactive
          }`}
        >
          <Loader type="dots" />
        </Box>
      </Group>
      <NoteLabels note={note} />
      <Textarea
        ref={textRef}
        value={text}
        aria-label="Note text"
        className={classes.noteText}
        onChange={(evt) => updateText(evt.target.value)}
        onPaste={(evt) => {
          const files = Array.from(evt.clipboardData.files);
          if (files.length === 0) return;
          evt.preventDefault();
          void attachFiles(files);
        }}
        onDragOver={(evt) => {
          if (evt.dataTransfer.types.includes("Files")) evt.preventDefault();
        }}
        onDrop={(evt) => {
          const files = Array.from(evt.dataTransfer.files);
          if (files.length === 0) return;
          evt.preventDefault();
          void attachFiles(files);
        }}
      />
      {uploadError && (
        <Alert color="red" withCloseButton onClose={clearUploadError}>
          {uploadError}
        </Alert>
      )}
      <Group className={classes.noteActions}>
        <DeleteNote />
        <FileButton multiple onChange={(files) => void attachFiles(files)}>
          {(props) => (
            <Button
              {...props}
              variant="light"
              loading={uploading}
              leftSection={<FontAwesomeIcon icon={faPaperclip} />}
            >
              Attach files
            </Button>
          )}
        </FileButton>
        <Text size="sm" c="dimmed">
          You can also paste or drop files into the text.
        </Text>
      </Group>
    </Stack>
  );
}

/**
 * Upload files as new attachments and insert references to them into the
 * note text at the cursor position.
 */
function useAttachFiles(
  noteUUID: string,
  textRef: RefObject<HTMLTextAreaElement | null>,
  updateText: Dispatch<SetStateAction<string>>,
): {
  attachFiles: (files: readonly File[]) => Promise<void>;
  uploading: boolean;
  uploadError: string | null;
  clearUploadError: () => void;
} {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function attachFiles(files: readonly File[]) {
    if (files.length === 0) return;
    // Remember the cursor position before uploading, as the text area
    // may lose focus, e.g. when using the file dialog.
    const position = textRef.current?.selectionEnd ?? null;
    setUploadError(null);
    setUploading(true);
    const references: string[] = [];
    try {
      for (const file of files) {
        const result = await uploadNewAttachment(noteUUID, file);
        if (result === "too-large") {
          setUploadError(`“${file.name}” is too large.`);
        } else if (result === "invalid") {
          setUploadError(`“${file.name}” is not a valid filename.`);
        } else {
          references.push(markdownReference(result));
        }
      }
    } catch (e) {
      console.error("Upload error", e);
      setUploadError("Uploading failed.");
    } finally {
      setUploading(false);
    }
    if (references.length === 0) return;
    const textarea = textRef.current;
    if (!textarea) return;
    const [newText, newPosition] = insertReferences(
      textarea.value,
      position ?? textarea.value.length,
      references,
    );
    updateText(newText);
    // Place the cursor after the inserted references, once React has
    // updated the text area.
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(newPosition, newPosition);
    });
  }

  return {
    attachFiles,
    uploading,
    uploadError,
    clearUploadError: () => setUploadError(null),
  };
}

interface FavoriteProps {
  uuid: string;
}

function Favorite({ uuid }: FavoriteProps) {
  const note = useNote(uuid);
  const [markAsFavorite] = useMarkNoteAsFavorite(uuid);

  async function onClick() {
    await markAsFavorite(!note?.favorite);
  }

  return (
    <UnstyledButton
      title={note?.favorite ? "Favorite" : "Not favorite"}
      aria-label={note?.favorite ? "Favorite" : "Not favorite"}
      className={classes.favoriteButton}
      onClick={() => void onClick()}
    >
      <FavoriteIcon starred={note?.favorite} />
    </UnstyledButton>
  );
}

function useDebouncedUpdate(initialNote: Note): {
  title: string;
  text: string;
  updateTitle: (title: string) => void;
  updateText: Dispatch<SetStateAction<string>>;
  updating: boolean;
} {
  const [update, loading] = useUpdateNote(initialNote.uuid);
  const updateCache = useUpdateNoteInCache();
  const [title, setTitle] = useState(initialNote.title);
  const [text, setText] = useState(initialNote.text);
  const [debouncedTitle, isTitleBouncing] = useDebouncedValue(title);
  const [debouncedText, isTextBouncing] = useDebouncedValue(text);

  useEffect(() => {
    updateCache(initialNote.uuid, debouncedTitle, debouncedText);
    void (async () =>
      await update({ title: debouncedTitle, text: debouncedText }))();
  }, [initialNote.uuid, debouncedTitle, debouncedText, updateCache, update]);

  return {
    title,
    text,
    updateTitle: setTitle,
    updateText: setText,
    updating: loading || isTitleBouncing || isTextBouncing,
  };
}
