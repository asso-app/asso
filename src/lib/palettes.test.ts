import { describe, expect, it } from 'vitest';
import { PALETTES, principaleLisible } from './palettes';
import { PLATEFORME } from './plateforme';

describe('palettes proposées', () => {
  it('la première est l’identité de la plateforme', () => {
    expect(PALETTES[0]).toMatchObject({ principale: PLATEFORME.couleurs.principale, secondaire: PLATEFORME.couleurs.secondaire, accent: PLATEFORME.couleurs.accent });
  });
  it('le texte blanc est lisible sur la couleur principale de chacune', () => {
    for (const p of PALETTES) expect(principaleLisible(p), p.nom).toBe(true);
  });
  it('couleurs valides et noms uniques', () => {
    for (const p of PALETTES) for (const c of [p.principale, p.secondaire, p.accent]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(PALETTES.map((p) => p.id)).size).toBe(PALETTES.length);
  });
});
