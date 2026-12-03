'use client';

import React, { useEffect, useId, useState } from 'react';

interface InteractiveAcesLogoProps {
  size?: number;
  animate?: boolean;
  onPulse?: () => void;
  title?: string;
}

export function InteractiveAcesLogo({
  size = 86,
  animate = true,
  onPulse,
  title = 'ACES Intelligence — hover or click to interact',
}: InteractiveAcesLogoProps) {
  const filterId = useId().replace(/:/g, '');
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, scale: 1 });
  const [pulseKey, setPulseKey] = useState(0);
  const [pulsed, setPulsed] = useState(false);

  const height = Math.round((size * 500) / 640);

  function handleMouseMove(e: React.MouseEvent<HTMLButtonElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: -y * 22,
      ry: x * 24,
      scale: 1.06,
    });
  }

  function handleMouseLeave() {
    setTilt({ rx: 0, ry: 0, scale: 1 });
  }

  function handleClick() {
    setPulseKey((k) => k + 1);
    setPulsed(true);
    onPulse?.();
    window.setTimeout(() => setPulsed(false), 580);
  }

  return (
    <button
      type="button"
      className={`aces-logo-interactive ${pulsed ? 'pulsed' : ''}`}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={handleClick}
      aria-label={title}
      title={title}
    >
      <span className="aces-logo-halo" aria-hidden="true" />
      {pulseKey > 0 && <span key={pulseKey} className="aces-logo-ripple" aria-hidden="true" />}
      <span
        className="aces-logo-svg-wrap"
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) scale(${tilt.scale})`,
        }}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="320 305 640 500"
          width={size}
          height={height}
          role="img"
          aria-label="ACES Intelligence"
        >
          <defs>
            <filter id={`sh-${filterId}`} x="-15%" y="-15%" width="130%" height="130%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="6"
                floodColor="#0a3594"
                floodOpacity="0.28"
              />
            </filter>
            <linearGradient id={`grad-${filterId}`} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0a3594" />
              <stop offset="65%" stopColor="#1548ed" />
              <stop offset="100%" stopColor="#2f63ff" />
            </linearGradient>
          </defs>
          <g filter={`url(#sh-${filterId})`} fill={`url(#grad-${filterId})`}>
            <path
              d="M342 783L797 327V706H863V452H940V783H720V517L528 706H672V783Z"
              stroke="#0A3594"
              strokeWidth="2"
              strokeLinejoin="miter"
            />
            <rect
              className={animate ? 'aces-logo-dot' : undefined}
              x="863"
              y="327"
              width="77"
              height="78"
            />
          </g>
          <g
            className={animate ? 'aces-logo-wordmark' : undefined}
            fill="none"
            stroke="#0A3594"
            strokeWidth="2.9"
            strokeLinejoin="miter"
            strokeLinecap="butt"
          >
            <g transform="translate(372.9 726.7) rotate(-45) scale(1.0260 1.1286)">
              <path transform="translate(0 -28)" d="M0 28V7L7 0H19L26 7V28M0 15H26" />
              <path transform="translate(34 -28)" d="M26 0H7L0 7V21L7 28H26" />
              <path transform="translate(68 -28)" d="M26 0H0V28H26M0 14H22" />
              <path transform="translate(102 -28)" d="M26 0H6L0 6V9L6 14H20L26 19V22L20 28H0" />
              <path transform="translate(152 -28)" d="M0 0V28" />
              <path transform="translate(160 -28)" d="M0 28V0L26 28V0" />
              <path transform="translate(194 -28)" d="M0 0H26M13 0V28" />
              <path transform="translate(228 -28)" d="M26 0H0V28H26M0 14H22" />
              <path transform="translate(262 -28)" d="M0 0V28H26" />
              <path transform="translate(296 -28)" d="M0 0V28H26" />
              <path transform="translate(330 -28)" d="M0 0V28" />
              <path transform="translate(338 -28)" d="M26 0H7L0 7V21L7 28H26V14H14" />
              <path transform="translate(372 -28)" d="M26 0H0V28H26M0 14H22" />
              <path transform="translate(406 -28)" d="M0 28V0L26 28V0" />
              <path transform="translate(440 -28)" d="M26 0H7L0 7V21L7 28H26" />
              <path transform="translate(474 -28)" d="M26 0H0V28H26M0 14H22" />
            </g>
          </g>
        </svg>
      </span>
    </button>
  );
}

