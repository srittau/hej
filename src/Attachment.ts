export interface Attachment {
  filename: string;
  mimeType: string;
  /** File size in bytes. */
  size: number;
  uploadDate: string;
  /** URL path to download or replace the file. */
  url: string;
}

/** Return the URL path of a note's attachment. */
export function attachmentUrl(noteUUID: string, filename: string): string {
  return `/files/${noteUUID}/${encodeURIComponent(filename)}`;
}

/** Normalize a filename the same way the backend does (Unicode NFC). */
export function normalizeFilename(filename: string): string {
  return filename.normalize("NFC");
}

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Resolve a URL from a note's Markdown text.
 *
 * Relative URLs without a path, like `diagram.png` or `./My%20Notes.pdf`,
 * refer to the note's attachments and are resolved to the attachment's
 * URL path. All other URLs are returned unchanged.
 */
export function resolveNoteUrl(url: string, noteUUID: string): string {
  if (
    url === "" ||
    SCHEME_RE.test(url) ||
    url.startsWith("/") ||
    url.startsWith("#") ||
    url.startsWith("?")
  ) {
    return url;
  }
  const suffixStart = url.search(/[?#]/);
  let path = suffixStart >= 0 ? url.slice(0, suffixStart) : url;
  const suffix = suffixStart >= 0 ? url.slice(suffixStart) : "";
  if (path.startsWith("./")) path = path.slice(2);
  if (path === "" || path.includes("/")) return url;
  let filename: string;
  try {
    filename = decodeURIComponent(path);
  } catch {
    filename = path;
  }
  return attachmentUrl(noteUUID, normalizeFilename(filename)) + suffix;
}

/**
 * Encode a filename for use as a link destination in Markdown.
 *
 * Only characters that would break the link are percent-encoded, so that
 * filenames stay readable in the note text.
 */
function encodeLinkDestination(filename: string): string {
  return filename.replace(/[\s()<>%\\[\]]/gu, (c) => {
    const encoded = encodeURIComponent(c);
    return encoded === c
      ? `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`
      : encoded;
  });
}

function escapeLinkText(text: string): string {
  return text.replace(/[[\]\\]/g, (c) => `\\${c}`);
}

/** Return whether browsers can display files of this type as image. */
export function isImage(mimeType: string): boolean {
  const type = mimeType.split(";", 1)[0].trim().toLowerCase();
  return type.startsWith("image/");
}

/**
 * Return Markdown that references an attachment.
 *
 * Images are embedded, other files are linked.
 */
export function markdownReference(attachment: {
  filename: string;
  mimeType: string;
}): string {
  const text = escapeLinkText(attachment.filename);
  const destination = encodeLinkDestination(attachment.filename);
  const prefix = isImage(attachment.mimeType) ? "!" : "";
  return `${prefix}[${text}](${destination})`;
}

/**
 * Return whether a note's text seems to reference an attachment.
 *
 * This is a heuristic for warnings, not an exact Markdown analysis.
 */
export function isReferenced(text: string, filename: string): boolean {
  const lowerText = text.toLowerCase();
  return (
    lowerText.includes(filename.toLowerCase()) ||
    lowerText.includes(encodeLinkDestination(filename).toLowerCase())
  );
}

/**
 * Return a filename that is not in `existing`, ignoring case.
 *
 * If `filename` is taken, a number is added before the extension, e.g.
 * "image-2.png".
 */
export function uniqueFilename(
  filename: string,
  existing: Iterable<string>,
): string {
  const taken = new Set(
    Array.from(existing, (f) => normalizeFilename(f).toLowerCase()),
  );
  filename = normalizeFilename(filename);
  if (!taken.has(filename.toLowerCase())) return filename;
  const dot = filename.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [filename.slice(0, dot), filename.slice(dot)] : [filename, ""];
  for (let i = 2; ; i++) {
    const candidate = `${stem}-${i}${extension}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** Format a file size in bytes for display, e.g. "1.5 MB". */
export function formatFileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["kB", "MB", "GB"];
  let size = bytes;
  for (const unit of units) {
    size /= 1000;
    if (size < 1000 || unit === units[units.length - 1]) {
      return `${size.toFixed(size < 10 ? 1 : 0)} ${unit}`;
    }
  }
  return `${bytes} B`; // not reached
}

/**
 * Insert references to attachments into a note's text.
 *
 * The references are inserted at `position`, each as a paragraph of its
 * own, so that images and links don't run together when rendered. Return
 * the new text and the position right after the inserted text.
 */
export function insertReferences(
  text: string,
  position: number,
  references: readonly string[],
): [text: string, position: number] {
  const pos = Math.max(0, Math.min(position, text.length));
  const before = text.slice(0, pos);
  const after = text.slice(pos);
  const prefix = before === "" ? "" : "\n\n".slice(trailingNewlines(before));
  const suffix = after === "" ? "" : "\n\n".slice(leadingNewlines(after));
  const inserted = prefix + references.join("\n\n") + suffix;
  return [before + inserted + after, pos + inserted.length - suffix.length];
}

function trailingNewlines(text: string): number {
  return text.length - text.replace(/\n+$/, "").length;
}

function leadingNewlines(text: string): number {
  return text.length - text.replace(/^\n+/, "").length;
}
