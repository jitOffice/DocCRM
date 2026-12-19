const LOCAL_PART_ATOM = /^[\p{L}\p{N}!#$%&'*+/=?^\x60{|}~-]+$/u;
const DOMAIN_LABEL = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?$/u;

/**
 * Validate a practical mailbox address before submitting a registration request.
 * The API applies its own class-validator IsEmail check as the final authority.
 */
export function isValidEmailAddress(value: unknown): boolean {
  if (typeof value !== 'string') return false;

  const email = value.trim();
  if (!email || email.length > 254) return false;

  const atIndex = email.indexOf('@');
  if (atIndex <= 0 || atIndex !== email.lastIndexOf('@')) return false;

  const localPart = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (!domain || localPart.length > 64 || domain.length > 253) return false;

  const localAtoms = localPart.split('.');
  if (localAtoms.some((atom) => !atom || !LOCAL_PART_ATOM.test(atom))) return false;

  const labels = domain.split('.');
  if (
    labels.length < 2 ||
    labels.some((label) => !label || label.length > 63 || !DOMAIN_LABEL.test(label))
  ) {
    return false;
  }

  const topLevelDomain = labels[labels.length - 1];
  return /^[\p{L}]{2,63}$/u.test(topLevelDomain) || /^xn--[a-z0-9-]{2,59}$/i.test(topLevelDomain);
}