interface AcesLoaderProps {
  variant?: 'fullscreen' | 'card' | 'compact' | 'topbar';
  title?: string;
  subtitle?: string;
  steps?: string[];
  /** Pass a fixed 0-100 value for deterministic progress; omit for smooth auto-progress up to 96%. */
  progress?: number;
  /** Approximate duration in ms for smooth easing toward 96% when progress is uncontrolled. */
  estimatedMs?: number;
}

export default function AcesLoader({
  variant = 'card',
  title = 'Loading ACES Leads…',
  subtitle,
  steps,
  progress,
  estimatedMs = 6000,
}: AcesLoaderProps) {
  const [simProgress, setSimProgress] = useState(8);

  useEffect(() => {
    if (progress !== undefined) return;
    const start = Date.now();
    const id = window.setInterval(() => {
      const elapsed = Date.now() - start;
      // Smooth asymptotic curve approaching 96% so it feels alive without stalling early
      const ratio = 1 - Math.exp(-elapsed / Math.max(1200, estimatedMs * 0.52));
      const next = Math.min(96, Math.max(8, Math.round(8 + ratio * 88)));
      setSimProgress(next);
    }, 120);
    return () => window.clearInterval(id);
  }, [progress, estimatedMs]);

  const pct = Math.max(0, Math.min(100, Math.round(progress ?? simProgress)));
  const activeStep =
    steps && steps.length > 0
      ? steps[Math.min(steps.length - 1, Math.floor((pct / 100) * steps.length))]
      : subtitle || '';

  if (variant === 'topbar') {
    return (
      <div className="aces-top-sync-bar" role="status" aria-live="polite">
        <InteractiveAcesLogo size={30} animate />
        <div className="aces-progress-wrap" style={{ gap: 4 }}>
          <div className="aces-progress-head" style={{ fontSize: 12 }}>
            <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{activeStep || title}</span>
            <span className="aces-progress-pct">{pct}%</span>
          </div>
          <div className="aces-progress-track" style={{ height: 6 }}>
            <div className="aces-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div className="aces-loader-compact" role="status" aria-live="polite">
        <InteractiveAcesLogo size={54} animate />
        <div className="aces-progress-wrap" style={{ flex: 1 }}>
          <div className="aces-progress-head">
            <strong style={{ color: 'var(--ink)', fontSize: 13 }}>{title}</strong>
            <span className="aces-progress-pct">{pct}%</span>
          </div>
          <div className="aces-progress-track">
            <div className="aces-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          {activeStep && (
            <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'left' }}>
              {activeStep}
            </div>
          )}
        </div>
      </div>
    );
  }

  const inner = (
    <>
      <InteractiveAcesLogo size={variant === 'fullscreen' ? 116 : 86} animate />
      <div>
        <div
          style={{
            fontWeight: 700,
            fontSize: variant === 'fullscreen' ? 20 : 16,
            color: 'var(--ink)',
            letterSpacing: '-0.02em',
          }}
        >
          {title}
        </div>
        {activeStep && (
          <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>{activeStep}</div>
        )}
      </div>
      <div className="aces-progress-wrap">
        <div className="aces-progress-head">
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted-2)' }}>
            ACES INTELLIGENCE
          </span>
          <span className="aces-progress-pct">{pct}%</span>
        </div>
        <div className="aces-progress-track">
          <div className="aces-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div style={{ fontSize: 11, color: 'var(--muted-2)' }}>
        Tip: hover or click the ACES logo while loading
      </div>
    </>
  );

  if (variant === 'fullscreen') {
    return (
      <main className="aces-loader-fullscreen" role="status" aria-live="polite">
        <div className="aces-loader-panel">{inner}</div>
      </main>
    );
  }

  return (
    <div className="aces-loader-card" role="status" aria-live="polite">
      {inner}
    </div>
  );
}
