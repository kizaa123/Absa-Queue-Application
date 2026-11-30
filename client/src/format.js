export function formatPhone(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('233') && digits.length === 12) {
    const local = `0${digits.slice(3)}`;
    return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  }
  if (/^0\d{9}$/.test(digits)) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return String(phone).trim();
}

export function tellerPhone(ticket) {
  if (!ticket) return '—';
  const value = ticket.displayPhone || formatPhone(ticket.phone);
  return value || '—';
}

export function formatClock(date, timezone = 'Africa/Johannesburg') {
  return new Intl.DateTimeFormat('en-ZA', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: timezone,
  }).format(date);
}

export function formatDay(date, timezone = 'Africa/Johannesburg') {
  return new Intl.DateTimeFormat('en-ZA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: timezone,
  }).format(date);
}

export function formatTime(ms, timezone = 'Africa/Johannesburg') {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('en-ZA', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: timezone,
  }).format(new Date(ms));
}

export function formatDuration(ms) {
  if (ms == null || ms < 0) return '—';
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes < 60) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function etaLabel(peopleAhead, avgServiceMs) {
  if (peopleAhead == null) return null;
  if (peopleAhead <= 0) return 'You are next';
  const minutes = Math.max(1, Math.round((peopleAhead * avgServiceMs) / 60000));
  return `About ${minutes} min`;
}

export function smsOutcome(sms) {
  if (!sms) return '';
  if (sms.status !== 'sent') return sms.error || 'The SMS could not be sent.';
  if (sms.deliveredTo === 'handset') return `SMS sent to ${sms.toDisplay || 'the customer'}.`;
  return 'SMS saved in the branch outbox. Set SMS_PROVIDER=textbee (free) or Twilio/Africa’s Talking in .env to deliver to a handset.';
}

export function kindLabel(kind) {
  if (kind === 'join') return 'Joined the queue';
  if (kind === 'called') return 'Called to counter';
  if (kind === 'recall') return 'Called again';
  if (kind === 'test') return 'Test message';
  return 'SMS';
}
