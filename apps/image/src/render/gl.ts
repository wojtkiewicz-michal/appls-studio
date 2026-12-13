// WebGL 2 renderer for mirror scenes. Every pixel follows the eye ray to its mirror, reflects it about the
// mirror's normal, unfolds it through the canvas plane and samples the image where it meets the image plane.
// A flat mirror therefore shows the image exactly. Exports render in bands into a multisampled framebuffer,
// so the file size is not limited by the canvas size of the device.
import type { Scene } from "../effects/types";

const VS = `#version 300 es
in vec3 aP; in vec3 aN; in float aS;
uniform float uF; uniform vec2 uH; uniform vec4 uX;
out vec3 vW; out vec3 vN; out float vS;
void main() {
  vW = aP; vN = aN; vS = aS;
  float w = uF - aP.z;
  vec2 p = aP.xy * uF / uH;
  gl_Position = vec4(p * uX.xy + uX.zw * w, -aP.z * w, w);
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vN; in float vS;
uniform sampler2D uT;
uniform float uF, uD, uE, uC, uSa;
uniform vec2 uIC, uIS;
uniform int uEdge, uMono, uInv;
uniform vec3 uBg;
out vec4 o;
vec3 adj(vec3 c) {
  c *= exp2(uE);
  c = (c - 0.5) * uC + 0.5;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSa);
  if (uMono == 1) c = vec3(dot(c, vec3(0.2126, 0.7152, 0.0722)));
  if (uInv == 1) c = 1.0 - c;
  return clamp(c, 0.0, 1.0);
}
void main() {
  vec3 n = normalize(vN);
  vec3 d = normalize(vW - vec3(0.0, 0.0, uF));
  vec3 r = reflect(d, n);
  r.z = -r.z; // unfold the reflection through the canvas plane
  bool away = r.z > -1e-4;
  float t = (-uD - vW.z) / min(r.z, -1e-4);
  vec3 P = vW + t * r;
  vec2 q = P.xy * uF / (uF + uD);
  vec2 uv = (q - uIC) / uIS + 0.5;
  uv.y = 1.0 - uv.y;
  vec2 gx = dFdx(uv), gy = dFdy(uv);
  bool outside = any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)));
  if (uEdge == 0) uv = 1.0 - abs(mod(uv, 2.0) - 1.0); else uv = clamp(uv, 0.0, 1.0);
  vec3 c = adj(textureGrad(uT, uv, gx, gy).rgb) * vS;
  if (away || (uEdge == 2 && outside)) c = uBg;
  o = vec4(c, 1.0);
}`;

const FS_FLAT = `#version 300 es
precision highp float;
uniform vec3 uCol;
out vec4 o;
void main() { o = vec4(uCol, 1.0); }`;

interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }

