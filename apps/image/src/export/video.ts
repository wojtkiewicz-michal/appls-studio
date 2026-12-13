// Video export: every frame rendered at its exact time on the GPU, encoded with WebCodecs, packed into MP4.
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import type { Scene } from "../effects/types";
import type { Renderer } from "../render/gl";
import type { Sink } from "./jpeg";

const AVC = ["avc1.640034", "avc1.640033", "avc1.640028", "avc1.4d0034", "avc1.4d0028", "avc1.42003e", "avc1.42001f"];

async function pickVideoCodec(w: number, h: number, bitrate: number, fps: number) {
  for (const codec of AVC) {
    const cfg: VideoEncoderConfig = { codec, width: w, height: h, bitrate, framerate: fps, avc: { format: "avc" } };
    try {
      if ((await VideoEncoder.isConfigSupported(cfg)).supported) return { cfg, mux: "avc" as const };
    } catch { /* try next */ }
  }
  const vp9: VideoEncoderConfig = { codec: "vp09.00.40.08", width: w, height: h, bitrate, framerate: fps };
  if ((await VideoEncoder.isConfigSupported(vp9)).supported) return { cfg: vp9, mux: "vp9" as const };
  throw new Error("This browser cannot encode video at this size.");
}

export const videoSupported = () => typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";

export function videoSize(aspect: number, longEdge: number) {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return aspect >= 1 ? { w: even(longEdge), h: even(longEdge / aspect) } : { w: even(longEdge * aspect), h: even(longEdge) };
}

export async function renderVideo(o: {
  gl: Renderer; scene: (t: number) => Scene; aspect: number; longEdge: number; seconds: number; fps: number; bitrate: number;
  sink: Sink; onProgress?: (f: number, label: string) => void; signal?: AbortSignal;
}): Promise<{ codec: string; w: number; h: number }> {
  if (!videoSupported()) throw new Error("This browser has no video encoder (WebCodecs).");
  const { w: W, h: H } = videoSize(o.aspect, o.longEdge);
  const frames = Math.max(1, Math.round(o.seconds * o.fps));
  const vc = await pickVideoCodec(W, H, o.bitrate, o.fps);
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: vc.mux, width: W, height: H, frameRate: o.fps }, fastStart: "in-memory", firstTimestampBehavior: "offset" });
  let encErr: Error | null = null;
  const venc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (encErr = e as Error) });
  venc.configure(vc.cfg);
  const buf = new Uint8Array(W * H * 4);
  try {
    for (let f = 0; f < frames; f++) {
      if (o.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      if (encErr) throw encErr;
      o.gl.region(o.scene(f / o.fps), W, H, 0, 0, W, H, buf);
      const ts = Math.round((f * 1e6) / o.fps);
      const vf = new VideoFrame(buf, { format: "RGBA", codedWidth: W, codedHeight: H, timestamp: ts, duration: Math.round(1e6 / o.fps) });
      venc.encode(vf, { keyFrame: f % (o.fps * 2) === 0 });
      vf.close();
      while (venc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
      if (f % 5 === 0) {
        o.onProgress?.(f / frames, `Frame ${f} of ${frames}`);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await venc.flush();
    venc.close();
  } finally {
    o.gl.freeBand();
  }
  if (encErr) throw encErr;
  muxer.finalize();
  await o.sink(new Uint8Array(target.buffer));
  o.onProgress?.(1, "Done");
  return { codec: vc.cfg.codec, w: W, h: H };
}
