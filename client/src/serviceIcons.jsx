function FaIcon({ name }) {
  return <i className={`fa-solid fa-${name}`} aria-hidden />;
}

const icons = {
  cash: <FaIcon name="wallet" />,
  accounts: <FaIcon name="circle-user" />,
  cards: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M3 10h18" />
      <path d="M7 15h4" strokeLinecap="round" />
    </svg>
  ),
  loans: <FaIcon name="coins" />,
  forex: <FaIcon name="money-bill-transfer" />,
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