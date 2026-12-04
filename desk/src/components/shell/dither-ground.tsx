/**
 * DitherGround: a faint ink texture behind the workspace, tying the
 * backplate to the Late Edition. Ink only, in two steps (--dither-1/-2 in
 * tokens.css), never red; at most 9% ink, so it never competes with text.
 *
 * - Moving: a slow WebGL drift (ground-shader.ts) with no pointer lens and
 *   no intro; a ring rides each circle reveal out from where it started
 *   (the Night/Day toggle, or the launch page's Continue).
 * - Still: the same field drawn once in 2D, on mount, resize and theme
 *   change. Used when Background is Still, under reduced motion, and when
 *   WebGL is unavailable or lost.
 * - Off: nothing is drawn.
 * On the launch page the texture is stronger (html[data-launch] in
 * tokens.css); `launch` re-reads the ink when that flag changes.
 * Decorative: aria-hidden, no pointer events, not printed.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { Ground, Theme } from "../../lib/display.ts";
import { recentRevealOrigin } from "../../lib/motion.ts";
import { createGroundRenderer, type GroundRenderer } from "./ground-shader.ts";

const CELL = 3;
const UNIT_X = (3.2 * CELL) / 1440;
const UNIT_Y = (2 * CELL) / 900;
/** Band drift, bend, core wander and breathe speeds; calm on purpose. */
const SPEED: [number, number, number, number] = [0.32, 0.18, 0.09, 0.6];
const PARALLAX = 0.3;
const RING = { width: 90, ms: 520, fadeMs: 320 };

const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

/** The still field's brightness at (u, v) in [0, 1]; u runs 0–3.2 across, v 0–2 down. */
export function ditherField(u: number, v: number): number {
  const warp = Math.sin(v * 2.1 + Math.sin(u * 1.3) * 1.4) * 0.9;
  const ribbons = (0.5 + 0.5 * Math.sin(u * 1.6 + warp * 2.2 + Math.sin(v * 3.1 + u * 0.7) * 0.8)) ** 2.2;
  const dx = u - 2.45;
  const dy = v - 0.45;
  return Math.min(1, ribbons * 0.62 + Math.exp(-(dx * dx + dy * dy) * 1.5) * 0.58);
}

/** 0, 1 or 2: the ink step of one cell after ordered dithering. */
export function ditherLevel(field: number, x: number, y: number): 0 | 1 | 2 {
  const scaled = field * 2;
  const base = Math.floor(scaled);
  const threshold = ((BAYER[(y % 8) * 8 + (x % 8)] as number) + 0.5) / 64;
  return Math.min(2, base + (scaled - base > threshold ? 1 : 0)) as 0 | 1 | 2;
}

function readInk() {
  const style = getComputedStyle(document.documentElement);
  const [r = 0, g = 0, b = 0] = style.getPropertyValue("--c-ink").trim().split(/\s+/).map(Number);
  const alpha = [Number(style.getPropertyValue("--dither-1")) || 0, Number(style.getPropertyValue("--dither-2")) || 0];
  return { rgb: [r, g, b] as [number, number, number], alpha: alpha as [number, number] };
}

function cells() {
  return { width: Math.max(1, Math.ceil(window.innerWidth / CELL)), height: Math.max(1, Math.ceil(window.innerHeight / CELL)) };
}

function drawStill(canvas: HTMLCanvasElement) {
  const { width, height } = cells();
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return;
  const { rgb: [r, g, b], alpha: [a1, a2] } = readInk();
  const steps = [0, Math.round(a1 * 255), Math.round(a2 * 255)];
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const level = ditherLevel(ditherField(x * UNIT_X, y * UNIT_Y), x, y);
      if (!level) continue;
      const index = (y * width + x) * 4;
      image.data[index] = r;
      image.data[index + 1] = g;
      image.data[index + 2] = b;
      image.data[index + 3] = steps[level] as number;
    }
  }
  context.putImageData(image, 0, 0);
}

function StillGround({ theme, launch }: { theme: Theme; launch: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { if (ref.current) drawStill(ref.current); }, [theme, launch]);
  useEffect(() => {
    let timer = 0;
    const onResize = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { if (ref.current) drawStill(ref.current); }, 160); };
    window.addEventListener("resize", onResize);
    return () => { window.clearTimeout(timer); window.removeEventListener("resize", onResize); };
  }, []);
  return <canvas ref={ref} className="cd-dither" aria-hidden="true" data-ground="still" />;
}

type Ring = { x: number; y: number; max: number; at: number };

function MovingGround({ theme, launch, onFail }: { theme: Theme; launch: boolean; onFail: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<GroundRenderer | null>(null);
  const live = useRef({ start: 0, ring: null as Ring | null });

  const render = useCallback((now: number) => {
    const gl = renderer.current;
    if (!gl) return;
    const s = live.current;
    let ring: [number, number, number, number] = [0, 0, -1e4, 0];
    if (s.ring) {
      const p = (now - s.ring.at) / RING.ms;
      const fade = RING.fadeMs / RING.ms;
      if (p >= 1 + fade) s.ring = null;
      else ring = [s.ring.x, s.ring.y, s.ring.max * (1 - (1 - Math.min(1, Math.max(0, p))) ** 5) - (0.6 * RING.width) / CELL, p < 1 ? 1 : 1 - (p - 1) / fade];
    }
    gl.draw({ time: (now - s.start) / 1000, scroll: (window.scrollY * PARALLAX) / CELL, ring });
  }, []);

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = createGroundRenderer(canvas);
    if (!gl) { onFail(); return; }
    renderer.current = gl;
    const s = live.current;
    s.start = performance.now();
    gl.setShape(SPEED, RING.width / CELL);
    const size = () => { const { width, height } = cells(); gl.resize(width, height, UNIT_X, UNIT_Y); };
    size();
    let frame = 0;
    const tick = (now: number) => { render(now); frame = window.requestAnimationFrame(tick); };
    frame = window.requestAnimationFrame(tick);
    const onLost = () => onFail();
    window.addEventListener("resize", size);
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", size);
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.destroy();
      renderer.current = null;
    };
  }, [onFail, render]);

  // A theme or launch change sets the new ink inside the reveal's update, then a ring rides out from the reveal's origin.
  useLayoutEffect(() => {
    const gl = renderer.current;
    if (!gl) return;
    const { rgb, alpha } = readInk();
    gl.setInk([rgb[0] / 255, rgb[1] / 255, rgb[2] / 255], alpha);
    const now = performance.now();
    const origin = recentRevealOrigin();
    if (origin && now - live.current.start > 800) {
      const { x, y } = origin;
      const max = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      live.current.ring = { x: x / CELL, y: y / CELL, max: max / CELL, at: now };
    }
    render(now);
  }, [theme, launch, render]);

  return <canvas ref={ref} className="cd-dither" aria-hidden="true" data-ground="moving" />;
}

export function DitherGround({ ground, reduced, theme, launch = false }: { ground: Ground; reduced: boolean; theme: Theme; launch?: boolean }) {
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  if (ground === "off") return null;
  return ground === "still" || reduced || failed
    ? <StillGround key="still" theme={theme} launch={launch} />
    : <MovingGround key="moving" theme={theme} launch={launch} onFail={fail} />;
}
