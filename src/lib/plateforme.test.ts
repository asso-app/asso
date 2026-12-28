import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import viteConfig from '../../vite.config.ts?raw';
import frTs from '../i18n/fr.ts?raw';
import iconeSvg from '../../public/icon.svg?raw';
import { PLATEFORME } from './plateforme';
import { slugValide, slugifier, suffixeLien } from './format';

describe('identité neutre de la plateforme', () => {
  it('le titre de la page, le manifeste et les textes portent le même nom neutre', () => {
    expect(indexHtml).toContain(`<title>${PLATEFORME.nom}</title>`);
    expect(viteConfig).toContain(`name: '${PLATEFORME.nom}'`);
  });
  it('aucune trace d’une association précise dans les fichiers de la coquille', () => {
    for (const f of [indexHtml, viteConfig, frTs, iconeSvg]) expect(f).not.toMatch(/graines/i);
  });
  it('la couleur de thème de la page est celle de la plateforme', () => {
    expect(indexHtml).toContain(`content="${PLATEFORME.couleurs.principale}"`);
  });
});

describe('lien d’association imprévisible', () => {
  it('le suffixe fait 4 caractères sûrs pour un lien et varie', () => {
    const tous = new Set(Array.from({ length: 200 }, suffixeLien));
    for (const s of tous) expect(s).toMatch(/^[a-z2-9]{4}$/);
    expect(tous.size).toBeGreaterThan(150);
  });
  it('le lien proposé reste valide même avec un très long nom', () => {
    const nom = 'Association des femmes et des filles solidaires du grand quartier de la ville';
    const propose = `${slugifier(nom).slice(0, 44).replace(/-+$/, '')}-${suffixeLien()}`;
    expect(slugValide(propose)).toBe(true);
    expect(propose.length).toBeLessThanOrEqual(50);
  });
});
