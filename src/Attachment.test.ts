import { describe, expect, test } from "vitest";

import {
  formatFileSize,
  insertReferences,
  isReferenced,
  markdownReference,
  resolveNoteUrl,
  uniqueFilename,
} from "./Attachment.ts";

const NOTE = "4b6b1145-933d-47bd-ba7e-279751bb8f7b";

describe("resolveNoteUrl", () => {
  test.each([
    ["diagram.png", `/files/${NOTE}/diagram.png`],
    ["./diagram.png", `/files/${NOTE}/diagram.png`],
    ["My%20Notes.pdf", `/files/${NOTE}/My%20Notes.pdf`],
    ["manual.pdf#page=3", `/files/${NOTE}/manual.pdf#page=3`],
    ["a(1).txt", `/files/${NOTE}/a(1).txt`],
    // decomposed "ä" is normalized to NFC
    ["Ba%CC%88r.png", `/files/${NOTE}/B%C3%A4r.png`],
    ["B\u00e4r.png", `/files/${NOTE}/B%C3%A4r.png`],
    // invalid percent-encoding is taken literally
    ["100%.txt", `/files/${NOTE}/100%25.txt`],
  ])("resolves attachment reference %s", (url, expected) => {
    expect(resolveNoteUrl(url, NOTE)).toBe(expected);
  });

  test.each([
    "",
    "https://example.com/a.png",
    "mailto:me@example.com",
    "/notes/abc",
    "#section",
    "?q=1",
    "sub/dir.png",
    "../a.png",
    "./",
  ])("leaves %j unchanged", (url) => {
    expect(resolveNoteUrl(url, NOTE)).toBe(url);
  });
});

describe("markdownReference", () => {
  test.each([
    [{ filename: "a.png", mimeType: "image/png" }, "![a.png](a.png)"],
    [{ filename: "a.pdf", mimeType: "application/pdf" }, "[a.pdf](a.pdf)"],
    [
      { filename: "My Image (1).png", mimeType: "IMAGE/PNG" },
      "![My Image (1).png](My%20Image%20%281%29.png)",
    ],
    [
      { filename: "B\u00e4r [x].txt", mimeType: "text/plain" },
      "[B\u00e4r \\[x\\].txt](B\u00e4r%20%5Bx%5D.txt)",
    ],
    [{ filename: "50%.txt", mimeType: "text/plain" }, "[50%.txt](50%25.txt)"],
  ])("references %j", (attachment, expected) => {
    expect(markdownReference(attachment)).toBe(expected);
  });

  test.each([
    "a.png",
    "My Image (1).png",
    "B\u00e4r [x].txt",
    "50%.txt",
    "a\\b.txt",
  ])("references %j so that it resolves back", (filename) => {
    const reference = markdownReference({ filename, mimeType: "text/plain" });
    const destination = /\]\((.*)\)$/.exec(reference)?.[1] ?? "";
    expect(resolveNoteUrl(destination, NOTE)).toBe(
      `/files/${NOTE}/${encodeURIComponent(filename)}`,
    );
  });
});

describe("isReferenced", () => {
  test.each([
    ["See ![](a.png).", "a.png", true],
    ["See ![](A.PNG).", "a.png", true],
    ["See [x](My%20File.pdf)", "My File.pdf", true],
    ["See <My File.pdf>", "My File.pdf", true],
    ["Nothing here", "a.png", false],
  ])("%j references %j: %s", (text, filename, expected) => {
    expect(isReferenced(text, filename)).toBe(expected);
  });
});

describe("uniqueFilename", () => {
  test.each([
    ["image.png", [], "image.png"],
    ["image.png", ["other.png"], "image.png"],
    ["image.png", ["image.png"], "image-2.png"],
    ["image.png", ["IMAGE.PNG", "image-2.png"], "image-3.png"],
    ["archive.tar.gz", ["archive.tar.gz"], "archive.tar-2.gz"],
    ["README", ["README"], "README-2"],
    [".hidden", [".hidden"], ".hidden-2"],
    ["Ba\u0308r.png", ["B\u00e4r.png"], "B\u00e4r-2.png"],
  ])("%j with %j existing is %j", (filename, existing, expected) => {
    expect(uniqueFilename(filename, existing)).toBe(expected);
  });
});

describe("formatFileSize", () => {
  test.each([
    [0, "0 B"],
    [999, "999 B"],
    [1000, "1.0 kB"],
    [1500, "1.5 kB"],
    [123_456, "123 kB"],
    [2_500_000, "2.5 MB"],
    [2_147_483_647, "2.1 GB"],
  ])("%d bytes is %j", (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});

describe("insertReferences", () => {
  test.each([
    ["", 0, ["R"], "R", 1],
    ["abc", 3, ["R"], "abc\n\nR", 6],
    ["abc\n", 4, ["R"], "abc\n\nR", 6],
    ["abc\n\n\n", 5, ["R"], "abc\n\nR\n\n", 6],
    ["abc", 0, ["R"], "R\n\nabc", 1],
    ["ab", 1, ["R"], "a\n\nR\n\nb", 4],
    ["a\n\nb", 2, ["R1", "R2"], "a\n\nR1\n\nR2\n\nb", 9],
    ["a\nb", 2, ["R"], "a\n\nR\n\nb", 4],
    ["abc", 99, ["R"], "abc\n\nR", 6],
  ])(
    "inserts into %j at %d",
    (text, position, references, expectedText, expectedPosition) => {
      expect(insertReferences(text, position, references)).toEqual([
        expectedText,
        expectedPosition,
      ]);
    },
  );
});
