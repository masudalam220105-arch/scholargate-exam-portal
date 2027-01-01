import React, { useEffect, useRef } from 'react';

interface RedSmokeCanvasProps {
  /** 'burst' fills the screen aggressively as the box opens; 'ambient' drifts softly behind the red page. */
  mode: 'burst' | 'ambient';
}

interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  life: number;
  maxLife: number;
  spriteIdx: number;
}

interface EmberSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
}

const BURST_COLORS = [
  '220, 38, 38',   // crimson 600
  '127, 29, 29',   // deep maroon smoke shadow
  '239, 68, 68',   // vivid scarlet highlight
  '69, 10, 10',    // dark ember base shadow
  '185, 28, 28',   // rich red 700
  '252, 165, 165', // soft mist highlight
];

const AMBIENT_COLORS = [
  '185, 28, 28',
  '153, 27, 27',
  '127, 29, 29',
  '220, 38, 38',
];

function createSmokeSprites(palette: string[]): HTMLCanvasElement[] {
  const size = 160;
  const half = size / 2;
  return palette.map((rgb) => {
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const octx = off.getContext('2d');
    if (octx) {
      const grad = octx.createRadialGradient(half, half, 4, half, half, half);
      grad.addColorStop(0, `rgba(${rgb}, 0.92)`);
      grad.addColorStop(0.45, `rgba(${rgb}, 0.5)`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      octx.fillStyle = grad;
      octx.fillRect(0, 0, size, size);
    }
    return off;
  });
}

export const RedSmokeCanvas: React.FC<RedSmokeCanvasProps> = ({ mode }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = mode === 'burst' ? BURST_COLORS : AMBIENT_COLORS;
    const sprites = createSmokeSprites(palette);

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const puffs: SmokePuff[] = [];
    const embers: EmberSpark[] = [];
    const startTime = performance.now();

    const originX = width * 0.5;
    const originY = mode === 'burst' ? height * 0.44 : height * 0.95;

    const spawnPuff = (forceCenter = false) => {
      const spriteIdx = Math.floor(Math.random() * sprites.length);
      if (mode === 'burst') {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.95;
        const speed = forceCenter ? 1.5 + Math.random() * 3.0 : 2.5 + Math.random() * 5.8;
        const baseR = 55 + Math.random() * 85;
        puffs.push({
          x: originX + (Math.random() - 0.5) * 140,
          y: originY + (Math.random() - 0.5) * 80,
          vx: Math.cos(angle) * speed * (1.2 + Math.random() * 0.45),
          vy: Math.sin(angle) * speed * 0.95 - (0.9 + Math.random() * 1.6),
          radius: baseR,
          maxRadius: baseR + 145 + Math.random() * 185,
          alpha: 0.28 + Math.random() * 0.22,
          life: 0,
          maxLife: 70 + Math.random() * 55,
          spriteIdx,
        });
      } else {
        const baseR = 110 + Math.random() * 130;
        puffs.push({
          x: Math.random() * width,
          y: height + 90 + Math.random() * 50,
          vx: (Math.random() - 0.5) * 0.55,
          vy: -(0.35 + Math.random() * 0.5),
          radius: baseR,
          maxRadius: baseR + 140,
          alpha: 0.14 + Math.random() * 0.1,
          life: 0,
          maxLife: 240 + Math.random() * 110,
          spriteIdx,
        });
      }
    };

    const spawnEmber = () => {
      if (mode === 'burst') {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
        const speed = 2.6 + Math.random() * 5.6;
        embers.push({
          x: originX + (Math.random() - 0.5) * 110,
          y: originY + (Math.random() - 0.5) * 40,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.5,
          size: 1.8 + Math.random() * 3.0,
          alpha: 0.9,
          life: 0,
          maxLife: 55 + Math.random() * 45,
        });
      } else {
        embers.push({
          x: Math.random() * width,
          y: height + 10,
          vx: (Math.random() - 0.5) * 0.55,
          vy: -(0.55 + Math.random() * 1.0),
          size: 1.3 + Math.random() * 2.1,
          alpha: 0.5 + Math.random() * 0.35,
          life: 0,
          maxLife: 200 + Math.random() * 90,
        });
      }
    };

    const initialCount = mode === 'burst' ? 24 : 10;
    for (let i = 0; i < initialCount; i += 1) {
      spawnPuff(true);
      if (mode === 'ambient') {
        const p = puffs[puffs.length - 1];
        p.y = Math.random() * height;
        p.life = Math.random() * p.maxLife * 0.6;
      }
    }

    let rafId = 0;
    let tick = 0;

    const render = (now: number) => {
      tick += 1;
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, width, height);

      if (mode === 'burst') {
        if (elapsed < 2200 && puffs.length < 72) {
          const batch = elapsed < 1200 ? 3 : 2;
          for (let i = 0; i < batch; i += 1) spawnPuff(false);
          if (tick % 2 === 0 && embers.length < 48) {
            for (let i = 0; i < 3; i += 1) spawnEmber();
          }
        }
      } else {
        if (puffs.length < 12 && tick % 28 === 0) spawnPuff(false);
        if (embers.length < 14 && tick % 22 === 0) spawnEmber();
      }

      for (let i = puffs.length - 1; i >= 0; i -= 1) {
        const p = puffs[i];
        p.life += 1;
        const progress = p.life / p.maxLife;
        if (progress >= 1) {
          puffs.splice(i, 1);
          continue;
        }

        p.x += p.vx;
        p.y += p.vy;
        if (mode === 'burst') {
          p.vx *= 0.985;
          p.vy *= 0.988;
        }
        p.radius += (p.maxRadius - p.radius) * 0.036;

        const fadeIn = Math.min(1, progress * 5);
        const fadeOut = 1 - Math.pow(progress, mode === 'burst' ? 1.6 : 1.3);
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha * fadeIn * fadeOut));
        const d = p.radius * 2;
        ctx.drawImage(sprites[p.spriteIdx], p.x - p.radius, p.y - p.radius, d, d);
      }

      ctx.globalAlpha = 1;
      for (let i = embers.length - 1; i >= 0; i -= 1) {
        const e = embers[i];
        e.life += 1;
        const progress = e.life / e.maxLife;
        if (progress >= 1) {
          embers.splice(i, 1);
          continue;
        }

        e.x += e.vx;
        e.y += e.vy;
        if (mode === 'burst') {
          e.vx *= 0.97;
          e.vy *= 0.97;
        }

        ctx.globalAlpha = e.alpha * (1 - progress);
        ctx.fillStyle = '#FED7AA';
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      if (mode === 'burst') {
        const veilProgress = Math.max(0, Math.min(1, (elapsed - 1250) / 1400));
        if (veilProgress > 0) {
          ctx.fillStyle = `rgba(127, 29, 29, ${veilProgress * 0.85})`;
          ctx.fillRect(0, 0, width, height);
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    };
  }, [mode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 h-full w-full ${
        mode === 'burst' ? 'z-50' : 'z-0 opacity-70'
      }`}
    />
  );
};
