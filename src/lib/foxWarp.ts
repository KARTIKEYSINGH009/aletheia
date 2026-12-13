/*
  Exact-fox mesh warp. One shared WebGL context renders the whole,
  unsliced chosen fox through a 24x24 vertex grid; each avatar blits
  the result into its own 2D canvas, so a state sheet full of foxes
  never exhausts WebGL contexts.

  Anchors measured on the exact image (759x1040, uv origin top-left):
  ear tips (.13,.02) (.56,.04), pupils (.237,.284) (.395,.284),
  nose (.316,.351), chest (.28,.58), tail base (.66,.60),
  tail tip (.93,.83), paws y .97.
  Displacement weight is 0 at the paws and lower legs and rises
  toward head, ears and tail, so the legs stay pixel-anchored.
  No limb is ever sliced, separated or moved on its own.
*/

export interface FoxWarpParams {
  headX: number; headY: number; headRot: number; // uv units, radians
  earL: number; earR: number; // twitch amount -1..1
  tail: number; // sway radians around tail base
  breath: number; // -1..1 chest expansion phase value
  lidL: number; lidR: number; // 0 open .. 1 closed
  gazeX: number; gazeY: number; // -1..1
  muzzle: number; // 0..1 speaking pulse, max ~3% scale
}

export const FOX_WARP_REST: FoxWarpParams = {
  headX: 0, headY: 0, headRot: 0, earL: 0, earR: 0, tail: 0,
  breath: 0, lidL: 0, lidR: 0, gazeX: 0, gazeY: 0, muzzle: 0,
};

const VERT = `
attribute vec2 aPos;   // clip space quad, x pre-scaled to image aspect
attribute vec2 aUv;    // uv, origin top-left
uniform vec3 uHead;    // x, y (uv), rot (rad)
uniform vec2 uEar;     // left, right twitch
uniform float uTail;
uniform float uBreath;
uniform float uMuzzle;
varying vec2 vUv;

float ellipse(vec2 p, vec2 c, vec2 r) {
  vec2 d = (p - c) / r;
  return smoothstep(1.0, 0.35, dot(d, d));
}
vec2 rotAround(vec2 p, vec2 c, float a) {
  float s = sin(a), co = cos(a);
  vec2 d = p - c;
  return c + vec2(d.x * co - d.y * s, d.x * s + d.y * co);
}

void main() {
  vec2 uv = aUv;
  vec2 p = uv;

  // Legs anchored: no displacement at or below the knees, rising
  // smoothly through the torso to the head.
  float rise = smoothstep(0.97, 0.62, uv.y);

  // Head: gentle translate + rotate around the neck.
  float headMask = ellipse(uv, vec2(0.32, 0.26), vec2(0.34, 0.30));
  vec2 headP = rotAround(p, vec2(0.32, 0.44), uHead.z);
  headP += uHead.xy;
  p = mix(p, headP, headMask);

  // Ear micro-twitch: tips move, bases stay.
  float earL = ellipse(uv, vec2(0.14, 0.10), vec2(0.11, 0.13));
  float earR = ellipse(uv, vec2(0.54, 0.11), vec2(0.11, 0.13));
  p.x += uEar.x * 0.012 * earL;
  p.y += abs(uEar.x) * 0.006 * earL;
  p.x += uEar.y * 0.012 * earR;
  p.y += abs(uEar.y) * 0.006 * earR;

  // Breathing chest: radial expansion around the cream chest.
  float chest = ellipse(uv, vec2(0.29, 0.57), vec2(0.24, 0.26));
  p += (uv - vec2(0.29, 0.57)) * (uBreath * 0.016 * chest);
  p.y -= uBreath * 0.0035 * chest;

  // Muzzle pulse while speaking: 2-4% maximum, around the nose.
  float muz = ellipse(uv, vec2(0.316, 0.365), vec2(0.13, 0.09));
  p += (uv - vec2(0.316, 0.365)) * (uMuzzle * 0.035 * muz);
  p.y += uMuzzle * 0.004 * muz;

  // Tail sway: rotate around the tail base, tail region only.
  // The hind leg (x < 0.68, low) is excluded by the mask ramp.
  float tailMask = smoothstep(0.60, 0.78, uv.x) * smoothstep(0.42, 0.58, uv.y);
  tailMask *= 1.0 - ellipse(uv, vec2(0.65, 0.88), vec2(0.09, 0.16));
  vec2 tailP = rotAround(p, vec2(0.66, 0.60), uTail);
  p = mix(p, tailP, clamp(tailMask, 0.0, 1.0));

  // Apply the leg anchor to everything except the tail mask area.
  float w = max(rise, clamp(tailMask, 0.0, 1.0) * 0.9);
  vec2 disp = (p - uv) * w;

  // uv displacement -> clip displacement (aspect 759/1040 = 0.7298)
  vec2 clip = aPos + vec2(disp.x * 2.0 * 0.7298, -disp.y * 2.0);
  vUv = uv;
  gl_Position = vec4(clip, 0.0, 1.0);
}
`;

