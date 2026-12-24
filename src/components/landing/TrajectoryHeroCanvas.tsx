import React, { useEffect, useRef } from "react";

interface TrajectoryParticle {
  lane: number;
  progress: number;
  speed: number;
  radius: number;
}

const LANES = 84;

/* Entrance timeline, seconds from the first painted frame. */
const T_BACKDROP = 1.2;
const T_LANES = 0.25;
const LANE_DRAW = 1.2;
const T_CORE = 0.6;
const T_IGNITE = 1.5;
const T_ORBITS = 1.7;
const T_PARTICLES = 1.6;
const T_PULSES = 2.4;
const PULSE_EVERY = 0.95;
const PULSE_TRAVEL = 1.5;
const RIPPLE = 0.85;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (v: number) => 1 - Math.pow(1 - clamp01(v), 3);
const easeInOut = (v: number) => {
  const x = clamp01(v);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const hash = (k: number) => {
  const s = Math.sin(k * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Procedural Canvas field: parallel computational trajectories converging
 * into one optical focal point. Plays an entrance sequence (lanes draw in,
 * the focal point ignites, orbits trace themselves), then streams data pulses
 * along the lanes and leans gently toward the pointer.
 * Renders the settled final frame when the user prefers reduced motion.
 */
export function TrajectoryHeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      return;
    }
    if (!ctx) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let animFrame = 0;
    let width = 1280;
    let height = 760;
    let visible = true;
    let startMs: number | null = null;
    let lastT = reducedMotion ? 60 : 0;

    const pointer = { tx: 0, ty: 0, x: 0, y: 0 };

    const particles: TrajectoryParticle[] = Array.from({ length: 70 }, (_, idx) => ({
      lane: ((idx * 53) % LANES) / (LANES - 1) * 2 - 1,
      progress: ((idx * 37) % 100) / 100,
      speed: 0.0009 + ((idx * 13) % 11) * 0.00012,
      radius: idx % 9 === 0 ? 1.6 : 0.9,
    }));

    function syncDimensions() {
      if (!canvas || !ctx) return;
      const rect = canvas.getBoundingClientRect();
      width = Math.max(320, rect.width || window.innerWidth);
      height = Math.max(480, rect.height || 720);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function focal() {
      const baseY = height * (width < 760 ? 0.26 : 0.31);
      return {
        focalX: width < 760 ? width * 0.22 : width * 0.31,
        focalY: baseY + pointer.y * height * 0.012,
      };
    }

    function laneControls(norm: number, focalY: number, wobble: number) {
      const tilt = pointer.y * height * 0.05;
      return {
        startY: focalY + norm * height * 0.62 + tilt,
        c1x: width * 0.8,
        c1y: focalY + norm * height * (0.2 + wobble) + tilt * 0.5,
        c2x: width * 0.55,
        c2y: focalY + norm * height * 0.025,
      };
    }

    function bezier(c: ReturnType<typeof laneControls>, u: number, focalX: number, focalY: number) {
      const inv = 1 - u;
      return {
        x: inv * inv * inv * width + 3 * inv * inv * u * c.c1x + 3 * inv * u * u * c.c2x + u * u * u * focalX,
        y: inv * inv * inv * c.startY + 3 * inv * inv * u * c.c1y + 3 * inv * u * u * c.c2y + u * u * u * focalY,
      };
    }

    const staticLayer = document.createElement("canvas");

    function renderStaticLayer() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      staticLayer.width = Math.floor(width * dpr);
      staticLayer.height = Math.floor(height * dpr);
      const sctx = staticLayer.getContext("2d");
      if (!sctx) return;
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintStatic(sctx);
    }

    function paintStatic(sctx: CanvasRenderingContext2D) {
      const focalX = width < 760 ? width * 0.22 : width * 0.31;
      const focalY = height * (width < 760 ? 0.26 : 0.31);
      const base = sctx.createLinearGradient(0, 0, width, 0);
      base.addColorStop(0, "#050F1C");
      base.addColorStop(0.55, "#071A2E");
      base.addColorStop(1, "#0B2442");
      sctx.fillStyle = base;
      sctx.fillRect(0, 0, width, height);

      /* Glacier light volume opening toward the right edge */
      const bloom = sctx.createRadialGradient(width * 1.02, focalY, 0, width * 0.95, focalY, width * 0.62);
      bloom.addColorStop(0, "rgba(196, 228, 249, 0.62)");
      bloom.addColorStop(0.22, "rgba(145, 213, 255, 0.32)");
      bloom.addColorStop(0.5, "rgba(36, 73, 245, 0.14)");
      bloom.addColorStop(1, "rgba(6, 21, 37, 0)");
      sctx.fillStyle = bloom;
      sctx.fillRect(0, 0, width, height);

      /* Soft beam envelope converging into the focal point */
      sctx.save();
      const beam = sctx.createLinearGradient(focalX, focalY, width, focalY);
      beam.addColorStop(0, "rgba(244, 248, 255, 0.85)");
      beam.addColorStop(0.15, "rgba(145, 213, 255, 0.28)");
      beam.addColorStop(0.7, "rgba(145, 213, 255, 0.16)");
      beam.addColorStop(1, "rgba(244, 248, 255, 0.42)");
      sctx.beginPath();
      sctx.moveTo(focalX, focalY - 1);
      sctx.bezierCurveTo(width * 0.6, focalY - height * 0.02, width * 0.85, focalY - height * 0.14, width, focalY - height * 0.42);
      sctx.lineTo(width, focalY + height * 0.42);
      sctx.bezierCurveTo(width * 0.85, focalY + height * 0.14, width * 0.6, focalY + height * 0.02, focalX, focalY + 1);
      sctx.closePath();
      sctx.fillStyle = beam;
      sctx.filter = "blur(18px)";
      sctx.globalAlpha = 0.55;
      sctx.fill();
      sctx.restore();

      /* Horizon with fine measurement ticks */
      sctx.strokeStyle = "rgba(145, 213, 255, 0.08)";
      sctx.lineWidth = 1;
      sctx.beginPath();
      sctx.moveTo(0, focalY + 0.5);
      sctx.lineTo(width, focalY + 0.5);
      sctx.stroke();
      sctx.strokeStyle = "rgba(145, 213, 255, 0.16)";
      for (let x = 0; x < focalX - 40; x += 12) {
        const major = Math.round(x / 12) % 8 === 0;
        sctx.beginPath();
        sctx.moveTo(x + 0.5, focalY - (major ? 6 : 2.5));
        sctx.lineTo(x + 0.5, focalY + (major ? 6 : 2.5));
        sctx.stroke();
      }
    }

    function drawFrame(t: number) {
      if (!ctx) return;
      const { focalX, focalY } = focal();
      const settled = t >= T_PULSES;

      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = easeOut(t / T_BACKDROP);
      ctx.drawImage(staticLayer, 0, 0, width, height);
      ctx.globalAlpha = 1;

      /* Slow breathing of the light volume */
      if (!reducedMotion) {
        const breathe = 0.05 + 0.05 * Math.sin(t * 0.55);
        const halo = ctx.createRadialGradient(width, focalY, 0, width, focalY, width * 0.5);
        halo.addColorStop(0, `rgba(196, 228, 249, ${breathe * easeOut(t / 2)})`);
        halo.addColorStop(1, "rgba(196, 228, 249, 0)");
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, width, height);
      }

      /* Converging trajectory filaments, drawn in from the right edge */
      for (let i = 0; i < LANES; i++) {
        const norm = (i / (LANES - 1)) * 2 - 1;
        const closeness = 1 - Math.abs(norm);
        const wobble = reducedMotion ? 0 : Math.sin(t * 0.35 + i * 0.21) * 0.012;
        const c = laneControls(norm, focalY, wobble);
        const reveal = settled ? 1 : easeInOut((t - T_LANES - (1 - closeness) * 0.55) / LANE_DRAW);
        if (reveal <= 0) continue;

        ctx.beginPath();
        ctx.moveTo(width, c.startY);
        if (reveal >= 1) {
          ctx.bezierCurveTo(c.c1x, c.c1y, c.c2x, c.c2y, focalX, focalY);
        } else {
          const steps = 36;
          for (let s = 1; s <= steps; s++) {
            const p = bezier(c, (s / steps) * reveal, focalX, focalY);
            ctx.lineTo(p.x, p.y);
          }
        }
        ctx.strokeStyle = `rgba(196, 228, 249, ${0.025 + closeness * closeness * 0.14})`;
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }

      /* Core filament sweeping toward the focal point */
      const coreReveal = easeInOut((t - T_CORE) / 1.0);
      if (coreReveal > 0) {
        const coreStart = width - (width - focalX) * coreReveal;
        const core = ctx.createLinearGradient(focalX, focalY, width, focalY);
        core.addColorStop(0, "rgba(244, 248, 255, 1)");
        core.addColorStop(0.4, "rgba(145, 213, 255, 0.6)");
        core.addColorStop(1, "rgba(244, 248, 255, 0.7)");
        ctx.beginPath();
        ctx.moveTo(coreStart, focalY);
        ctx.lineTo(width, focalY);
        ctx.strokeStyle = core;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      /* Orbital ellipses tracing themselves, then carrying data points */
      const orbits = [
        { rx: 0.12, ry: 0.2, off: 0.1, a: 0.2, speed: 0.11, phase: 0.3 },
        { rx: 0.21, ry: 0.3, off: 0.19, a: 0.13, speed: -0.07, phase: 2.1 },
        { rx: 0.32, ry: 0.38, off: 0.3, a: 0.09, speed: 0.05, phase: 4.4 },
        { rx: 0.44, ry: 0.46, off: 0.42, a: 0.06, speed: -0.035, phase: 1.2 },
      ];
      for (let idx = 0; idx < orbits.length; idx++) {
        const o = orbits[idx];
        const trace = easeInOut((t - T_ORBITS - idx * 0.16) / 1.4);
        if (trace <= 0) continue;
        const cx = focalX + width * o.off + pointer.x * width * 0.006 * (idx + 1);
        const rx = width * o.rx;
        const ry = height * o.ry;
        const dir = o.speed < 0 ? -1 : 1;
        ctx.beginPath();
        ctx.ellipse(cx, focalY, rx, ry, 0, o.phase, o.phase + dir * Math.PI * 2 * trace, dir < 0);
        ctx.strokeStyle = `rgba(196, 228, 249, ${o.a})`;
        ctx.lineWidth = 0.8;
        ctx.stroke();

        const ang = o.phase + dir * Math.PI * 2 * trace + (trace >= 1 ? (t - T_ORBITS - idx * 0.16 - 1.4) * o.speed : 0);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * rx, focalY + Math.sin(ang) * ry, 2.1, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(244, 248, 255, ${0.9 * trace})`;
        ctx.fill();
      }

      /* Particles streaming into the focal point */
      const particleAlpha = easeOut((t - T_PARTICLES) / 1.0);
      if (particleAlpha > 0) {
        for (const pt of particles) {
          const u = reducedMotion ? pt.progress : (pt.progress + t * 1000 * pt.speed * 0.05) % 1;
          const p = bezier(laneControls(pt.lane, focalY, 0), u, focalX, focalY);
          ctx.beginPath();
          ctx.arc(p.x, p.y, pt.radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(244, 248, 255, ${(0.15 + u * 0.75) * particleAlpha})`;
          ctx.fill();
        }
      }

      /* Data pulses: bright comets along random lanes, rippling on arrival */
      let flash = 0;
      if (!reducedMotion && t >= T_PULSES) {
        const kNow = Math.floor((t - T_PULSES) / PULSE_EVERY);
        for (let k = Math.max(0, kNow - 3); k <= kNow; k++) {
          const p = (t - T_PULSES - k * PULSE_EVERY) / PULSE_TRAVEL;
          if (p < 0) continue;
          const signed = hash(k) * 2 - 1;
          const norm = Math.sign(signed) * Math.pow(Math.abs(signed), 1.5) * 0.92;

          if (p < 1) {
            const c = laneControls(norm, focalY, Math.sin(t * 0.35) * 0.012);
            const head = Math.pow(p, 1.6);
            const tail = Math.max(0, head - 0.14);
            const segs = 14;
            let prev = bezier(c, tail, focalX, focalY);
            for (let s = 1; s <= segs; s++) {
              const next = bezier(c, tail + ((head - tail) * s) / segs, focalX, focalY);
              ctx.beginPath();
              ctx.moveTo(prev.x, prev.y);
              ctx.lineTo(next.x, next.y);
              ctx.strokeStyle = `rgba(244, 248, 255, ${(s / segs) * 0.85})`;
              ctx.lineWidth = 0.6 + (s / segs) * 0.9;
              ctx.stroke();
              prev = next;
            }
            const headGlow = ctx.createRadialGradient(prev.x, prev.y, 0, prev.x, prev.y, 10);
            headGlow.addColorStop(0, "rgba(244, 248, 255, 0.9)");
            headGlow.addColorStop(1, "rgba(145, 213, 255, 0)");
            ctx.fillStyle = headGlow;
            ctx.beginPath();
            ctx.arc(prev.x, prev.y, 10, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const q = (p - 1) * (PULSE_TRAVEL / RIPPLE);
            if (q < 1) {
              flash = Math.max(flash, Math.pow(1 - q, 3));
              ctx.beginPath();
              ctx.arc(focalX, focalY, 6 + easeOut(q) * 74, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(196, 228, 249, ${0.45 * (1 - q) * (1 - q)})`;
              ctx.lineWidth = 1;
              ctx.stroke();
            }
          }
        }
      }

      /* Ignition: focal node blooms with a single shock ring */
      const ignite = easeOut((t - T_IGNITE) / 0.5);
      if (ignite > 0) {
        const igniteFlash = t < T_IGNITE + 1.2 ? Math.pow(1 - clamp01((t - T_IGNITE) / 1.2), 2) : 0;
        const glowR = 34 * ignite * (1 + igniteFlash * 0.9 + flash * 0.35);
        const glow = ctx.createRadialGradient(focalX, focalY, 0, focalX, focalY, glowR);
        glow.addColorStop(0, "rgba(244, 248, 255, 0.95)");
        glow.addColorStop(0.3, `rgba(145, 213, 255, ${0.35 + igniteFlash * 0.3 + flash * 0.2})`);
        glow.addColorStop(1, "rgba(36, 73, 245, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(focalX, focalY, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(focalX, focalY, 4 * ignite, 0, Math.PI * 2);
        ctx.fillStyle = "#F4F8FF";
        ctx.fill();

        const shock = clamp01((t - T_IGNITE) / 1.4);
        if (shock > 0 && shock < 1) {
          ctx.beginPath();
          ctx.arc(focalX, focalY, 8 + easeOut(shock) * Math.min(width, height) * 0.3, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(196, 228, 249, ${0.55 * (1 - shock) * (1 - shock)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        const anchorX = focalX - Math.min(64, width * 0.045);
        ctx.beginPath();
        ctx.arc(anchorX, focalY, 9, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(145, 213, 255, ${0.4 * ignite})`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(anchorX, focalY, 2.2 * ignite, 0, Math.PI * 2);
        ctx.fillStyle = "#F4F8FF";
        ctx.fill();
      }
    }

    syncDimensions();
    renderStaticLayer();
    drawFrame(lastT);

    const onResize = () => {
      syncDimensions();
      renderStaticLayer();
      drawFrame(lastT);
    };
    window.addEventListener("resize", onResize);

    const onPointerMove = (event: PointerEvent) => {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (event.clientY > rect.bottom) return;
      pointer.tx = clamp01((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.ty = clamp01((event.clientY - rect.top) / rect.height) * 2 - 1;
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver((entries) => {
        visible = entries.some((e) => e.isIntersecting);
      });
      observer.observe(canvas);
    }

    if (!reducedMotion) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      const loop = (now: number) => {
        if (startMs === null) startMs = now;
        lastT = (now - startMs) / 1000;
        pointer.x += (pointer.tx - pointer.x) * 0.04;
        pointer.y += (pointer.ty - pointer.y) * 0.04;
        if (visible) drawFrame(lastT);
        animFrame = window.requestAnimationFrame(loop);
      };
      animFrame = window.requestAnimationFrame(loop);
    }

    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      observer?.disconnect();
      if (animFrame) window.cancelAnimationFrame(animFrame);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}
