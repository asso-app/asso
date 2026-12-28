import { describe, expect, it } from 'vitest';
import { BOM, cellule, dateCsv, versCsv } from './csv';

describe('CSV Excel', () => {
  it('commence par le BOM, sépare par « ; » et termine les lignes en CRLF', () => {
    const c = versCsv(['Nom', 'Montant'], [['Marie', 5000], ['Julie', 7000]]);
    expect(c.startsWith(BOM)).toBe(true);
    expect(c.slice(1)).toBe('Nom;Montant\r\nMarie;5000\r\nJulie;7000\r\n');
  });
  it('protège les « ; », guillemets et retours à la ligne', () => {
    expect(cellule('a;b')).toBe('"a;b"');
    expect(cellule('dit "oui"')).toBe('"dit ""oui"""');
    expect(cellule('l1\nl2')).toBe('"l1\nl2"');
  });
  it('neutralise les formules (=, +, -, @)', () => {
    for (const f of ['=SOMME(A1)', '+33', '-1+1', '@cmd', '=HYPERLINK("http://x")']) expect(cellule(f).replace(/^"/, '').startsWith("'")).toBe(true);
  });
  it('laisse les nombres négatifs et décimaux en nombres (virgule française)', () => {
    expect(cellule(-5000)).toBe('-5000');
    expect(cellule(12.5)).toBe('12,5');
  });
  it('vide pour null/undefined, oui/non pour les booléens, dates en jj/mm/aaaa', () => {
    expect(cellule(null)).toBe(''); expect(cellule(undefined)).toBe('');
    expect(cellule(true)).toBe('oui'); expect(cellule(false)).toBe('non');
    expect(dateCsv('2026-03-08')).toBe('08/03/2026'); expect(dateCsv(null)).toBe('');
  });
});
