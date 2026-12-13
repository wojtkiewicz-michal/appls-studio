// Still export: the scene is rendered in bands on the GPU and streamed into the PNG or JPEG encoder,
// so large prints work within iPad Safari's canvas limits.
import type { Scene } from "../effects/types";
import type { Renderer } from "../render/gl";
import { SRGB_ICC } from "./icc";
import { JpegStreamEncoder, type Sink } from "./jpeg";
import { PngStreamEncoder } from "./png";

export function stillSize(aspect: number, longEdge: number) {
  return aspect >= 1 ? { w: longEdge, h: Math.round(longEdge / aspect) } : { w: Math.round(longEdge * aspect), h: longEdge };
}

export async function renderStill(o: {
  gl: Renderer; scene: Scene; longEdge: number; format: "png" | "jpeg"; quality?: number; dpi?: number;
  sink: Sink; onProgress?: (f: number) => void; signal?: AbortSignal;
}): Promise<{ w: number; h: number }> {
  const { w: W, h: H } = stillSize(o.scene.aspect, o.longEdge);
  const enc = o.format === "jpeg"
    ? new JpegStreamEncoder(W, H, o.sink, { quality: o.quality ?? 95, dpi: o.dpi ?? 300, icc: SRGB_ICC })
    : new PngStreamEncoder(W, H, o.sink, { dpi: o.dpi ?? 300, icc: SRGB_ICC });
  await enc.start();
  const tileW = Math.min(W, 4096, o.gl.maxRB), BAND = 256;
  const band = new Uint8ClampedArray(W * BAND * 4);
  const buf = new Uint8Array(tileW * BAND * 4);
  try {
    for (let y0 = 0; y0 < H; y0 += BAND) {
      if (o.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      const rows = Math.min(BAND, H - y0);
      for (let x0 = 0; x0 < W; x0 += tileW) {
        const cols = Math.min(tileW, W - x0);
        const px = o.gl.region(o.scene, W, H, x0, y0, cols, rows, buf.subarray(0, cols * rows * 4));
        for (let r = 0; r < rows; r++) band.set(px.subarray(r * cols * 4, (r + 1) * cols * 4), (r * W + x0) * 4);
      }
      await enc.addRows(band.subarray(0, rows * W * 4), rows);
      o.onProgress?.(Math.min(1, (y0 + rows) / H));
      await new Promise((r) => setTimeout(r, 0));
    }
    await enc.finish();
  } finally {
    o.gl.freeBand();
  }
  return { w: W, h: H };
}
