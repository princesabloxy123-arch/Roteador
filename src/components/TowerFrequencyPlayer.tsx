import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';

const LOOP_SECONDS = 8;

export function TowerFrequencyPlayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [elapsedSec, setElapsedSec] = useState(0);
  const progressRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();

    const drawFrame = (timeSec: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(480, Math.round(rect.width || 640));
      const height = Math.max(280, Math.round(rect.height || 360));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Fundo azul profundo com grade técnica discreta
      ctx.fillStyle = '#091c3a';
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
      ctx.lineWidth = 1;
      const step = 32;
      for (let x = step; x < width; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = step; y < height; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      const t = (timeSec % LOOP_SECONDS) / LOOP_SECONDS; // 0..1

      // Coordenadas proporcionais
      const towerX = width * 0.19;
      const towerBaseY = height * 0.84;
      const towerTopY = height * 0.22;
      const setupX = width * 0.51;
      const setupY = height * 0.52;
      const phoneX = width * 0.8;
      const phoneY = height * 0.52;

      // Halo suave atrás do emissor da torre
      const glow = ctx.createRadialGradient(towerX, towerTopY - 12, 8, towerX, towerTopY - 12, 100);
      glow.addColorStop(0, 'rgba(56, 189, 248, 0.24)');
      glow.addColorStop(1, 'rgba(9, 28, 58, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(towerX, towerTopY - 12, 100, 0, Math.PI * 2);
      ctx.fill();

      // 1. TORRE DE INTERNET GRANDE (esquerda)
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(towerX - 38, towerBaseY);
      ctx.lineTo(towerX - 9, towerTopY + 26);
      ctx.lineTo(towerX + 9, towerTopY + 26);
      ctx.lineTo(towerX + 38, towerBaseY);
      ctx.stroke();

      // Travessas da torre
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#93c5fd';
      const levels = 5;
      for (let i = 1; i <= levels; i++) {
        const frac = i / (levels + 1);
        const y = towerTopY + 26 + (towerBaseY - (towerTopY + 26)) * frac;
        const halfW = 9 + 29 * frac;
        ctx.beginPath();
        ctx.moveTo(towerX - halfW, y);
        ctx.lineTo(towerX + halfW, y);
        ctx.stroke();
      }

      // Mastro e ponta transmissora
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(towerX, towerTopY + 26);
      ctx.lineTo(towerX, towerTopY - 10);
      ctx.stroke();

      // Emissor no topo
      const pulse = 0.7 + 0.3 * Math.sin(timeSec * 4.5);
      ctx.fillStyle = `rgba(56, 189, 248, ${pulse})`;
      ctx.beginPath();
      ctx.arc(towerX, towerTopY - 12, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(towerX, towerTopY - 12, 4, 0, Math.PI * 2);
      ctx.fill();

      // 2. ONDAS DE FREQUÊNCIA EXPANDINDO DA TORRE
      for (let w = 0; w < 4; w++) {
        const phase = (timeSec * 0.55 + w * 0.25) % 1;
        const radius = 18 + phase * 115;
        const alpha = (1 - phase) * 0.85;
        ctx.strokeStyle = `rgba(56, 189, 248, ${alpha})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(towerX, towerTopY - 12, radius, -Math.PI * 0.42, Math.PI * 0.42);
        ctx.stroke();
      }

      // 3. FEIXE DE FREQUÊNCIA ONDULADO: TORRE -> SETUP -> DEVICE
      const drawWaveLink = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        color: string,
        amp: number
      ) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        const segs = 40;
        for (let i = 0; i <= segs; i++) {
          const p = i / segs;
          const x = x1 + (x2 - x1) * p;
          const baseY = y1 + (y2 - y1) * p;
          const envelope = Math.sin(p * Math.PI);
          const wave = Math.sin(p * 14 - timeSec * 7) * amp * envelope;
          if (i === 0) ctx.moveTo(x, baseY + wave);
          else ctx.lineTo(x, baseY + wave);
        }
        ctx.stroke();
      };

      drawWaveLink(towerX + 12, towerTopY - 8, setupX - 30, setupY - 4, 'rgba(56, 189, 248, 0.85)', 7);
      drawWaveLink(setupX + 30, setupY, phoneX - 46, phoneY - 14, 'rgba(52, 211, 153, 0.9)', 5);
      drawWaveLink(setupX + 30, setupY + 8, phoneX - 46, phoneY + 34, 'rgba(125, 211, 252, 0.65)', 4);

      // Pacotes viajando pela frequência
      for (let pIdx = 0; pIdx < 4; pIdx++) {
        const pt = (t * 2 + pIdx * 0.25) % 1;
        if (pt < 0.5) {
          const sub = pt * 2;
          const px = towerX + 12 + (setupX - 30 - (towerX + 12)) * sub;
          const py = towerTopY - 8 + (setupY - 4 - (towerTopY - 8)) * sub;
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(px, py, 4.8, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const sub = (pt - 0.5) * 2;
          const px = setupX + 30 + (phoneX - 46 - (setupX + 30)) * sub;
          const py = setupY + (phoneY - 14 - setupY) * sub;
          ctx.fillStyle = '#34d399';
          ctx.beginPath();
          ctx.arc(px, py, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. NÓ CENTRAL HEXAGONAL (SETUP)
      const hexR = 32;
      ctx.fillStyle = '#0f2852';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        const hx = setupX + hexR * Math.cos(angle);
        const hy = setupY + hexR * Math.sin(angle);
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SETUP', setupX, setupY + 4);

      // 5. APARELHO RECEPTOR (DEVICE)
      const pW = 78;
      const pH = 138;
      const pLeft = phoneX - pW / 2;
      const pTop = phoneY - pH / 2 - 10;

      ctx.fillStyle = '#0f2852';
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(pLeft, pTop, pW, pH, 12);
      ctx.fill();
      ctx.stroke();

      // Tela azul profunda do celular
      ctx.fillStyle = '#07152b';
      ctx.beginPath();
      ctx.roundRect(pLeft + 6, pTop + 12, pW - 12, pH - 24, 6);
      ctx.fill();

      // Ícone de sinal Wi-Fi / Frequência recebida dentro da tela
      const bars = Math.floor((timeSec * 2) % 4) + 1;
      for (let b = 1; b <= 3; b++) {
        ctx.strokeStyle = b <= bars ? '#34d399' : '#1e3a5f';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(phoneX, pTop + 62, b * 8, -Math.PI * 0.78, -Math.PI * 0.22);
        ctx.stroke();
      }
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(phoneX, pTop + 66, 2.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('INTERNET', phoneX, pTop + 88);
      ctx.fillStyle = '#34d399';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillText('LIBERADA', phoneX, pTop + 102);

      // Rótulos em branco abaixo dos elementos
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Torre IPv4', towerX, towerBaseY + 20);
      ctx.fillText('Setup Gateway', setupX, setupY + 54);
      ctx.fillText('Device Conectado', phoneX, pTop + pH + 20);

      // Legenda superior em branco/azul claro
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText('FREQUÊNCIA ATIVA → LIBERAÇÃO DE BANDA', 18, 26);

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      if (isPlaying) {
        progressRef.current = (progressRef.current + dt) % LOOP_SECONDS;
        setElapsedSec(progressRef.current);
      }
      drawFrame(progressRef.current);
      rafId = requestAnimationFrame(tick);
    };

    drawFrame(progressRef.current);
    rafId = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const handleReset = () => {
    progressRef.current = 0;
    setElapsedSec(0);
    setIsPlaying(true);
  };

  const progressPct = Math.round((elapsedSec / LOOP_SECONDS) * 100);
  const formattedSec = `00:0${Math.min(8, Math.floor(elapsedSec))}`;

  return (
    <div className="rounded-xl border border-sky-800/70 overflow-hidden bg-[#091c3a] flex flex-col h-full">
      <div className="relative flex-1 min-h-[280px] bg-[#091c3a]">
        <canvas
          ref={canvasRef}
          aria-label="Animação da torre de internet enviando frequências via setup para liberar internet no dispositivo"
          className="w-full h-full block min-h-[280px]"
        />
      </div>

      <div className="bg-[#061124] border-t border-sky-800/60 px-4 py-2.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 rounded-md hover:bg-sky-500 transition-colors whitespace-nowrap"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pausar' : 'Play'}
          </button>

          <button
            type="button"
            onClick={handleReset}
            title="Reiniciar vídeo"
            className="p-1.5 text-sky-200 hover:text-white rounded-md hover:bg-sky-900/60 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <svg
          aria-hidden="true"
          className="flex-1 h-1.5 w-full rounded-full overflow-hidden"
          preserveAspectRatio="none"
        >
          <rect width="100%" height="6" fill="#132c52" rx="3" />
          <rect width={`${progressPct}%`} height="6" fill="#38bdf8" rx="3" />
        </svg>

        <span className="text-xs font-mono tabular-nums text-white whitespace-nowrap shrink-0">
          {formattedSec} / 00:0{LOOP_SECONDS}
        </span>
      </div>
    </div>
  );
}
