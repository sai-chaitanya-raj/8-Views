export function isValidPhoneNumber(value) {
  const trimmed = String(value || '').trim();
  if (trimmed === '') return true;
  if (trimmed.length > 20) return false;
  if (!/^\+?[\d\s\-()]+$/.test(trimmed)) return false;
  if (trimmed.indexOf('+') > 0) return false;

  const digitsOnly = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) {
    return digitsOnly.length >= 10 && digitsOnly.length <= 15;
  }
  return digitsOnly.length === 10;
}

export function isStrongPassword(value) {
  const pwd = String(value || '');
  return (
    pwd.length >= 8 &&
    pwd.length <= 100 &&
    /[A-Za-z]/.test(pwd) &&
    /\d/.test(pwd)
  );
}
