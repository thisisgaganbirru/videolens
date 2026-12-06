import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import type { DocumentExporter, ExportImage, MarkdownDocument } from "@/domain/ports";
import { buildZip, bytesToBase64, dataUrlBase64, dataUrlToBytes, type ZipEntry } from "./zip";

/* Refinement 1, #12/#13; refinement 2, #1; carousel image export (2026-12-05).
   Two ways out for a finished analysis, both carrying the whole report.

   Runs without slide images keep the single-file path:
   - Browser: save is a `.md` blob download; share uses Web Share with text.
   - Android (Capacitor): save writes `<slug>.md` to `Cache/exports/` and opens
     the share sheet with that file; share sends text.

   Carousel runs with slide images (`doc.images`):
   - Save builds a `<slug>.zip` containing `<slug>.md` (`doc.bundleText`, with
     relative `slides/slide-NN.jpg` links) plus the slide JPEGs. Browser
     downloads the `.zip`; Android writes `Cache/exports/<slug>.zip` and shares
     the file.
   - Share attaches the slide JPEGs alongside the report text: Web Share API
     (`navigator.canShare({ files })` check with text-only fallback) in a
     browser; `Cache/exports/<slug>-slides/slide-NN.jpg` + `Share.share({ text, files })`
     on Android (text-only fallback if writing fails).

   `doc.bundleText` is used only inside the `.zip`. Everything else, Share and
   every `.md` / text fallback (e.g. Android when the `.zip` write fails),
   uses `doc.text`, which links no picture, so no file ever points at a
   `slides/*.jpg` that is not beside it.

   A dismissed share sheet rejects; that is the user's choice, not an error. */
const EXPORT_DIR = "exports";
/** Far below any filesystem's name limit, and still readable in a picker. */
const MAX_NAME = 80;

function safeSlug(filename: string): string {
  return filename.slice(0, MAX_NAME).replace(/-+$/, "") || "videolens-notes";
}

/* `doc.images` is already the validated set (`slideExportImages`,
   domain/slides.ts: allowed image type, canonical base64), and the `.md`
   links and the Download label were built from the same array, so every
   image decodes here. The filter is a guard only; if it ever dropped one, the
   `.md` would link a picture the bundle lacks, so fix the validation, not this. */
function decodeImages(images?: ExportImage[]): Array<{ image: ExportImage; bytes: Uint8Array }> {
  if (!images || images.length === 0) return [];
  const out: Array<{ image: ExportImage; bytes: Uint8Array }> = [];
  for (const image of images) {
    const bytes = dataUrlToBytes(image.dataUrl);
    if (bytes && bytes.length > 0) {
      out.push({ image, bytes });
    }
  }
  return out;
}

function buildReportZip(slug: string, text: string, decoded: Array<{ image: ExportImage; bytes: Uint8Array }>): Uint8Array {
  const entries: ZipEntry[] = [
    { path: `${slug}.md`, data: new TextEncoder().encode(text) },
    ...decoded.map(({ image, bytes }) => ({ path: image.path, data: bytes })),
  ];
  return buildZip(entries);
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export class CapacitorDocumentExporter implements DocumentExporter {
  private native(): boolean {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  }

  canShare(): boolean {
    return this.native() || typeof navigator.share === "function";
  }

  savesViaShareSheet(): boolean {
    return this.native();
  }

  async share(doc: MarkdownDocument): Promise<void> {
    try {
      if (this.native()) {
        await this.shareNative(doc);
      } else if (typeof navigator.share === "function") {
        await this.shareWeb(doc);
      }
    } catch {
      /* dismissed, or the platform refused */
    }
  }

  async save(doc: MarkdownDocument): Promise<void> {
    const slug = safeSlug(doc.filename);
    const decoded = decodeImages(doc.images);

    if (decoded.length > 0) {
      /* The only place the linked report is written: inside the `.zip`,
         beside the pictures it links. */
      const zipBytes = buildReportZip(slug, doc.bundleText ?? doc.text, decoded);
      if (this.native()) {
        await this.saveNativeZip(slug, zipBytes, doc);
        return;
      }
      downloadBlob(new Blob([zipBytes.slice()], { type: "application/zip" }), `${slug}.zip`);
      return;
    }

    if (this.native()) {
      await this.saveNativeMarkdown(slug, doc);
      return;
    }
    downloadBlob(new Blob([doc.text], { type: "text/markdown;charset=utf-8" }), `${slug}.md`);
  }

  private async shareWeb(doc: MarkdownDocument): Promise<void> {
    const decoded = decodeImages(doc.images);
    if (decoded.length > 0 && typeof File === "function") {
      const files = decoded.map(
        ({ image, bytes }) => new File([bytes.slice()], image.name, { type: image.mimeType }),
      );
      const payload: ShareData = { title: doc.title, text: doc.text, files };
      if (typeof navigator.canShare === "function" && navigator.canShare(payload)) {
        await navigator.share(payload);
        return;
      }
    }
    await navigator.share({ title: doc.title, text: doc.text });
  }

  private async shareNative(doc: MarkdownDocument): Promise<void> {
    const images = doc.images ?? [];
    if (images.length > 0) {
      const slug = safeSlug(doc.filename);
      const uris: string[] = [];
      for (const image of images) {
        const base64 = dataUrlBase64(image.dataUrl);
        if (!base64) continue;
        try {
          const { uri } = await Filesystem.writeFile({
            path: `${EXPORT_DIR}/${slug}-slides/${image.name}`,
            data: base64,
            directory: Directory.Cache,
            recursive: true,
          });
          uris.push(uri);
        } catch {
          /* skip unreadable/unwritable slide; fall back to text if none succeed */
        }
      }
      if (uris.length > 0) {
        await Share.share({
          title: doc.title,
          text: doc.text,
          files: uris,
          dialogTitle: "Share notes",
        });
        return;
      }
    }
    await Share.share({ title: doc.title, text: doc.text, dialogTitle: "Share notes" });
  }

  private async saveNativeZip(slug: string, zipBytes: Uint8Array, doc: MarkdownDocument): Promise<void> {
    const name = `${slug}.zip`;
    let uri: string;
    try {
      ({ uri } = await Filesystem.writeFile({
        path: `${EXPORT_DIR}/${name}`,
        data: bytesToBase64(zipBytes),
        directory: Directory.Cache,
        recursive: true,
      }));
    } catch {
      /* Filesystem plugin unavailable or write failed: fall back to the
         plain `.md`. It writes `doc.text`, which has no picture links, so the
         fallback never points at slides that are not there. */
      await this.saveNativeMarkdown(slug, doc);
      return;
    }
    try {
      await Share.share({ title: name, files: [uri], dialogTitle: "Save notes" });
    } catch {
      /* dismissed, or no app could take the file */
    }
  }

  private async saveNativeMarkdown(slug: string, doc: MarkdownDocument): Promise<void> {
    const name = `${slug}.md`;
    let uri: string;
    try {
      ({ uri } = await Filesystem.writeFile({
        path: `${EXPORT_DIR}/${name}`,
        data: doc.text,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
        recursive: true,
      }));
    } catch {
      /* No filesystem plugin in this build, or the write failed: hand over
         the text so the button still does something useful. */
      try {
        await Share.share({ title: name, text: doc.text, dialogTitle: "Save notes" });
      } catch {
        /* dismissed */
      }
      return;
    }
    try {
      await Share.share({ title: name, files: [uri], dialogTitle: "Save notes" });
    } catch {
      /* dismissed, or no app could take the file */
    }
  }
}
