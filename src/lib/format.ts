/**
 * Format a number as a locale-consistent credit string.
 * Always uses en-US so server and client produce identical output (no hydration mismatch).
 */
export function formatCredits(n: number): string {
  return n.toLocaleString('en-US');
}

/**
 * Format a date consistently on both server and client.
 */
export function formatDate(date: Date | string): string {
  return new Date(date).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(date: Date | string): string {
  return new Date(date).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Mask an email address so it is not readable by admins/owners in the UI,
 * while still being vaguely identifiable (e.g. j******e@g****l.com).
 * The full value remains available server-side for lookup/search.
 */
export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0 || at === email.length - 1) return '••••@••••.••';
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const maskLocal =
    local.length <= 2 ? '••' : local[0] + '•'.repeat(Math.max(1, local.length - 2)) + local[local.length - 1];
  const dot = domain.lastIndexOf('.');
  let maskedDomain: string;
  if (dot <= 0 || dot === domain.length - 1) {
    maskedDomain =
      domain.length <= 2 ? '••' : domain[0] + '•'.repeat(domain.length - 2) + domain[domain.length - 1];
  } else {
    const name = domain.slice(0, dot);
    const tld = domain.slice(dot + 1);
    maskedDomain =
      (name.length <= 2 ? '••' : name[0] + '•'.repeat(Math.max(1, name.length - 2)) + name[name.length - 1]) +
      '.' +
      tld;
  }
  return `${maskLocal}@${maskedDomain}`;
}
