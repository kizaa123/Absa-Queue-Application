export function mobileDigits(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('233')) {
    digits = `0${digits.slice(3, 12)}`;
  }
  if (digits && digits[0] !== '0') {
    digits = `0${digits}`;
  }
  return digits.slice(0, 10);
}

export function formatSaMobileInput(value) {
  const digits = mobileDigits(value);
  if (!digits) return '';
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function isCompleteSaMobile(value) {
  return /^0\d{9}$/.test(mobileDigits(value));
}