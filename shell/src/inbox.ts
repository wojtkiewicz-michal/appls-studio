// Inbox: quick captures (photos, links, notes), synced through appls-projects/inbox/.
import { table, device, newId, type Rec } from "./db";
export { device, newId };
export type InboxKind = "photo" | "link" | "note";
export interface InboxItem extends Rec { kind: InboxKind; text?: string; url?: string; w?: number; h?: number; device?: string }
export const inbox = table<InboxItem>("inbox");

/** Resize a photo on the device (originals never leave the device). */
export async function preparePhoto(file: File | Blob, max = 2400): Promise<{ blob: Blob; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.round(im.naturalWidth * s), h = Math.round(im.naturalHeight * s);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d")!; cx.imageSmoothingQuality = "high"; cx.drawImage(im, 0, 0, w, h);
    const blob = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.86));
    return { blob, w, h };
  } finally { URL.revokeObjectURL(url); }
}
