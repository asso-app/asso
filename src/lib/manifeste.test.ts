import { describe, expect, it } from 'vitest';
import { construireManifeste } from './manifeste';

const marque = { nom: 'Graines d’avenir', sous_titre: 'Femmes et filles d’Okong', logo_url: null, couleur_principale: '#1f5a3a', couleur_secondaire: '#5fa35a', couleur_accent: '#c8892b', slug: 'graines-davenir' };
describe('manifeste par association', () => {
  it('porte le nom, la couleur et une icône par défaut sans logo', () => {
    const m = construireManifeste(marque, 'https://app.exemple') as { name: string; theme_color: string; icons: { src: string }[]; start_url: string };
    expect(m.name).toBe('Graines d’avenir – Femmes et filles d’Okong');
    expect(m.theme_color).toBe('#1f5a3a');
    expect(m.icons.some((i) => i.src.endsWith('/icon-512.png'))).toBe(true);
    expect(m.start_url).toBe('https://app.exemple/');
  });
  it('utilise le logo de l’association quand il existe', () => {
    const m = construireManifeste({ ...marque, logo_url: 'https://stock/logo.png', couleur_principale: '#aa0000' }, 'https://app.exemple') as { theme_color: string; icons: { src: string }[] };
    expect(m.icons[0].src).toBe('https://stock/logo.png');
    expect(m.theme_color).toBe('#aa0000');
  });
  it('le nom court tient sur une icône', () => { expect((construireManifeste({ ...marque, nom: 'Association des femmes très actives' }, 'x') as { short_name: string }).short_name.length).toBeLessThanOrEqual(12); });
});
