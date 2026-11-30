export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function cleanName(input) {
  const name = String(input || '').replace(/\s+/g, ' ').trim();
  if (!/^[\p{L}][\p{L}\p{M}\s'.-]{1,59}$/u.test(name)) {
    throw httpError(400, 'Enter your name using letters, spaces, hyphens, or apostrophes.');
  }
  return name;
}

export function normalizePhone(input) {
  let phone = String(input || '').trim().replace(/[\s()-]/g, '');
  if (phone.startsWith('00')) phone = `+${phone.slice(2)}`;
  if (/^0\d{9}$/.test(phone)) phone = `+233${phone.slice(1)}`;
  if (/^233\d{9}$/.test(phone)) phone = `+${phone}`;
  if (!/^\+233\d{9}$/.test(phone)) {
    throw httpError(400, 'Enter a valid mobile number, for example 024 123 4567.');
  }
  return phone;
}

export function formatPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('233') && digits.length === 12) {
    const local = `0${digits.slice(3)}`;
    return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  }
  if (/^0\d{9}$/.test(digits)) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return String(phone || '').trim();
}

export function maskPhone(phone) {
  const formatted = formatPhone(phone);
  const digits = formatted.match(/\d/g) || [];
  const keep = 4;
  let seen = 0;
  return formatted.replace(/\d/g, (digit) => {
    seen += 1;
    return seen <= digits.length - keep ? '•' : digit;
  });
}