/** Maps the composition (NDC -1..1 both ways) to part of the target: ndc' = ndc * s + t. */
export interface Xf { sx: number; sy: number; tx: number; ty: number }
export const IDENTITY: Xf = { sx: 1, sy: 1, tx: 0, ty: 0 };

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly maxTex: number;
  readonly maxRB: number;
  private main: Prog;
  private flat: Prog;
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private tex: WebGLTexture;
  private band: { w: number; h: number; ms: WebGLFramebuffer; rs: WebGLFramebuffer; rbs: WebGLRenderbuffer[] } | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false, alpha: false });
    if (!gl) throw new Error("This browser has no WebGL 2, which the app needs.");
    this.gl = gl;
    this.maxTex = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 8192);
    this.maxRB = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    this.main = this.prog(VS, FS);
    this.flat = this.prog(VS, FS_FLAT);
    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
    this.tex = gl.createTexture()!;
  }

  private prog(vs: string, fs: string): Prog {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
      gl.attachShader(p, sh);
    }
    gl.bindAttribLocation(p, 0, "aP"); gl.bindAttribLocation(p, 1, "aN"); gl.bindAttribLocation(p, 2, "aS");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    const u: Prog["u"] = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i)!; u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }

  /** Upload the source image (scaled down to what the GPU, and iPad memory, allow). */
  setImage(src: TexImageSource, w: number, h: number, ios: boolean): { tw: number; th: number } {
    const gl = this.gl;
    let k = Math.min(1, this.maxTex / Math.max(w, h));
    if (ios) k = Math.min(k, Math.sqrt(16.7e6 / (w * h)));
    let up: TexImageSource = src, tw = w, th = h;
    if (k < 1) {
      tw = Math.round(w * k); th = Math.round(h * k);
      const c = document.createElement("canvas");
      c.width = tw; c.height = th;
      c.getContext("2d")!.drawImage(src as CanvasImageSource, 0, 0, tw, th);
      up = c;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, up);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const an = gl.getExtension("EXT_texture_filter_anisotropic");
    if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return { tw, th };
  }

  /** Draw a scene into the bound framebuffer area. `rect` (px, bottom-left origin) is filled with the background first. */
  private drawInto(s: Scene, xf: Xf, rect: [number, number, number, number] | null) {
    const gl = this.gl, u = s.u;
    if (rect) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(rect[0], rect[1], rect[2], rect[3]);
    }
    gl.clearColor(u.bg[0], u.bg[1], u.bg[2], 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const m = this.main.u;
    gl.useProgram(this.main.p);
    gl.uniform1f(m.uF, u.F); gl.uniform2f(m.uH, s.aspect / 2, 0.5); gl.uniform4f(m.uX, xf.sx, xf.sy, xf.tx, xf.ty);
    gl.uniform1f(m.uD, u.D); gl.uniform1f(m.uE, u.exp); gl.uniform1f(m.uC, u.con); gl.uniform1f(m.uSa, u.sat);
    gl.uniform2f(m.uIC, u.imgC[0], u.imgC[1]); gl.uniform2f(m.uIS, u.imgS[0], u.imgS[1]);
    gl.uniform1i(m.uEdge, u.edge); gl.uniform1i(m.uMono, u.mono ? 1 : 0); gl.uniform1i(m.uInv, u.inv ? 1 : 0);
    gl.uniform3f(m.uBg, u.bg[0], u.bg[1], u.bg[2]);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(m.uT, 0);
    gl.bufferData(gl.ARRAY_BUFFER, s.tris, gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, s.tris.length / 7);
    if (s.lines.length) {
      const f = this.flat.u;
      gl.useProgram(this.flat.p);
      gl.uniform1f(f.uF, u.F); gl.uniform2f(f.uH, s.aspect / 2, 0.5); gl.uniform4f(f.uX, xf.sx, xf.sy, xf.tx, xf.ty);
      gl.uniform3f(f.uCol, u.olc[0], u.olc[1], u.olc[2]);
      gl.bufferData(gl.ARRAY_BUFFER, s.lines, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, s.lines.length / 7);
    }
  }

  /** Preview on the canvas: stage colour around the composition, which sits at rect (css px, top-left origin). */
  preview(s: Scene, rect: { x: number; y: number; w: number; h: number }, dpr: number, stage: [number, number, number]) {
    const gl = this.gl, W = this.canvas.width, H = this.canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.clearColor(stage[0], stage[1], stage[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const x0 = rect.x * dpr, y0 = H - (rect.y + rect.h) * dpr, w = rect.w * dpr, h = rect.h * dpr;
    const l = (x0 / W) * 2 - 1, r = ((x0 + w) / W) * 2 - 1, b = (y0 / H) * 2 - 1, t = ((y0 + h) / H) * 2 - 1;
    const sc = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0))];
    this.drawInto(s, { sx: (r - l) / 2, sy: (t - b) / 2, tx: (l + r) / 2, ty: (b + t) / 2 }, [sc[0], sc[1], Math.min(W, Math.ceil(x0 + w)) - sc[0], Math.min(H, Math.ceil(y0 + h)) - sc[1]]);
  }

  private ensureBand(w: number, h: number) {
    const gl = this.gl;
    if (this.band && this.band.w >= w && this.band.h >= h) return this.band;
    this.freeBand();
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    const rb = (fmt: number, ms: number) => { const r = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, ms, fmt, w, h); return r; };
    const c = rb(gl.RGBA8, samples), d = rb(gl.DEPTH_COMPONENT24, samples), rc = rb(gl.RGBA8, 0);
    const ms = gl.createFramebuffer()!, rs = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`The GPU refused a ${w} × ${h} frame`);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rs);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rc);
    this.band = { w, h, ms, rs, rbs: [c, d, rc] };
    return this.band;
  }

  freeBand() {
    const gl = this.gl;
    if (!this.band) return;
    gl.deleteFramebuffer(this.band.ms); gl.deleteFramebuffer(this.band.rs);
    for (const r of this.band.rbs) gl.deleteRenderbuffer(r);
    this.band = null;
  }

  /**
   * Render pixels x0..x0+cols, y0..y0+rows (top-left origin) of a W × H image of the scene.
   * Returns RGBA rows, top row first.
   */
  region(s: Scene, W: number, H: number, x0: number, y0: number, cols: number, rows: number, out?: Uint8Array): Uint8Array {
    const gl = this.gl;
    const b = this.ensureBand(cols, rows);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.ms);
    gl.viewport(0, 0, cols, rows);
    // the region's NDC window; y is flipped so the framebuffer's first row is the region's top row
    const l = -1 + (2 * x0) / W, r = -1 + (2 * (x0 + cols)) / W, t = 1 - (2 * y0) / H, bt = 1 - (2 * (y0 + rows)) / H;
    const sx = 2 / (r - l), sy = 2 / (t - bt);
    this.drawInto(s, { sx, sy: -sy, tx: (-(l + r) / 2) * sx, ty: ((t + bt) / 2) * sy }, [0, 0, cols, rows]);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, b.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.rs);
    gl.blitFramebuffer(0, 0, cols, rows, 0, 0, cols, rows, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.rs);
    const px = out ?? new Uint8Array(cols * rows * 4);
    gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return px;
  }
}
