const icons = {
  cash: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M7 10h.01M17 14h.01" strokeLinecap="round" />
    </svg>
  ),
  accounts: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path d="M4 19h16M6 17V9m4 8V5m4 12v-6m4 6V8" strokeLinecap="round" />
    </svg>
  ),
  cards: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M3 10h18" />
      <path d="M7 15h4" strokeLinecap="round" />
    </svg>
  ),
  loans: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path d="M4 19V5l8-2v16M12 17h8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 14l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  forex: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <circle cx="12" cy="12" r="8" />
      <path d="M8 12h8M12 8c1.5 1 2 3 0 4-2 1-1.5 3 0 4" strokeLinecap="round" />
    </svg>
  ),
  help: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.5 2.5 0 1 1 4.2 1.8c-.9.8-1.2 1.5-1.2 2.7" strokeLinecap="round" />
      <circle cx="12" cy="17" r=".75" fill="currentColor" stroke="none" />
    </svg>
  ),
};

export function ServiceIcon({ serviceId, className = 'service-icon' }) {
  return <span className={className}>{icons[serviceId] || icons.help}</span>;
}