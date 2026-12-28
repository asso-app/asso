import { describe, expect, it } from 'vitest';
import { assurerTexteBlanc, contraste, extraireCouleurs, hexVersRgb } from './couleurs';
import { formaterMontant, slugifier, slugValide } from './format';

function image(blocs: [number, number, number, number][]) { // [r,g,b,nombre de pixels]
  const out: number[] = [];
  for (const [r, g, b, n] of blocs) for (let i = 0; i < n; i++) out.push(r, g, b, 255);
  return out;
}

describe('extraireCouleurs', () => {
  it('trouve 3 couleurs distinctes, la plus fréquente en principale', () => {
    const res = extraireCouleurs(image([[30, 100, 60, 500], [200, 140, 40, 200], [90, 160, 90, 100], [255, 255, 255, 3000]]))!;
    expect(res).toHaveLength(3);
    expect(hexVersRgb(res[0]).g).toBeGreaterThan(hexVersRgb(res[0]).r);   // vert dominant
    expect(new Set(res).size).toBe(3);
  });
  it('ignore blanc, noir, gris et transparent', () => {
    expect(extraireCouleurs(image([[255, 255, 255, 100], [0, 0, 0, 100], [128, 128, 128, 100]]))).toBeNull();
    expect(extraireCouleurs([200, 20, 20, 0, 200, 20, 20, 0])).toBeNull();
  });
  it('complète avec des variantes quand le logo n’a qu’une couleur', () => {
    const res = extraireCouleurs(image([[180, 40, 40, 400]]))!;
    expect(new Set(res).size).toBe(3);
  });
  it('rend toujours la couleur principale lisible avec du texte blanc', () => {
    const res = extraireCouleurs(image([[250, 230, 90, 500], [40, 40, 200, 100], [200, 60, 60, 100]]))!;
    expect(contraste(hexVersRgb(res[0]), { r: 255, g: 255, b: 255 })).toBeGreaterThanOrEqual(4.5);
  });
});

describe('assurerTexteBlanc', () => {
  it('assombrit un jaune clair', () => {
    expect(contraste(hexVersRgb(assurerTexteBlanc('#ffe066')), { r: 255, g: 255, b: 255 })).toBeGreaterThanOrEqual(4.5);
  });
  it('laisse intact un vert foncé', () => { expect(assurerTexteBlanc('#1f5a3a')).toBe('#1f5a3a'); });
});

describe('formats', () => {
  it('montants en F', () => {
    expect(formaterMontant(25000)).toBe('25\u00a0000\u00a0F');
    expect(formaterMontant(1250000, 'XAF')).toBe('1\u00a0250\u00a0000\u00a0F');
    expect(formaterMontant(500, 'USD')).toBe('500\u00a0USD');
  });
  it('slug', () => {
    expect(slugifier("Graines d'avenir – Okong")).toBe('graines-d-avenir-okong');
    expect(slugifier('Élan des Mamans')).toBe('elan-des-mamans');
    expect(slugValide('ab')).toBe(false);
    expect(slugValide('graines-davenir')).toBe(true);
    expect(slugValide('Graines')).toBe(false);
  });
});
