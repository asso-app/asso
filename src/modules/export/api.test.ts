import { describe, expect, it } from 'vitest';
import { lireSauvegarde } from './api';

const ok = JSON.stringify({ format: 'graines-davenir-sauvegarde', version: 1, date: '2026-12-28', association_id: 'A' });
describe('lecture d’un fichier de sauvegarde', () => {
  it('accepte une sauvegarde de la bonne association', () => { expect(lireSauvegarde(ok, 'A').association_id).toBe('A'); });
  it('refuse un fichier illisible, étranger, d’une autre version ou d’une autre association', () => {
    expect(() => lireSauvegarde('pas du json', 'A')).toThrow(/lisible/);
    expect(() => lireSauvegarde('{"a":1}', 'A')).toThrow(/pas une sauvegarde/);
    expect(() => lireSauvegarde(ok.replace('"version":1', '"version":2'), 'A')).toThrow(/Version/);
    expect(() => lireSauvegarde(ok, 'B')).toThrow(/autre association/);
    expect(() => lireSauvegarde('null', 'A')).toThrow(/pas une sauvegarde/);
  });
});