const FRAG = `
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uLid;   // left, right closure 0..1
uniform vec2 uGaze;  // -1..1
varying vec2 vUv;

float ellipse(vec2 p, vec2 c, vec2 r) {
  vec2 d = (p - c) / r;
  return smoothstep(1.0, 0.45, dot(d, d));
}

void main() {
  vec2 uv = vUv;

  // Gaze: shift sampling inside each iris so the eye contents move,
  // clipped by the eye ellipse. Nothing is drawn over the eye.
  float eyeL = ellipse(uv, vec2(0.237, 0.284), vec2(0.052, 0.030));
  float eyeR = ellipse(uv, vec2(0.395, 0.284), vec2(0.052, 0.030));
  float eyeMask = max(eyeL, eyeR);
  uv -= uGaze * vec2(0.0075, 0.0045) * eyeMask;

  vec4 col = texture2D(uTex, uv);

  // Eyelid patches: fur colour sampled from just above her eyes,
  // feathered ellipse, only visible as the lid closes. A soft dark
  // lash line forms at the closing edge.
  vec3 furTop = vec3(0.78, 0.38, 0.13);
  vec3 furLow = vec3(0.88, 0.52, 0.22);
  float lidZoneL = ellipse(vUv, vec2(0.237, 0.276), vec2(0.058, 0.034));
  float lidZoneR = ellipse(vUv, vec2(0.395, 0.276), vec2(0.058, 0.034));
  // Lid sweeps down: cover grows from the top of the eye downward.
  float sweepL = smoothstep(0.316, 0.244, vUv.y + (1.0 - uLid.x) * 0.072);
  float sweepR = smoothstep(0.316, 0.244, vUv.y + (1.0 - uLid.y) * 0.072);
  float coverL = lidZoneL * sweepL * step(0.001, uLid.x);
  float coverR = lidZoneR * sweepR * step(0.001, uLid.y);
  float cover = max(coverL, coverR);
  if (cover > 0.001 && col.a > 0.01) {
    vec3 fur = mix(furLow, furTop, smoothstep(0.316, 0.244, vUv.y));
    // faint vertical fur streaks so the patch is not flat paint
    float streak = 0.96 + 0.04 * sin(vUv.x * 900.0 + sin(vUv.y * 300.0) * 2.0);
    col.rgb = mix(col.rgb, fur * streak, clamp(cover, 0.0, 1.0) * 0.97);
    // lash line at the lid edge
    float edgeL = smoothstep(0.006, 0.0, abs(vUv.y - (0.244 + uLid.x * 0.062))) * lidZoneL * step(0.05, uLid.x);
    float edgeR = smoothstep(0.006, 0.0, abs(vUv.y - (0.244 + uLid.y * 0.062))) * lidZoneR * step(0.05, uLid.y);
    float edge = max(edgeL, edgeR);
    col.rgb = mix(col.rgb, vec3(0.16, 0.08, 0.05), clamp(edge, 0.0, 1.0) * 0.55);
  }

  gl_FragColor = col;
}
`;

interface Renderer {
  gl: WebGLRenderingContext;
  canvas: HTMLCanvasElement;
  uniforms: Record<string, WebGLUniformLocation | null>;
  indexCount: number;
  ready: boolean;
  failed: boolean;
}

let renderer: Renderer | null = null;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createRenderer(imageSrc: string): Renderer {
  const canvas = document.createElement('canvas');
  const gl = (canvas.getContext('webgl', {
    alpha: true, premultipliedAlpha: false, antialias: true,
    preserveDrawingBuffer: true,
  }) || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
  const base: Renderer = { gl: gl as WebGLRenderingContext, canvas, uniforms: {}, indexCount: 0, ready: false, failed: !gl };
  if (!gl) return base;

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) { base.failed = true; return base; }
  const prog = gl.createProgram();
  if (!prog) { base.failed = true; return base; }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { base.failed = true; return base; }
  gl.useProgram(prog);

  // 24x24 grid over the image quad.
  const N = 24;
  const aspect = 759 / 1040;
  const verts: number[] = [];
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const v = j / N; // 0 top
      verts.push((u * 2 - 1) * aspect, 1 - v * 2, u, v);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + 1;
      const c = a + N + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  const aUv = gl.getAttribLocation(prog, 'aUv');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  base.indexCount = idx.length;

  for (const name of ['uHead', 'uEar', 'uTail', 'uBreath', 'uMuzzle', 'uLid', 'uGaze', 'uTex']) {
    base.uniforms[name] = gl.getUniformLocation(prog, name);
  }

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const img = new Image();
  img.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    base.ready = true;
  };
  img.onerror = () => { base.failed = true; };
  img.src = imageSrc;

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  return base;
}

/**
 * Render the warped exact fox into target 2D canvas.
 * Returns false when WebGL is unavailable or texture not ready yet,
 * so the caller keeps the whole-image fallback visible.
 */
export function renderFoxWarp(
  target: HTMLCanvasElement,
  imageSrc: string,
  params: FoxWarpParams,
  pixelSize: number,
): boolean {
  if (!renderer) renderer = createRenderer(imageSrc);
  const r = renderer;
  if (r.failed || !r.ready) return false;
  const gl = r.gl;
  const size = Math.max(2, Math.round(pixelSize));
  if (r.canvas.width !== size || r.canvas.height !== size) {
    r.canvas.width = size;
    r.canvas.height = size;
  }
  gl.viewport(0, 0, size, size);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform3f(r.uniforms.uHead, params.headX, params.headY, params.headRot);
  gl.uniform2f(r.uniforms.uEar, params.earL, params.earR);
  gl.uniform1f(r.uniforms.uTail, params.tail);
  gl.uniform1f(r.uniforms.uBreath, params.breath);
  gl.uniform1f(r.uniforms.uMuzzle, params.muzzle);
  gl.uniform2f(r.uniforms.uLid, params.lidL, params.lidR);
  gl.uniform2f(r.uniforms.uGaze, params.gazeX, params.gazeY);
  gl.uniform1i(r.uniforms.uTex, 0);
  gl.drawElements(gl.TRIANGLES, r.indexCount, gl.UNSIGNED_SHORT, 0);

  if (target.width !== size || target.height !== size) {
    target.width = size;
    target.height = size;
  }
  const ctx = target.getContext('2d');
  if (!ctx) return false;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(r.canvas, 0, 0);
  return true;
}
