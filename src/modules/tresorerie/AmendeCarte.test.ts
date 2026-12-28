import { describe, expect, it } from 'vitest';
import { etatAmende } from './AmendeCarte';
import type { Amende } from './api';

const base: Amende = {
  id: 'a', membre_id: 'm', nom: 'N', type_id: 't', type_nom: 'Retard', caisse_id: 'c', caisse_nom: 'Amendes',
  date: '2026-03-01', montant: 500, motif: null, paye: 0, reste: 500, statut: 'a_payer',
};
describe('état d’une amende', () => {
  it('à payer', () => expect(etatAmende(base)).toEqual({ texte: 'À payer', ton: 'alerte' }));
  it('payée en partie', () => expect(etatAmende({ ...base, paye: 200, reste: 300 })).toEqual({ texte: 'Payée en partie', ton: 'attention' }));
  it('payée', () => expect(etatAmende({ ...base, paye: 500, reste: 0, statut: 'payee' }).texte).toBe('Payée'));
  it('annulée', () => expect(etatAmende({ ...base, statut: 'annulee', reste: 0 }).texte).toBe('Annulée'));
});
