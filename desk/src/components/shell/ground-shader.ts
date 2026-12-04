/**
 * WebGL renderer for the moving ground texture (dither-ground.tsx).
 *
 * One full-window quad drawn at cell resolution (one fragment per 3px cell).
 * The fragment shader is the animated twin of `ditherField` / `ditherLevel`:
 * slow diagonal bands that drift and bend, one soft core that wanders, a ring
 * that rides the theme reveal out from the toggle, quantised through an 8 × 8
 * Bayer matrix into the same two ink steps, so its contrast matches the
 * still texture. There is no pointer lens.
 */

const VERTEX = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uCells;
uniform vec2 uUnit;
uniform float uTime;
uniform float uScroll;
uniform vec3 uInk;
uniform vec2 uAlpha;
uniform vec4 uRing;
uniform float uRingW;
uniform vec4 uSpeed;

float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

void main() {
  vec2 cell = floor(vec2(gl_FragCoord.x, uCells.y - gl_FragCoord.y));
  float t = uTime;
  float u = cell.x * uUnit.x;
  float v = (cell.y + uScroll) * uUnit.y;
  float warp = sin(v * 2.1 + sin(u * 1.3 + t * uSpeed.y) * 1.4 + t * uSpeed.y * 0.7) * 0.9;
  float wave = 0.5 + 0.5 * sin(u * 1.6 + warp * 2.2 + sin(v * 3.1 + u * 0.7 - t * uSpeed.y * 1.6) * 0.8 - t * uSpeed.x);
  float ribbons = smoothstep(0.3, 0.92, wave);
  vec2 screen = cell * uUnit;
  vec2 centre = vec2(2.45 + 0.4 * sin(t * uSpeed.z), 0.45 + 0.3 * sin(t * uSpeed.z * 1.37 + 1.0));
  vec2 d = screen - centre;
  float core = exp(-dot(d, d) * 1.5) * (0.85 + 0.15 * sin(t * uSpeed.w));
  float field = ribbons * 0.72 + core * 0.5;
  float dr = length(cell - uRing.xy) - uRing.z;
  field += uRing.w * exp(-(dr * dr) / (uRingW * uRingW));
  field = clamp(field, 0.0, 1.0);
  float scaled = field * 2.0;
  float base = floor(scaled);
  float threshold = bayer8(cell) + 0.5 / 64.0;
  float level = min(2.0, base + (scaled - base > threshold ? 1.0 : 0.0));
  float alpha = level < 0.5 ? 0.0 : (level < 1.5 ? uAlpha.x : uAlpha.y);
  gl_FragColor = vec4(uInk * alpha, alpha);
}
`;

export type GroundFrame = { time: number; scroll: number; ring: [number, number, number, number] };

export type GroundRenderer = {
  resize: (cellsX: number, cellsY: number, unitX: number, unitY: number) => void;
  setInk: (ink: [number, number, number], alphas: [number, number]) => void;
  setShape: (speed: [number, number, number, number], ringWidth: number) => void;
  draw: (frame: GroundFrame) => void;
  destroy: () => void;
};

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); return null; }
  return shader;
}

/** Builds the renderer, or returns null when WebGL or the shader is unavailable. */
export function createGroundRenderer(canvas: HTMLCanvasElement): GroundRenderer | null {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: "low-power" });
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = { cells: at("uCells"), unit: at("uUnit"), time: at("uTime"), scroll: at("uScroll"), ink: at("uInk"), alpha: at("uAlpha"), ring: at("uRing"), ringW: at("uRingW"), speed: at("uSpeed") };
  gl.clearColor(0, 0, 0, 0);

  return {
    resize(cellsX, cellsY, unitX, unitY) {
      canvas.width = cellsX;
      canvas.height = cellsY;
      gl.viewport(0, 0, cellsX, cellsY);
      gl.uniform2f(u.cells, cellsX, cellsY);
      gl.uniform2f(u.unit, unitX, unitY);
    },
    setInk(ink, alphas) {
      gl.uniform3f(u.ink, ink[0], ink[1], ink[2]);
      gl.uniform2f(u.alpha, alphas[0], alphas[1]);
    },
    setShape(speed, ringWidth) {
      gl.uniform4f(u.speed, speed[0], speed[1], speed[2], speed[3]);
      gl.uniform1f(u.ringW, ringWidth);
    },
    draw(frame) {
      gl.uniform1f(u.time, frame.time);
      gl.uniform1f(u.scroll, frame.scroll);
      gl.uniform4f(u.ring, frame.ring[0], frame.ring[1], frame.ring[2], frame.ring[3]);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    destroy() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      // Free the context now rather than at garbage collection, so switching grounds never piles up
      // contexts. Skipped while the canvas is still attached: React's development re-run reuses it.
      const lose = gl.getExtension("WEBGL_lose_context");
      window.setTimeout(() => { if (!canvas.isConnected) lose?.loseContext(); }, 0);
    },
  };
}
