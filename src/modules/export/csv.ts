/** CSV pour Excel : séparateur « ; », BOM UTF-8, guillemets doublés, fins de ligne Windows. */
export const BOM = '\uFEFF';

/**
 * Une cellule qui commence par = + - @ serait lue comme une formule par Excel (injection de formule) :
 * on la fait précéder d'une apostrophe. Les nombres ne sont pas concernés (ils ne sont pas du texte).
 */
export function cellule(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function versCsv(colonnes: string[], lignes: unknown[][]): string {
  return BOM + [colonnes, ...lignes].map((l) => l.map(cellule).join(';')).join('\r\n') + '\r\n';
}

export const dateCsv = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
