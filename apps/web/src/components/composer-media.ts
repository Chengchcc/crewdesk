export interface ImageAttachment {
  type: "image";
  mediaType: string;
  base64: string;
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = "image/png,image/jpeg,image/gif,image/webp";

const DIRECT_IMAGE_TYPE = /^image\/(png|jpeg|gif|webp)$/i;
const DATA_IMG_SRC_RE =
  /<img[^>]+src=["']data:(image\/(?:png|jpeg|jpg|gif|webp));base64,([A-Za-z0-9+/=\s]+)["']/i;

export type ImageReadResult =
  | { ok: true; attachment: ImageAttachment }
  | { ok: false; reason: "unsupported" | "too_large" | "decode_failed" };

/** Normalize MIME variants (e.g. image/jpg -> image/jpeg, image/x-png -> image/png). */
export function normalizeImageMime(mime: string): string {
  const lower = mime.trim().toLowerCase();
  if (lower === "image/jpg") return "image/jpeg";
  if (lower === "image/x-png") return "image/png";
  return lower;
}

/** Extract inline data:image URI from copied HTML (e.g. copying an <img> from a page). */
export function extractHtmlDataImage(html: string): ImageAttachment | null {
  const m = DATA_IMG_SRC_RE.exec(html);
  if (!m?.[1] || !m[2]) return null;
  const mediaType = normalizeImageMime(m[1]);
  const base64 = m[2].replace(/\s+/g, "");
  if (!base64) return null;
  return { type: "image", mediaType, base64 };
}

/** Collect pasted image files (and optional HTML data:image fallback) from a ClipboardEvent. */
export function extractClipboardImages(clipboardData: {
  items?: ArrayLike<{ kind: string; type: string; getAsFile(): File | null }>;
  files?: ArrayLike<File>;
  getData?: (format: string) => string;
}): { files: File[]; inlineImages: ImageAttachment[] } {
  const files: File[] = [];
  const seen = new Set<string>();

  const pushFile = (file: File | null, fallbackType = "") => {
    if (!file) return;
    const effectiveType = normalizeImageMime(file.type || fallbackType);
    if (!effectiveType.startsWith("image/")) return;
    const key = `${file.name}:${file.size}:${effectiveType}`;
    if (seen.has(key)) return;
    seen.add(key);
    files.push(file);
  };

  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item && item.kind === "file") {
        pushFile(item.getAsFile(), item.type);
      }
    }
  }

  if (clipboardData.files) {
    for (let i = 0; i < clipboardData.files.length; i++) {
      pushFile(clipboardData.files[i] ?? null);
    }
  }

  const inlineImages: ImageAttachment[] = [];
  if (files.length === 0 && clipboardData.getData) {
    const plain = clipboardData.getData("text/plain").trim();
    const html = clipboardData.getData("text/html");
    if (plain === "" && html) {
      const img = extractHtmlDataImage(html);
      if (img) inlineImages.push(img);
    }
  }

  return { files, inlineImages };
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("non-string FileReader result"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
}

/** Convert any browser-decodable image (bmp, tiff, avif, svg, etc.) to PNG via canvas. */
async function transcodeToPngDataUrl(blob: Blob): Promise<string> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image decode failed"));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Read a File/Blob into a normalized ImageAttachment, converting exotic image/* formats to PNG. */
export async function readImageToAttachment(
  file: File,
  maxBytes = MAX_IMAGE_BYTES,
): Promise<ImageReadResult> {
  const mime = normalizeImageMime(file.type);
  if (!mime.startsWith("image/")) {
    return { ok: false, reason: "unsupported" };
  }
  if (file.size > maxBytes) {
    return { ok: false, reason: "too_large" };
  }
  try {
    if (DIRECT_IMAGE_TYPE.test(mime)) {
      const dataUrl = await readDataUrl(file);
      const comma = dataUrl.indexOf(",");
      if (comma < 0) return { ok: false, reason: "decode_failed" };
      return {
        ok: true,
        attachment: { type: "image", mediaType: mime, base64: dataUrl.slice(comma + 1) },
      };
    }
    // Non-standard clipboard image (e.g. image/bmp from Windows Snipping Tool or image/avif)
    const pngDataUrl = await transcodeToPngDataUrl(file);
    const comma = pngDataUrl.indexOf(",");
    if (comma < 0) return { ok: false, reason: "decode_failed" };
    return {
      ok: true,
      attachment: { type: "image", mediaType: "image/png", base64: pngDataUrl.slice(comma + 1) },
    };
  } catch {
    return { ok: false, reason: "decode_failed" };
  }
}

/** Convert an image Blob (any browser-decodable format) to PNG Blob for ClipboardItem. */
async function blobToPngBlob(rawBlob: Blob, mediaType: string): Promise<Blob> {
  const normalized = normalizeImageMime(mediaType || rawBlob.type);
  if (normalized === "image/png") return rawBlob;
  const pngDataUrl = await transcodeToPngDataUrl(rawBlob);
  const comma = pngDataUrl.indexOf(",");
  if (comma < 0) return rawBlob;
  const pngBin = atob(pngDataUrl.slice(comma + 1));
  const pngBytes = new Uint8Array(pngBin.length);
  for (let i = 0; i < pngBin.length; i++) {
    pngBytes[i] = pngBin.charCodeAt(i);
  }
  return new Blob([pngBytes], { type: "image/png" });
}

/** Convert base64 image data to a PNG Blob suitable for navigator.clipboard.write(). */
async function dataImageToPngBlob(mediaType: string, base64: string): Promise<Blob> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const normalized = normalizeImageMime(mediaType);
  return blobToPngBlob(new Blob([bytes], { type: normalized }), normalized);
}

/** Copy an inline base64 or artifact-backed image directly to the OS clipboard as image/png. */
export async function copyDataImageToClipboard(
  mediaType: string,
  base64: string,
  artifactRawHref?: string,
): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    throw new Error("Clipboard image write is not supported in this browser context");
  }
  let pngBlob: Blob;
  if (artifactRawHref && !base64) {
    const resp = await fetch(artifactRawHref, { credentials: "include" });
    if (!resp.ok) throw new Error(`Failed to fetch image: ${resp.status}`);
    const rawBlob = await resp.blob();
    pngBlob = await blobToPngBlob(rawBlob, mediaType);
  } else {
    pngBlob = await dataImageToPngBlob(mediaType, base64);
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
}
