import { Logo } from "@operant/ui";
import { useEffect, useRef, useState } from "react";

/*
 * The sign-in scene: Operant's mark (three pebbles) as polished obsidian, raymarched in WebGL
 * (no libraries, so the page's script policy stays 'self'). The mark fades in from a soft blur,
 * leans toward the cursor (gravity) and springs back; dragging turns it; a click sends a ripple
 * through the smoke and knocks the pebbles. Low-powered devices, and people who turn the
 * animation off, get one still frame instead.
 */

/*
 * The pebbles are traced from logo.png (1 unit = 643px of the 2000px artwork, y up); the shader
 * holds their inner corners and its rounding adds the soft edge back.
 */
/** Where each pebble's centre sits; bodies move and turn about these points. */
const CENTRES: [number, number][] = [
  [0, 0.42],
  [-0.66, -0.66],
  [0.66, -0.66],
];

const MAX_RIPPLES = 6;
const CAMERA_Z = 9;
const FOCAL = 1.75;
/** The mark sits a little above centre, clear of the headline. */
const LIFT = 0.07;

const VERT = `attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec4 uBodies[3];
uniform mat3 uInvRot;
uniform vec2 uMouse;
uniform float uMouseOn;
uniform vec4 uRipples[${MAX_RIPPLES}];
uniform float uReveal;
uniform float uBlur;

// Colours are linear light (the shader converts to the screen at the end).
const vec3 INK = vec3(0.0026, 0.0029, 0.0044);
const vec3 EMBER = vec3(0.957, 0.376, 0.212);
const vec3 INDIGO = vec3(0.30, 0.32, 0.85);

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
// Signed distance to a convex polygon (counter-clockwise corners).
float edge(vec2 p, vec2 a, vec2 b, inout float d, inout float inside) {
  d = min(d, seg(p, a, b));
  vec2 e = b - a, w = p - a;
  inside = min(inside, e.x * w.y - e.y * w.x);
  return 0.0;
}
float poly4(vec2 p, vec2 a, vec2 b, vec2 c, vec2 e) {
  float d = 1e3, s = 1e3;
  edge(p, a, b, d, s); edge(p, b, c, d, s); edge(p, c, e, d, s); edge(p, e, a, d, s);
  return s >= 0.0 ? -d : d;
}
float poly5(vec2 p, vec2 a, vec2 b, vec2 c, vec2 e, vec2 f) {
  float d = 1e3, s = 1e3;
  edge(p, a, b, d, s); edge(p, b, c, d, s); edge(p, c, e, d, s); edge(p, e, f, d, s); edge(p, f, a, d, s);
  return s >= 0.0 ? -d : d;
}

// A pebble: the outline, softened, with a gently domed face.
float pebble(vec3 p, vec2 centre, float d2) {
  vec2 r = p.xy - centre;
  float h = 0.035 + 0.16 * exp(-dot(r, r) * 2.4);
  vec2 w = vec2(d2, abs(p.z) - h);
  return (min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.15) * 0.8;
}

vec3 body(vec3 p, vec4 b, vec2 centre) {
  p -= b.xyz;
  vec2 q = p.xy - centre;
  float c = cos(-b.w), s = sin(-b.w);
  return vec3(mat2(c, s, -s, c) * q + centre, p.z);
}

// Distance to the mark, in the mark's own space.
float mark(vec3 p) {
  vec3 a = body(p, uBodies[0], vec2(0.0, 0.42));
  vec3 b = body(p, uBodies[1], vec2(-0.66, -0.66));
  vec3 c = body(p, uBodies[2], vec2(0.66, -0.66));
  float d = pebble(a, vec2(0.0, 0.42), poly4(a.xy, vec2(0.00, 0.98), vec2(-0.50, 0.34), vec2(0.00, 0.02), vec2(0.50, 0.34)));
  d = smin(d, pebble(b, vec2(-0.66, -0.66), poly5(b.xy, vec2(-0.79, -0.06), vec2(-1.14, -0.68), vec2(-0.98, -1.10), vec2(-0.28, -1.08), vec2(-0.28, -0.36))), 0.1);
  d = smin(d, pebble(c, vec2(0.66, -0.66), poly5(c.xy, vec2(0.28, -0.36), vec2(0.28, -1.08), vec2(0.98, -1.10), vec2(1.14, -0.68), vec2(0.79, -0.06))), 0.1);
  return d;
}

float map(vec3 p) { return mark(uInvRot * p); }

vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.0015, 0.0);
  return normalize(vec3(
    map(p + e.xyy) - map(p - e.xyy),
    map(p + e.yxy) - map(p - e.yxy),
    map(p + e.yyx) - map(p - e.yyx)));
}

// A dark studio: a white softbox above, an ember strip on the left, indigo fill on the right.
vec3 studio(vec3 r) {
  vec3 c = mix(vec3(0.006, 0.006, 0.01), vec3(0.03, 0.032, 0.05), r.y * 0.5 + 0.5);
  float top = smoothstep(0.62, 0.9, r.y) * smoothstep(0.75, 0.2, abs(r.x));
  c += vec3(1.0) * top * 2.2;
  float ember = smoothstep(0.9, 0.995, dot(r, normalize(vec3(-0.9, 0.15, 0.45))));
  c += EMBER * ember * 1.4;
  float fill = smoothstep(0.55, 0.95, dot(r, normalize(vec3(0.95, -0.1, 0.35))));
  c += INDIGO * fill * 0.5;
  return c;
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = m * p;
    a *= 0.5;
  }
  return v;
}

// A dark eye where the mark sits, ringed by smoke that streams outward, with bright filaments
// along the edge of the void and a few stars. Ripples and the cursor's pull bend it.
vec3 field(vec2 uv) {
  vec2 q = uv - vec2(0.0, ${LIFT.toFixed(2)});
  float wave = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 4.0) continue;
    vec2 dv = uv - r.xy;
    float d = length(dv) + 1e-4;
    float front = age * 0.55;
    float w = sin((d - front) * 30.0) * exp(-abs(d - front) * 7.0) * exp(-age * 1.0) * r.w;
    q += dv / d * w * 0.03;
    wave += w;
  }
  // Gravity: the smoke is drawn toward the cursor.
  if (uMouseOn > 0.0) {
    vec2 dm = uMouse - vec2(0.0, ${LIFT.toFixed(2)}) - q;
    float dd = dot(dm, dm);
    q += dm * (0.012 / (dd + 0.02)) * uMouseOn;
  }

  float t = uTime * 0.025;
  float r = length(q);
  vec2 dir = q / (r + 1e-4);
  // Curl the coordinates so wisps twist rather than run straight.
  vec2 warp = vec2(fbm(q * 3.2 + vec2(t, 0.0)), fbm(q * 3.2 + vec2(5.2, 1.3 - t))) - 0.5;
  // Mostly a function of direction: streaks that radiate from the centre.
  vec2 p = dir * 1.7 + q * 1.3 + warp * 1.7;
  float edge = 0.33 + 0.16 * (fbm(dir * 2.3 + vec2(1.7, t * 0.6)) - 0.45);
  float outside = smoothstep(edge - 0.015, edge + 0.07, r);
  float halo = outside * exp(-max(r - edge, 0.0) * 3.2);

  // Streaks: fast around the circle, slow along the radius, so they stream outward.
  float streak = fbm(dir * 4.2 + warp * 0.7 + vec2(r * 0.9 - t, t * 0.5));
  // Clouds: curling smoke over the top of the streaks.
  float cloud = fbm(q * 2.3 + warp * 1.4 + vec2(t, -t));
  float dens = pow(clamp(streak * 0.62 + cloud * 0.62, 0.0, 1.0), 2.6) * 2.4;
  float fine = fbm(q * 7.0 + warp * 2.2 + vec2(t * 1.5));
  float wisps = dens * (0.55 + 0.8 * fine) * halo;

  // Bright crackles hugging the rim of the void, in a few places only.
  float ridge = 1.0 - abs(fbm(p * 5.0 + vec2(2.0, t)) * 2.0 - 1.0);
  float patches = smoothstep(0.5, 0.62, fbm(dir * 2.6 + 9.0));
  float rim = pow(ridge, 14.0) * smoothstep(edge - 0.01, edge + 0.03, r) * exp(-max(r - edge, 0.0) * 11.0) * patches;

  vec3 c = INK;
  c += vec3(0.30, 0.31, 0.34) * wisps * 0.06;
  c += vec3(0.30, 0.31, 0.34) * halo * 0.005;
  c += vec3(0.95, 0.96, 1.0) * rim * 0.65;
  // A breath of the brand's warmth where the smoke is thickest, and near the cursor.
  c += EMBER * wisps * fine * 0.006;
  c += EMBER * uMouseOn * 0.03 * exp(-length(uv - uMouse) * 6.0) * halo;
  // Ripple fronts catch the light as they pass through the smoke.
  c += vec3(0.85, 0.86, 0.9) * max(wave, 0.0) * (0.006 + wisps * 0.25) * outside;

  // Sparse stars, away from the void.
  vec2 sc = uv * 90.0;
  vec2 cell = floor(sc);
  float h = hash(cell + 17.0);
  if (h > 0.9965) {
    vec2 at = vec2(hash(cell + 3.1), hash(cell + 7.7)) * 0.6 + 0.2;
    float star = smoothstep(0.09, 0.0, length(fract(sc) - at));
    c += vec3(0.9, 0.92, 1.0) * star * (0.3 + 0.7 * hash(cell + 9.0)) * outside;
  }

  float vignette = smoothstep(1.3, 0.2, length(uv * vec2(0.8, 1.05)));
  return c * (0.35 + 0.65 * vignette);
}

vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 col = field(uv);

  vec3 ro = vec3(0.0, 0.0, ${CAMERA_Z.toFixed(1)});
  vec3 rd = normalize(vec3(uv - vec2(0.0, ${LIFT.toFixed(2)}), -${FOCAL.toFixed(2)}));
  // Only march rays that can reach the mark.
  float b = dot(ro, rd);
  float disc = b * b - dot(ro, ro) + 2.9 * 2.9;
  if (disc > 0.0 && uReveal > 0.0) {
    float t = max(-b - sqrt(disc), 0.0);
    float tEnd = -b + sqrt(disc);
    bool hit = false;
    float minD = 1e3, tMin = t;
    for (int i = 0; i < 90; i++) {
      float d = map(ro + rd * t);
      if (d < minD) { minD = d; tMin = t; }
      if (d < 0.0008) { hit = true; break; }
      t += d * 0.9;
      if (t > tEnd) break;
    }
    // Coming into focus: while uBlur > 0 the mark spreads softly past its outline.
    float soft = uBlur > 0.0 ? 1.0 - smoothstep(0.0, uBlur, minD) : 0.0;
    float cover = hit ? 1.0 : soft * soft;
    if (cover > 0.0) {
      vec3 p = ro + rd * (hit ? t : tMin);
      vec3 n = normalAt(p);
      vec3 v = -rd;
      float ndv = max(dot(n, v), 0.0);
      float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
      vec3 refl = studio(reflect(rd, n));
      float ao = 0.0;
      for (int k = 1; k <= 3; k++) {
        float h = 0.06 * float(k);
        ao += (h - map(p + n * h)) / h;
      }
      ao = clamp(1.0 - ao * 0.22, 0.35, 1.0);
      vec3 base = vec3(0.002, 0.002, 0.003) + vec3(0.012) * max(dot(n, normalize(vec3(0.2, 0.8, 0.6))), 0.0);
      vec3 surf = base * ao + refl * mix(0.045, 1.0, fres) * ao;
      surf += EMBER * pow(1.0 - ndv, 4.0) * 0.12;
      surf += vec3(0.75, 0.78, 0.85) * pow(1.0 - ndv, 5.0) * 0.22;
      // Out of focus, crisp highlights melt into a soft sheen.
      surf = mix(surf, vec3(0.02, 0.02, 0.026) + refl * 0.05, clamp(uBlur * 2.5, 0.0, 1.0));
      col = mix(col, surf, cover * uReveal);
    }
  }

  col = aces(col * 1.1);
  col = pow(col, vec3(1.0 / 2.2));
  // A little grain keeps the dark gradients from banding.
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

type Vec3 = [number, number, number];

function rotation(yaw: number, pitch: number) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // R = Ry(yaw) * Rx(pitch), row-major
  return [
    [cy, sy * sp, sy * cp],
    [0, cp, -sp],
    [-sy, cy * sp, cy * cp],
  ];
}
const colMajor = (m: number[][]) => new Float32Array([m[0]![0]!, m[1]![0]!, m[2]![0]!, m[0]![1]!, m[1]![1]!, m[2]![1]!, m[0]![2]!, m[1]![2]!, m[2]![2]!]);
const transpose = (m: number[][]) => m[0]!.map((_, i) => m.map((row) => row[i]!));
const mul = (m: number[][], v: Vec3): Vec3 => [m[0]![0]! * v[0] + m[0]![1]! * v[1] + m[0]![2]! * v[2], m[1]![0]! * v[0] + m[1]![1]! * v[1] + m[1]![2]! * v[2], m[2]![0]! * v[0] + m[2]![1]! * v[1] + m[2]![2]! * v[2]];

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader failed");
  return s;
}

/** Graphics drawn by the processor instead of a graphics card: too slow for this scene. */
function softwareRenderer(gl: WebGLRenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

const ENTRANCE_SECONDS = 1.6;
/** The moment the still scene shows: the smoke has had time to form. */
const STILL_TIME = 6;

/**
 * animated: the full scene. Otherwise one still frame, drawn once (and again on resize), with
 * nothing running afterwards. onTooSlow fires when this device can't keep up, so the page can
 * switch to the still scene.
 */
export function OperantScene({
  className,
  animated,
  onInteract,
  onTooSlow,
}: {
  className?: string;
  animated: boolean;
  onInteract?: () => void;
  onTooSlow?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const interactRef = useRef(onInteract);
  interactRef.current = onInteract;
  const slowRef = useRef(onTooSlow);
  slowRef.current = onTooSlow;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: animated ? "high-performance" : "low-power" });
    if (!gl || softwareRenderer(gl)) {
      setFailed(true);
      return;
    }
    let program: WebGLProgram;
    try {
      program = gl.createProgram()!;
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link failed");
    } catch (err) {
      console.warn("Sign-in scene unavailable:", err);
      setFailed(true);
      return;
    }
    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const u = (name: string) => gl.getUniformLocation(program, name);
    const loc = {
      res: u("uRes"), time: u("uTime"), bodies: u("uBodies"), inv: u("uInvRot"), mouse: u("uMouse"),
      mouseOn: u("uMouseOn"), ripples: u("uRipples"), reveal: u("uReveal"), blur: u("uBlur"),
    };

    /* ---------- State: the pebbles start in place ---------- */
    // Each pebble: offset from its place (x, y, z) and a turn about its centre.
    const pos: Vec3[] = CENTRES.map(() => [0, 0, 0]);
    const vel: Vec3[] = CENTRES.map(() => [0, 0, 0]);
    const ang = CENTRES.map(() => 0);
    const spin = CENTRES.map(() => 0);
    const ripples = new Float32Array(MAX_RIPPLES * 4);
    let rippleNext = 0;
    let yaw = animated ? -0.55 : -0.3, pitch = 0.12, yawVel = 0, pitchVel = 0;
    let mouse: [number, number] = [0, 0];
    let mouseOn = 0, mouseTarget = 0;
    let dragging = false, dragMoved = false, lastX = 0, lastY = 0, lastDrag = -10;
    // The still frame is drawn once, so fewer pixels cost little in looks and save the most.
    let scale = animated ? Math.min(window.devicePixelRatio || 1, 1.5) : Math.min(window.devicePixelRatio || 1, 1);
    const start = performance.now();
    let last = start;
    let raf = 0, visible = true, slowFrames = 0, slowAtFloor = 0;

    const draw = (t: number) => {
      const rot = rotation(yaw, pitch);
      // The entrance: fade in while coming into focus.
      const e = animated ? Math.min(1, t / ENTRANCE_SECONDS) : 1;
      const ease = 1 - Math.pow(1 - e, 3);
      gl.uniform2f(loc.res, canvas.width, canvas.height);
      gl.uniform1f(loc.time, animated ? t : STILL_TIME);
      gl.uniform4fv(loc.bodies, new Float32Array(pos.flatMap((p, i) => [p[0], p[1], p[2], ang[i]!])));
      gl.uniformMatrix3fv(loc.inv, false, colMajor(transpose(rot)));
      gl.uniform2f(loc.mouse, mouse[0], mouse[1]);
      gl.uniform1f(loc.mouseOn, mouseOn);
      gl.uniform4fv(loc.ripples, ripples);
      gl.uniform1f(loc.reveal, animated ? Math.min(1, ease * 1.25) : 1);
      gl.uniform1f(loc.blur, animated ? 0.45 * (1 - ease) : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const size = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(r.width * scale));
      canvas.height = Math.max(1, Math.round(r.height * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (!animated) draw(STILL_TIME);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(canvas);

    if (!animated) {
      return () => {
        ro.disconnect();
        gl.deleteProgram(program);
        gl.deleteBuffer(buf);
      };
    }

    /** Pointer position in the shader's uv space. */
    const toUv = (e: PointerEvent): [number, number] => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left - r.width / 2) / r.height, -(e.clientY - r.top - r.height / 2) / r.height];
    };
    /** Where a uv point lands on the mark's plane, in the mark's own space. */
    const toMark = ([x, y]: [number, number]): Vec3 => {
      const ly = y - LIFT;
      const len = Math.hypot(x, ly, FOCAL);
      const rd: Vec3 = [x / len, ly / len, -FOCAL / len];
      const t = CAMERA_Z / -rd[2];
      return mul(transpose(rotation(yaw, pitch)), [rd[0] * t, rd[1] * t, CAMERA_Z + rd[2] * t]);
    };

    const onMove = (e: PointerEvent) => {
      mouse = toUv(e);
      mouseTarget = 1;
      if (dragging) {
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
        yawVel = dx * 0.012;
        pitchVel = dy * 0.008;
        yaw += yawVel;
        pitch = Math.max(-0.9, Math.min(0.9, pitch + pitchVel));
        lastX = e.clientX;
        lastY = e.clientY;
        lastDrag = performance.now();
      }
      wake();
    };
    const onDown = (e: PointerEvent) => {
      dragging = true;
      dragMoved = false;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
      interactRef.current?.();
    };
    const onUp = (e: PointerEvent) => {
      if (dragging && !dragMoved) {
        const at = toUv(e);
        const i = rippleNext++ % MAX_RIPPLES;
        ripples.set([at[0], at[1], (performance.now() - start) / 1000, 1], i * 4);
        // Knock the pebbles away from the click, with a spin.
        const p = toMark(at);
        pos.forEach((q, k) => {
          const c = CENTRES[k]!;
          const d: Vec3 = [c[0] + q[0] - p[0], c[1] + q[1] - p[1], q[2] - p[2] + 0.5];
          const len = Math.hypot(...d) + 0.35;
          const push = 4.5 / (len * len);
          vel[k] = [vel[k]![0] + (d[0] / len) * push, vel[k]![1] + (d[1] / len) * push, vel[k]![2] + (d[2] / len) * push];
          spin[k] = spin[k]! + (d[0] > 0 ? -1 : 1) * push * 0.9;
        });
      }
      dragging = false;
      wake();
    };
    const onLeave = () => {
      mouseTarget = 0;
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("pointerleave", onLeave);

    const io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting) && !document.hidden;
      wake();
    });
    io.observe(canvas);
    const onVisibility = () => {
      visible = !document.hidden;
      wake();
    };
    document.addEventListener("visibilitychange", onVisibility);

    /* ---------- Simulation ---------- */
    const HOME = 38;
    const step = (dt: number, t: number) => {
      const cursor = mouseOn > 0.01 ? toMark(mouse) : null;
      pos.forEach((p, i) => {
        const v = vel[i]!;
        const c = CENTRES[i]!;
        const f: Vec3 = [-p[0] * HOME - v[0] * 5.5, -p[1] * HOME - v[1] * 5.5, -p[2] * HOME - v[2] * 5.5];
        let torque = -ang[i]! * HOME * 0.8 - spin[i]! * 4.5;
        if (cursor) {
          // Gravity toward the cursor: strong up close, fading with distance.
          const d: Vec3 = [cursor[0] - (c[0] + p[0]), cursor[1] - (c[1] + p[1]), cursor[2] - p[2]];
          const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
          const pull = Math.min(16, (6 * mouseOn) / (dd + 0.5));
          const len = Math.sqrt(dd) + 1e-4;
          f[0] += (d[0] / len) * pull;
          f[1] += (d[1] / len) * pull;
          f[2] += (d[2] / len) * pull * 0.5;
          torque -= (d[0] / len) * pull * 0.12;
        }
        for (let k = 0; k < 3; k++) {
          v[k] = v[k]! + f[k]! * dt;
          p[k] = p[k]! + v[k]! * dt;
        }
        spin[i] = spin[i]! + torque * dt;
        ang[i] = ang[i]! + spin[i]! * dt;
      });
      mouseOn += (mouseTarget - mouseOn) * Math.min(1, dt * 6);

      // Turning: drag momentum, then an easy return to a slow sway that leans toward the cursor.
      if (!dragging) {
        yaw += yawVel;
        pitch = Math.max(-0.9, Math.min(0.9, pitch + pitchVel));
        yawVel *= Math.pow(0.04, dt);
        pitchVel *= Math.pow(0.04, dt);
        if (performance.now() - lastDrag > 1600) {
          const targetYaw = Math.sin(t * 0.32) * 0.42 + mouseOn * mouse[0] * 0.5;
          const targetPitch = 0.12 + Math.sin(t * 0.21) * 0.12 - mouseOn * mouse[1] * 0.3;
          // Unwind full turns so it comes home the short way.
          yaw = targetYaw + ((((yaw - targetYaw + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
          yaw += (targetYaw - yaw) * Math.min(1, dt * 1.6);
          pitch += (targetPitch - pitch) * Math.min(1, dt * 1.6);
        }
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const elapsed = Math.min(0.12, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;
      // Fixed small steps keep the springs stable and real-time even when frames are slow.
      const steps = Math.max(1, Math.ceil(elapsed / (1 / 90)));
      for (let i = 0; i < steps; i++) step(elapsed / steps, t);
      draw(t);
      // Too slow for this screen: render fewer pixels, and if even that can't keep up, hand over
      // to the still scene. Long gaps (a background tab) don't count.
      const slow = elapsed > 1 / 40 && elapsed < 0.1;
      if (slow && scale > 0.6) {
        if (++slowFrames > 20) {
          scale = Math.max(0.6, scale * 0.8);
          size();
          slowFrames = 0;
        }
      } else slowFrames = 0;
      if (slow && scale <= 0.6) {
        if (++slowAtFloor > 90) slowRef.current?.();
      } else if (!slow) slowAtFloor = Math.max(0, slowAtFloor - 1);
      if (visible) raf = requestAnimationFrame(frame);
    };
    function wake() {
      if (visible && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    }
    wake();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      // The context stays with the canvas: React may mount this effect again on the same element.
      gl.deleteProgram(program);
      gl.deleteBuffer(buf);
    };
  }, [animated]);

  if (failed) {
    return (
      <div className={className} style={{ background: "radial-gradient(42% 38% at 50% 45%, #000 0%, #000 55%, #1a1b20 72%, #07080b 100%)" }}>
        <div className="flex h-full items-center justify-center pb-[8%]">
          <Logo className="size-40 text-white/90" />
        </div>
      </div>
    );
  }
  return (
    <canvas
      // A new canvas when switching modes, so each mode gets its own graphics context settings.
      key={animated ? "animated" : "still"}
      ref={canvasRef}
      className={className}
      style={animated ? { touchAction: "none", cursor: "grab" } : undefined}
      aria-hidden
    />
  );
}
