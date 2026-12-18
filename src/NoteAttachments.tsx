import { faPaperclip, faPen, faTrash } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  FileButton,
  Group,
  Modal,
  Paper,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";

import {
  Attachment,
  formatFileSize,
  isReferenced,
  normalizeFilename,
} from "./Attachment.ts";
import classes from "./NoteAttachments.module.css";
import { UploadError } from "./files.ts";
import {
  deleteAttachment,
  renameAttachment,
  uploadAttachment,
  uploadNewAttachment,
  useNoteAttachments,
} from "./gql.ts";
import { formatDateTime } from "./time.ts";

interface NoteAttachmentsProps {
  noteUUID: string;
  /** The note's text, used to warn about references to attachments. */
  noteText: string;
}

/** Shows the attachments of a note and allows managing them. */
export default function NoteAttachments({
  noteUUID,
  noteText,
}: NoteAttachmentsProps) {
  const attachments = useNoteAttachments(noteUUID);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Uploaded files whose names are already taken, waiting for the user to
  // decide whether to replace the existing attachment.
  const [conflicts, setConflicts] = useState<readonly File[]>([]);
  const [toRename, setToRename] = useState<Attachment | null>(null);
  const [toDelete, setToDelete] = useState<Attachment | null>(null);

  async function upload(files: File[]) {
    setError(null);
    setUploading(true);
    const newConflicts: File[] = [];
    try {
      for (const file of files) {
        const result = await uploadAttachment(noteUUID, file, file.name, {
          replace: false,
        });
        if (result === "exists") newConflicts.push(file);
        else if (typeof result === "string")
          setError(uploadErrorMessage(file.name, result));
      }
    } catch (e) {
      console.error("Upload error", e);
      setError("Uploading failed.");
    } finally {
      setUploading(false);
    }
    setConflicts((c) => [...c, ...newConflicts]);
  }

  async function resolveConflict(file: File, action: "replace" | "keep") {
    setConflicts((c) => c.slice(1));
    setUploading(true);
    try {
      const result =
        action === "replace"
          ? await uploadAttachment(noteUUID, file, file.name, {
              replace: true,
            })
          : await uploadNewAttachment(noteUUID, file);
      if (typeof result === "string")
        setError(uploadErrorMessage(file.name, result));
    } catch (e) {
      console.error("Upload error", e);
      setError("Uploading failed.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Paper shadow="xs" p="md" className={classes.attachments}>
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={3} size="h4">
            Attachments
          </Title>
          <FileButton multiple onChange={(files) => void upload(files)}>
            {(props) => (
              <Button
                {...props}
                variant="light"
                size="xs"
                loading={uploading}
                leftSection={<FontAwesomeIcon icon={faPaperclip} />}
              >
                Upload files
              </Button>
            )}
          </FileButton>
        </Group>
        {error && (
          <Alert color="red" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {attachments.length === 0 ? (
          <Text size="sm" c="dimmed">
            No attachments. Upload files here, or paste or drop them into the
            note editor.
          </Text>
        ) : (
          <AttachmentTable
            attachments={attachments}
            onRename={setToRename}
            onDelete={setToDelete}
          />
        )}
      </Stack>
      <ReplaceModal
        file={conflicts[0] ?? null}
        onResolve={(file, action) => void resolveConflict(file, action)}
        onCancel={() => setConflicts((c) => c.slice(1))}
      />
      <RenameModal
        noteUUID={noteUUID}
        attachment={toRename}
        referenced={
          toRename ? isReferenced(noteText, toRename.filename) : false
        }
        onClose={() => setToRename(null)}
      />
      <DeleteModal
        noteUUID={noteUUID}
        attachment={toDelete}
        referenced={
          toDelete ? isReferenced(noteText, toDelete.filename) : false
        }
        onClose={() => setToDelete(null)}
      />
    </Paper>
  );
}

function uploadErrorMessage(filename: string, error: UploadError): string {
  switch (error) {
    case "exists":
      return `An attachment named “${filename}” already exists.`;
    case "too-large":
      return `“${filename}” is too large.`;
    case "invalid":
      return `“${filename}” is not a valid filename.`;
  }
}

interface AttachmentTableProps {
  attachments: readonly Attachment[];
  onRename: (attachment: Attachment) => void;
  onDelete: (attachment: Attachment) => void;
}

function AttachmentTable({
  attachments,
  onRename,
  onDelete,
}: AttachmentTableProps) {
  return (
    <Table striped withRowBorders={false} highlightOnHover>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Name</Table.Th>
          <Table.Th className={classes.size}>Size</Table.Th>
          <Table.Th className={classes.date}>Uploaded</Table.Th>
          <Table.Th />
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {attachments.map((attachment) => (
          <Table.Tr key={attachment.filename}>
            <Table.Td className={classes.filename}>
              <Anchor href={attachment.url} target="_blank" rel="noopener">
                {attachment.filename}
              </Anchor>
            </Table.Td>
            <Table.Td className={classes.size}>
              {formatFileSize(attachment.size)}
            </Table.Td>
            <Table.Td className={classes.date}>
              {formatDateTime(attachment.uploadDate)}
            </Table.Td>
            <Table.Td>
              <Group gap="xs" justify="end" wrap="nowrap">
                <ActionIcon
                  variant="subtle"
                  title="Rename"
                  aria-label={`Rename ${attachment.filename}`}
                  onClick={() => onRename(attachment)}
                >
                  <FontAwesomeIcon icon={faPen} />
                </ActionIcon>
                <ActionIcon
                  variant="subtle"
                  title="Delete"
                  aria-label={`Delete ${attachment.filename}`}
                  onClick={() => onDelete(attachment)}
                >
                  <FontAwesomeIcon icon={faTrash} />
                </ActionIcon>
              </Group>
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

interface ReplaceModalProps {
  file: File | null;
  onResolve: (file: File, action: "replace" | "keep") => void;
  onCancel: () => void;
}

function ReplaceModal({ file, onResolve, onCancel }: ReplaceModalProps) {
  return (
    <Modal
      opened={file !== null}
      onClose={onCancel}
      title="Attachment already exists"
    >
      {file && (
        <Stack>
          <Text>
            This note already has an attachment named “
            {normalizeFilename(file.name)}”.
          </Text>
          <Group>
            <Button variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="light" onClick={() => onResolve(file, "keep")}>
              Keep both
            </Button>
            <Button onClick={() => onResolve(file, "replace")}>Replace</Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}

interface AttachmentModalProps {
  noteUUID: string;
  attachment: Attachment | null;
  /** Whether the note text references the attachment. */
  referenced: boolean;
  onClose: () => void;
}

function RenameModal({
  noteUUID,
  attachment,
  referenced,
  onClose,
}: AttachmentModalProps) {
  return (
    <Modal
      opened={attachment !== null}
      onClose={onClose}
      title="Rename attachment"
    >
      {attachment && (
        <RenameForm
          noteUUID={noteUUID}
          attachment={attachment}
          referenced={referenced}
          onClose={onClose}
          key={attachment.filename}
        />
      )}
    </Modal>
  );
}

function RenameForm({
  noteUUID,
  attachment,
  referenced,
  onClose,
}: AttachmentModalProps & { attachment: Attachment }) {
  const [filename, setFilename] = useState(attachment.filename);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const result = await renameAttachment(
        noteUUID,
        attachment.filename,
        filename,
      );
      switch (result) {
        case "duplicate":
          setError("Another attachment already has this name.");
          return;
        case "invalid":
          setError("This is not a valid filename.");
          return;
        case "unknown":
          setError("The attachment does not exist anymore.");
          return;
      }
      onClose();
    } catch (e) {
      console.error("Rename error", e);
      setError("Renaming failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(evt) => {
        evt.preventDefault();
        void save();
      }}
    >
      <Stack>
        <TextInput
          label="Filename"
          value={filename}
          error={error}
          data-autofocus
          onChange={(evt) => {
            setFilename(evt.target.value);
            setError(null);
          }}
        />
        {referenced && (
          <Text size="sm" c="orange">
            The note text references this attachment. References are not updated
            automatically.
          </Text>
        )}
        <Group>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Rename
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function DeleteModal({
  noteUUID,
  attachment,
  referenced,
  onClose,
}: AttachmentModalProps) {
  const [deleting, setDeleting] = useState(false);

  async function remove(filename: string) {
    setDeleting(true);
    try {
      await deleteAttachment(noteUUID, filename);
    } catch (e) {
      console.error("Delete error", e);
    } finally {
      setDeleting(false);
      onClose();
    }
  }

  return (
    <Modal
      opened={attachment !== null}
      withCloseButton={false}
      onClose={onClose}
    >
      {attachment && (
        <Stack>
          <Text size="lg">Delete “{attachment.filename}”?</Text>
          {referenced && (
            <Text size="sm" c="orange">
              The note text still references this attachment.
            </Text>
          )}
          <Group>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              loading={deleting}
              onClick={() => void remove(attachment.filename)}
            >
              Delete
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
