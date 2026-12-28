import { describe, expect, it } from 'vitest';
import { etatEmprunt } from './EmpruntCarte';
import type { Emprunt } from './api';

const base: Emprunt = {
  id: 'e', membre_id: 'm', nom: 'N', caisse_id: 'c', caisse_nom: 'C', montant: 10000, taux: 5, unite_taux: 'mois', duree_mois: 4,
  date_decaissement: '2026-01-01', date_limite: '2026-05-01', total_du: 12000, rembourse: 0, reste: 12000,
  statut: 'en_cours', en_retard: false, jours_restants: 40, notes: null,
};
describe('état d’un emprunt', () => {
  it('remboursé', () => expect(etatEmprunt({ ...base, statut: 'rembourse', reste: 0 }).texte).toBe('Remboursé'));
  it('en retard, avec accord du pluriel', () => {
    expect(etatEmprunt({ ...base, en_retard: true, jours_restants: -1 }).texte).toBe('En retard de 1 jour');
    expect(etatEmprunt({ ...base, en_retard: true, jours_restants: -12 })).toEqual({ texte: 'En retard de 12 jours', ton: 'alerte' });
  });
  it('échéance proche = attention, lointaine = neutre', () => {
    expect(etatEmprunt({ ...base, jours_restants: 10 }).ton).toBe('attention');
    expect(etatEmprunt({ ...base, jours_restants: 40 }).ton).toBe('neutre');
    expect(etatEmprunt({ ...base, jours_restants: 0 }).texte).toBe("À rembourser aujourd'hui");
  });
});
