import { Attachment, attachmentUrl } from "./Attachment.ts";

export type UploadError = "exists" | "too-large" | "invalid";

interface UploadResponse {
  filename: string;
  mimeType: string;
  size: number;
  uploadDate: string;
}

/**
 * Upload a file as attachment of a note via the REST API.
 *
 * If `replace` is `false`, an existing attachment with the same name is
 * not replaced, and "exists" is returned instead. Return "too-large" if
 * the file is too large and "invalid" if the filename is invalid. Throw
 * an error for all other failures.
 */
export async function uploadFile(
  noteUUID: string,
  filename: string,
  file: Blob,
  { replace }: { replace: boolean },
): Promise<Attachment | UploadError> {
  const headers: Record<string, string> = {
    "Content-Type": file.type || "application/octet-stream",
  };
  if (!replace) headers["If-None-Match"] = "*";
  const response = await fetch(attachmentUrl(noteUUID, filename), {
    method: "PUT",
    body: file,
    headers,
    credentials: "same-origin",
  });
  switch (response.status) {
    case 400: // Bad Request
      return "invalid";
    case 412: // Precondition Failed (If-None-Match failure)
      return "exists";
    case 413: // Content Too Large
      return "too-large";
  }
  if (!response.ok) {
    throw new Error(
      `Upload failed with status ${response.status}: ${await response.text()}`,
    );
  }
  const data = (await response.json()) as UploadResponse;
  return { ...data, url: attachmentUrl(noteUUID, data.filename) };
}
