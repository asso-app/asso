import { contraste, hexVersRgb } from './couleurs';

/** Palettes toutes prêtes, proposées dans « Logo et couleurs » (la première est l'identité de la plateforme). */
export interface Palette { id: string; nom: string; principale: string; secondaire: string; accent: string }

export const PALETTES: Palette[] = [
  { id: 'azur', nom: 'Azur & Corail', principale: '#2563c9', secondaire: '#3f73cf', accent: '#ff7a59' },
  { id: 'violet', nom: 'Violet & Pêche', principale: '#6a4bd6', secondaire: '#7a5fe0', accent: '#ff9a62' },
  { id: 'lagon', nom: 'Lagon & Rose', principale: '#08808c', secondaire: '#0a8591', accent: '#ff6b8b' },
  { id: 'framboise', nom: 'Framboise & Ciel', principale: '#c2255c', secondaire: '#d6336c', accent: '#3ba4f5' },
];

/** Le texte blanc doit rester lisible sur la couleur principale. */
export const principaleLisible = (p: Palette) => contraste(hexVersRgb(p.principale), { r: 255, g: 255, b: 255 }) >= 4.5;
