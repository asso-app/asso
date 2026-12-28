// Applique les couleurs d'une association via des variables CSS.
import { contraste, hexVersRgb } from './couleurs';

const HEX = /^#[0-9a-fA-F]{6}$/;
const BLANC = { r: 255, g: 255, b: 255 };

/** Texte lisible sur une couleur d'accent : blanc si le contraste suffit, sinon bleu nuit. */
export const texteSurAccent = (hex: string) => (contraste(hexVersRgb(hex), BLANC) >= 4.5 ? '#ffffff' : '#14213a');

export interface Marque {
  nom: string;
  sous_titre: string | null;
  logo_url: string | null;
  couleur_principale: string;
  couleur_secondaire: string;
  couleur_accent: string;
}

export function appliquerMarque(m: Pick<Marque, 'couleur_principale' | 'couleur_secondaire' | 'couleur_accent'>) {
  const r = document.documentElement.style;
  if (HEX.test(m.couleur_principale)) r.setProperty('--c-principale', m.couleur_principale);
  if (HEX.test(m.couleur_secondaire)) r.setProperty('--c-secondaire', m.couleur_secondaire);
  if (HEX.test(m.couleur_accent)) { r.setProperty('--c-accent', m.couleur_accent); r.setProperty('--c-sur-accent', texteSurAccent(m.couleur_accent)); }
  if (HEX.test(m.couleur_principale)) r.setProperty('--c-sur-principale', '#ffffff');   // les couleurs d'association sont assombries jusqu'à porter du texte blanc
}

export function reinitialiserMarque() {
  const r = document.documentElement.style;
  ['--c-principale', '--c-secondaire', '--c-accent', '--c-sur-principale', '--c-sur-accent'].forEach((v) => r.removeProperty(v));
}
