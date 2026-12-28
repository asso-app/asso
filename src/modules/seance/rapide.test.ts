import { describe, expect, it } from 'vitest';
import { denominations, marquerAbsente, marquerPresente, totalBilletage, valeursDerniereSeance, type LigneVersement } from './rapide';

const op = (seance_id: string | null, date: string, membre_id: string | null, caisse_id: string, montant: number, extra: Partial<LigneVersement> = {}): LigneVersement =>
  ({ seance_id, date, membre_id, caisse_id, montant, emprunt_id: null, amende_id: null, ...extra });

describe('reprise de la dernière séance', () => {
  const ops = [
    op('s1', '2026-02-01', 'a', 'c1', 5000), op('s1', '2026-02-01', 'b', 'c1', 5000),
    op('s2', '2026-03-01', 'a', 'c1', 5000), op('s2', '2026-03-01', 'a', 'c2', 1000), op('s2', '2026-03-01', 'b', 'c1', 4000),
    op('s2', '2026-03-01', 'a', 'c1', 100, { emprunt_id: 'e' }), op(null, '2026-03-05', 'a', 'c1', 999),
  ];
  it('reprend les montants de la séance la plus récente, sans emprunts ni saisies hors séance', () => {
    expect(valeursDerniereSeance(ops, ['a', 'b'], ['c1', 'c2'])).toEqual({ date: '2026-03-01', valeurs: { 'a|c1': 5000, 'a|c2': 1000, 'b|c1': 4000 } });
  });
  it('ne reprend que les membres et caisses encore actives', () => {
    expect(valeursDerniereSeance(ops, ['a'], ['c1'])?.valeurs).toEqual({ 'a|c1': 5000 });
  });
  it('renvoie null quand aucune séance n’existe', () => {
    expect(valeursDerniereSeance([], ['a'], ['c1'])).toBeNull();
  });
});

describe('absentes et billetage', () => {
  it('une absente ne verse rien, une présente retrouve ses montants habituels', () => {
    const v = { 'a|c1': 5000, 'a|c2': 1000, 'b|c1': 5000 };
    const sans = marquerAbsente(v, 'a', ['c1', 'c2']);
    expect(sans).toEqual({ 'b|c1': 5000 });
    expect(marquerPresente(sans, 'a', [{ id: 'c1', montant_defaut: 5000 }, { id: 'c2', montant_defaut: 0 }])).toEqual({ 'b|c1': 5000, 'a|c1': 5000 });
  });
  it('compte les billets et pièces', () => {
    expect(totalBilletage({ 10000: 2, 5000: 1, 500: 3, 100: 0 })).toBe(26500);
    expect(totalBilletage({})).toBe(0);
  });
  it('propose les billets du FCFA, ou des valeurs courantes ailleurs', () => {
    expect(denominations('FCFA')[0]).toBe(10000);
    expect(denominations('EUR')[0]).toBe(100);
  });
});
