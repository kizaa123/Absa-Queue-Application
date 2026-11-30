import { useEffect, useState } from 'react';
import { formatDuration } from './format';
import { formatSaMobileInput } from './phoneInput';

export function PhoneInput({ value, onChange, className = '', ...props }) {
  return (
    <input
      {...props}
      className={`phone-input ${className}`.trim()}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      placeholder="024 123 4567"
      maxLength={12}
      value={value}
      onChange={(event) => onChange(formatSaMobileInput(event.target.value))}
    />
  );
}

export function BackArrow({ onClick, label = 'Go back' }) {
  return (
    <button type="button" className="back-arrow" onClick={onClick} aria-label={label}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export function Brand({ light = false }) {
  return (
    <div className={`brand ${light ? 'light' : ''}`}>
      <span className="brand-mark">Absa</span>
      <span className="brand-bank">Bank</span>
    </div>
  );
}

export function LivePill({ connected }) {
  return (
    <span className={`live ${connected ? 'on' : ''}`}>
      <i />
      {connected ? 'Live' : 'Reconnecting'}
    </span>
  );
}

export function Elapsed({ from }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!from) return <span>—</span>;
  return <span>{formatDuration(now - from)}</span>;
}

export function Notice({ tone = 'info', children }) {
  if (!children) return null;
  return <div className={`notice ${tone}`}>{children}</div>;
}

export function Waiting({ problem }) {
  return (
    <div className="page narrow">
      <Brand />
      <p className="lead">{problem || 'Connecting to the branch queue…'}</p>
    </div>
  );
}
