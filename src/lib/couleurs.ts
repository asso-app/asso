// Extraction de 3 couleurs (principale, secondaire, accent) à partir des pixels d'un logo,
// et utilitaires de contraste (texte blanc lisible sur la couleur principale).

export interface Rgb { r: number; g: number; b: number }

export const hexVersRgb = (hex: string): Rgb => ({
  r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16),
});
export const rgbVersHex = ({ r, g, b }: Rgb) =>
  '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** Luminance relative WCAG (0 = noir, 1 = blanc). */
export function luminance({ r, g, b }: Rgb): number {
  const c = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Rapport de contraste entre deux couleurs (1 à 21). */
export function contraste(a: Rgb, b: Rgb): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Assombrit une couleur jusqu'à ce que du texte blanc soit lisible dessus (contraste ≥ 4,5). */
export function assurerTexteBlanc(hex: string): string {
  let c = hexVersRgb(hex);
  const blanc = { r: 255, g: 255, b: 255 };
  for (let i = 0; i < 20 && contraste(c, blanc) < 4.5; i++) c = { r: c.r * 0.9, g: c.g * 0.9, b: c.b * 0.9 };
  return rgbVersHex(c);
}

function saturation({ r, g, b }: Rgb): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}
const distance = (a: Rgb, b: Rgb) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

/**
 * Couleurs de marque d'un logo, de la plus fréquente à la moins fréquente (au plus `max`, nettement distinctes entre elles).
 * Blanc, noir, gris et transparent sont ignorés. @param pixels données RGBA (ImageData.data)
 */
export function couleursDominantes(pixels: ArrayLike<number>, max = 4): Rgb[] {
  const seaux = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue; // transparent
    const c = { r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] };
    const lum = luminance(c);
    if (lum > 0.85 || lum < 0.01 || saturation(c) < 0.2) continue; // blanc, noir, gris : pas des couleurs de marque
    const cle = ((c.r >> 4) << 8) | ((c.g >> 4) << 4) | (c.b >> 4);
    const s = seaux.get(cle) ?? { n: 0, r: 0, g: 0, b: 0 };
    s.n++; s.r += c.r; s.g += c.g; s.b += c.b;
    seaux.set(cle, s);
  }
  const tries = [...seaux.values()].sort((a, b) => b.n - a.n).map((s) => ({ r: s.r / s.n, g: s.g / s.n, b: s.b / s.n }));
  const choisies: Rgb[] = [];
  for (const c of tries) {
    if (choisies.every((x) => distance(x, c) > 70)) choisies.push(c);
    if (choisies.length === max) break;
  }
  return choisies;
}

/**
 * @param pixels données RGBA (ImageData.data)
 * @returns [principale, secondaire, accent] en #rrggbb, ou null si le logo n'a pas de couleur exploitable
 */
export function extraireCouleurs(pixels: ArrayLike<number>): [string, string, string] | null {
  const choisies = couleursDominantes(pixels, 3);
  if (choisies.length === 0) return null;
  // Pas assez de couleurs distinctes : on déduit des variantes de la première
  const base = choisies[0];
  while (choisies.length < 3) {
    const k = choisies.length === 1 ? 1.35 : 0.7;
    choisies.push({ r: base.r * k + (k > 1 ? 40 : 0), g: base.g * k + (k > 1 ? 40 : 0), b: base.b * k + (k > 1 ? 40 : 0) });
  }
  return [assurerTexteBlanc(rgbVersHex(choisies[0])), rgbVersHex(choisies[1]), rgbVersHex(choisies[2])];
}
