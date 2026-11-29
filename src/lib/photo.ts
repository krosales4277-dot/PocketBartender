// Client-side photo prep for /api/vision: long edge <= 1568 px, JPEG, base64. The original never leaves the phone and
// nothing here writes the photo to storage (privacy-by-design). Pure maths is unit-tested in tests/unit/photo.test.ts.
import { MAX_IMAGE_BASE64_CHARS } from "../shared/contracts/vision";

export const MAX_EDGE = 1568;
export const JPEG_QUALITY = 0.8;

/** Scale (never up) so the longer edge is at most `max`, keeping the aspect ratio. */
export function fitWithin(width: number, height: number, max: number = MAX_EDGE): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const longest = Math.max(w, h);
  if (longest <= max) return { width: w, height: h };
  const k = max / longest;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** "data:image/jpeg;base64,AAAA" to "AAAA". */
export function base64FromDataUrl(dataUrl: string): string {
  const i = dataUrl.indexOf(",");
  return i < 0 ? "" : dataUrl.slice(i + 1);
}

export interface PreparedPhoto { blob: Blob; base64: string; width: number; height: number }

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob> =>
  new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("encode"))), "image/jpeg", quality));

const readBase64 = (blob: Blob): Promise<string> =>
  new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(base64FromDataUrl(String(r.result)));
    r.onerror = () => fail(r.error ?? new Error("read"));
    r.readAsDataURL(blob);
  });

/** Decode, shrink to <= 1568 px, encode as JPEG. Steps down in size and quality if it is still over the API limit. */
export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  const img = await decode(file);
  try {
    for (const [edge, quality] of [[MAX_EDGE, JPEG_QUALITY], [1200, 0.7], [900, 0.6]] as const) {
      const { width, height } = fitWithin(img.width, img.height, edge);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(img.source, 0, 0, width, height);
      const blob = await toBlob(canvas, quality);
      const base64 = await readBase64(blob);
      if (base64.length <= MAX_IMAGE_BASE64_CHARS) return { blob, base64, width, height };
    }
    throw new Error("too large");
  } finally {
    img.close();
  }
}

/** Items the photo reader is at least this sure about start selected; the rest are offered but start unselected. The server already drops anything under 0.3. */
export const PRESELECT_CONFIDENCE = 0.5;

export function splitByConfidence(items: readonly { name: string; confidence: number }[]): { selected: string[]; maybe: string[] } {
  const selected: string[] = [];
  const maybe: string[] = [];
  for (const i of items) {
    const name = i.name.trim().toLowerCase();
    if (!name || selected.includes(name) || maybe.includes(name)) continue;
    (i.confidence >= PRESELECT_CONFIDENCE ? selected : maybe).push(name);
  }
  return { selected, maybe };
}
