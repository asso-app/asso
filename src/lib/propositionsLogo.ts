// Palettes proposées d'après les couleurs d'un logo : plusieurs façons de les répartir entre
// principale (boutons, titres : le texte blanc doit y rester lisible), secondaire et accent.
import { assurerTexteBlanc, couleursDominantes, hexVersRgb, rgbVersHex, type Rgb } from './couleurs';

export interface PropositionLogo { id: string; nom: string; principale: string; secondaire: string; accent: string }

interface Hsl { h: number; s: number; l: number }

function versHsl({ r, g, b }: Rgb): Hsl {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min, l = (max + min) / 2;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function depuisHsl({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

const eclaircir = (c: Rgb, k: number): Rgb => ({ r: c.r + (255 - c.r) * k, g: c.g + (255 - c.g) * k, b: c.b + (255 - c.b) * k });
const melanger = (a: Rgb, b: Rgb, k: number): Rgb => ({ r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k });
/** Couleur de la roue opposée, assez vive pour servir d'accent. */
const complement = (c: Rgb): Rgb => { const h = versHsl(c); return depuisHsl({ h: (h.h + 180) % 360, s: Math.max(0.6, h.s), l: 0.58 }); };
/** Couleur voisine sur la roue des teintes (+ 35°). */
const voisine = (c: Rgb): Rgb => { const h = versHsl(c); return depuisHsl({ h: (h.h + 35) % 360, s: Math.max(0.55, h.s), l: Math.min(0.62, Math.max(0.5, h.l)) }); };

const hex = (c: Rgb) => rgbVersHex(c);
const lisible = (c: Rgb) => hexVersRgb(assurerTexteBlanc(hex(c)));

/**
 * @param pixels données RGBA du logo (ImageData.data)
 * @returns jusqu'à 4 propositions toutes différentes (vide si le logo n'a aucune couleur nette : blanc, noir ou gris)
 */
export function proposerPalettes(pixels: ArrayLike<number>): PropositionLogo[] {
  const d = couleursDominantes(pixels, 4);
  if (d.length === 0) return [];
  const [c0, c1 = complement(d[0]), c2 = voisine(d[0])] = d;
  const brutes: PropositionLogo[] = [
    // 1. Fidèle : ce qu'on voit dans le logo, dans l'ordre de fréquence
    { id: 'logo-fidele', nom: 'Les couleurs de votre logo', principale: hex(lisible(c0)), secondaire: hex(lisible(c1)), accent: hex(c2) },
    // 2. Rôles inversés : la 2e couleur devient la principale, la 1re passe en accent
    { id: 'logo-inverse', nom: 'Rôles inversés', principale: hex(lisible(c1)), secondaire: hex(lisible(melanger(c1, c0, 0.4))), accent: hex(c0) },
    // 3. Doux : tout dans la même famille, secondaire éclaircie, accent voisine claire
    { id: 'logo-doux', nom: 'Camaïeu doux', principale: hex(lisible(c0)), secondaire: hex(lisible(eclaircir(c0, 0.25))), accent: hex(eclaircir(voisine(c0), 0.12)) },
    // 4. Contraste : accent à l'opposé sur la roue des teintes
    { id: 'logo-contraste', nom: 'Contraste vif', principale: hex(lisible(c0)), secondaire: hex(lisible(melanger(c0, complement(c0), 0.3))), accent: hex(complement(c0)) },
  ];
  const vus = new Set<string>();
  return brutes.filter((p) => { const k = `${p.principale}|${p.accent}`; if (vus.has(k)) return false; vus.add(k); return true; });
}
