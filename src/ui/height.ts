/** Reads a height however people write one: 134, 134 cm, 1.34 m, 4'5", 4 ft 5 or 4 5. In centimetres, or null when it makes no sense. */
export function readHeight(text: string): number | null {
  const s = text.trim().toLowerCase().replace(',', '.');
  if (!s) return null;
  const feet = /^(\d)\s*(?:'|’|′|ft|feet|foot|\s)\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:"|”|″|''|in|ins|inch|inches)?)?$/.exec(s), plain = /^(\d+(?:\.\d+)?)\s*(cm|m)?$/.exec(s);
  const cm = feet ? (Number(feet[1]) * 12 + Number(feet[2] ?? 0)) * 2.54 : plain ? Number(plain[1]) * (plain[2] === 'm' || (!plain[2] && Number(plain[1]) < 3) ? 100 : 1) : NaN;
  return cm >= 50 && cm <= 250 ? Math.round(cm) : null;
}
export function tellHeight(cm: number) { const inches = Math.round(cm / 2.54); return `${Math.round(cm)} cm (${Math.floor(inches / 12)} ft ${inches % 12})`; }
