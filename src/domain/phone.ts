/** Normalize Indian phone inputs to E.164 (+91XXXXXXXXXX). Returns null if not salvageable. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "");
  if (!digits) return null;

  let d = digits.startsWith("+") ? digits.slice(1) : digits;
  d = d.replace(/\D/g, "");

  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);

  // Indian mobiles: 10 digits starting 6-9
  if (d.length === 10 && /^[6-9]/.test(d)) return `+91${d}`;

  // Non-Indian but plausible international number — keep as provided with +
  if (digits.startsWith("+") && d.length >= 8 && d.length <= 15) return `+${d}`;

  return null;
}
