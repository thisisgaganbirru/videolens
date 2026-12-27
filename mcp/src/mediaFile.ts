import { open, realpath, stat } from "node:fs/promises";
import { basename, extname } from "node:path";

export class MediaFileError extends Error {}

const EXTENSIONS = new Set([".mp3", ".mp4", ".mov"]);
// The API's largest limit. It applies the caller's own; this one keeps a huge
// file out of memory.
const MAX_BYTES = 500 * 1024 * 1024;
const HEAD_BYTES = 4096;
// The box types an MP4 or MOV file can open with.
const MOVIE_BOXES = new Set(["ftyp", "moov", "mdat", "free", "skip", "wide", "pnot"]);

/**
 * Reads a local file only if it is audio or video. The path comes from the
 * model, and text in a video or caption can talk a model into naming a private
 * file, so its name and its first bytes are both checked before anything is
 * sent. Links are followed first: `clip.mp4` may point at something else.
 */
export async function readMediaFile(path: string): Promise<{ name: string; bytes: Buffer<ArrayBuffer> }> {
  let real: string;
  try {
    real = await realpath(path);
    // Before opening: opening a pipe would wait for a writer.
    if (!(await stat(real)).isFile()) throw new MediaFileError("That path is not a file.");
  } catch (err) {
    if (err instanceof MediaFileError) throw err;
    throw new MediaFileError("That file couldn't be found. Give its full path.");
  }

  const extension = extname(real).toLowerCase();
  if (!EXTENSIONS.has(extension)) {
    throw new MediaFileError("Only .mp3, .mp4 and .mov files can be analyzed. Nothing was sent.");
  }

  const file = await open(real, "r").catch(() => {
    throw new MediaFileError("That file couldn't be opened.");
  });
  try {
    if ((await file.stat()).size > MAX_BYTES) {
      throw new MediaFileError("That file is over 500 MB, which is more than VideoLens takes. Nothing was sent.");
    }
    const head = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await file.read(head, 0, HEAD_BYTES, 0);
    if (!looksLikeMedia(extension, head.subarray(0, bytesRead))) {
      throw new MediaFileError(`That file is named ${extension} but isn't audio or video. Nothing was sent.`);
    }
    // From the same open file, so what was checked is what is sent. The read
    // above gave a position, so this one still starts at the beginning.
    return { name: basename(real), bytes: await file.readFile() };
  } finally {
    await file.close();
  }
}

function looksLikeMedia(extension: string, head: Buffer): boolean {
  if (extension !== ".mp3") return MOVIE_BOXES.has(head.toString("latin1", 4, 8));
  if (head.toString("latin1", 0, 3) === "ID3") return true;
  // No tag: some encoders pad with zeros before the first MPEG frame.
  const start = head.findIndex((byte) => byte !== 0);
  if (start < 0 || head[start] !== 0xff) return false;
  const next = head[start + 1] ?? 0;
  const layer = (next >> 1) & 0b11; // 01 is layer III, 10 is layer II
  return (next & 0xe0) === 0xe0 && (layer === 0b01 || layer === 0b10);
}
