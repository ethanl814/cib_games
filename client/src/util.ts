export function money(n: number | null | undefined, signed = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  const s = '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
  if (n < 0) return '−' + s;
  return signed && n > 0 ? '+' + s : s;
}

export function pnlClass(n: number | null | undefined): string {
  if (!n) return '';
  return n > 0 ? 'pos' : 'neg';
}

export function pts(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function downloadText(filename: string, text: string, type = 'application/json') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const WIDTH_PALETTE = ['#3a63b8', '#2f7fb5', '#3a8f86', '#3f9a62', '#7f9c45', '#b8923a', '#cf7536', '#cf4a42'];

/** Color for a quote width on a 1..max scale: competitive (cool blue) to collusive (hot red). */
export function widthColor(w: number, max: number): string {
  const t = max > 1 ? Math.min(1, Math.max(0, (w - 1) / (max - 1))) : 0;
  return WIDTH_PALETTE[Math.round(t * (WIDTH_PALETTE.length - 1))];
}
