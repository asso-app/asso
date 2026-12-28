import { describe, expect, it } from 'vitest';
import { contributionsParMembre, type LigneBilan } from './bilan';

const op = (membre_id: string | null, sens: string, montant: number, extra: Partial<LigneBilan> = {}): LigneBilan =>
  ({ date: '2026-03-01', caisse_id: 'c', sens, membre_id, montant, emprunt_id: null, amende_id: null, ...extra });

describe('contributions par membre (bilan)', () => {
  const noms = { a: 'Alice', b: 'Berthe' };
  it('additionne versé et reçu, trie par versement décroissant', () => {
    const r = contributionsParMembre([op('b', 'entree', 9000), op('a', 'entree', 5000), op('a', 'entree', 5000), op('a', 'sortie', 2000)], noms);
    expect(r).toEqual([{ nom: 'Alice', verse: 10000, recu: 2000 }, { nom: 'Berthe', verse: 9000, recu: 0 }]);
  });
  it('ignore emprunts, amendes et mouvements sans membre', () => {
    const r = contributionsParMembre([op('a', 'entree', 100, { emprunt_id: 'e' }), op('a', 'entree', 100, { amende_id: 'x' }), op(null, 'entree', 700)], noms);
    expect(r).toEqual([]);
  });
  it('une membre supprimée garde un nom lisible', () => {
    expect(contributionsParMembre([op('z', 'entree', 10)], noms)[0].nom).toBe('Ancienne membre');
  });
});
