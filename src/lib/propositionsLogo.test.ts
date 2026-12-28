import { describe, expect, it } from 'vitest';
import { contraste, hexVersRgb } from './couleurs';
import { proposerPalettes } from './propositionsLogo';

function image(blocs: [number, number, number, number][]) { // [r,g,b,nombre de pixels]
  const out: number[] = [];
  for (const [r, g, b, n] of blocs) for (let i = 0; i < n; i++) out.push(r, g, b, 255);
  return out;
}
const BLANC = { r: 255, g: 255, b: 255 };
const verteEtOrange = image([[30, 100, 60, 500], [200, 140, 40, 200], [90, 160, 90, 100], [255, 255, 255, 3000]]);

describe('propositions de palettes d’après le logo', () => {
  it('propose plusieurs palettes différentes pour un logo à deux couleurs', () => {
    const p = proposerPalettes(verteEtOrange);
    expect(p.length).toBeGreaterThanOrEqual(3);
    expect(new Set(p.map((x) => x.principale + x.accent)).size).toBe(p.length);
    expect(new Set(p.map((x) => x.id)).size).toBe(p.length);
  });
  it('la première reprend les couleurs du logo (vert dominant)', () => {
    const [premiere] = proposerPalettes(verteEtOrange);
    const c = hexVersRgb(premiere.principale);
    expect(c.g).toBeGreaterThan(c.r);
  });
  it('toutes les couleurs sont valides et le texte blanc est lisible sur chaque principale et secondaire', () => {
    for (const logo of [verteEtOrange, image([[250, 230, 90, 500], [40, 40, 200, 100]]), image([[180, 40, 40, 400]])]) {
      for (const p of proposerPalettes(logo)) {
        for (const c of [p.principale, p.secondaire, p.accent]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
        expect(contraste(hexVersRgb(p.principale), BLANC), p.nom).toBeGreaterThanOrEqual(4.5);
        expect(contraste(hexVersRgb(p.secondaire), BLANC), p.nom).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('un logo à une seule couleur donne tout de même plusieurs propositions', () => {
    expect(proposerPalettes(image([[180, 40, 40, 400]])).length).toBeGreaterThanOrEqual(2);
  });
  it('un contraste vif met l’accent à l’opposé de la couleur principale', () => {
    const c = proposerPalettes(image([[30, 100, 200, 400]])).find((p) => p.id === 'logo-contraste')!;
    const a = hexVersRgb(c.accent);
    expect(a.r).toBeGreaterThan(a.b);   // bleu → accent orangé
  });
  it('rien à proposer pour un logo sans couleur nette (blanc, noir, gris, transparent)', () => {
    expect(proposerPalettes(image([[255, 255, 255, 100], [0, 0, 0, 100], [128, 128, 128, 100]]))).toEqual([]);
    expect(proposerPalettes([200, 20, 20, 0])).toEqual([]);
  });
});
