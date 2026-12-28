import { describe, expect, it } from 'vitest';
import type { Exercice } from './api';
import { joursEntre, jourSuivant, rappelFinExercice, versementsParExercice } from './periode';

const ex = (numero: number, debut: string, fin: string | null, prevue = fin ?? '2027-12-31'): Exercice =>
  ({ id: `e${numero}`, numero, date_debut: debut, date_fin_prevue: prevue, date_fin: fin, cloture_le: null, confirme_par_nom: null, note: null });
const caisses = [{ id: 'c1', nom: 'Cotisation', couleur: '#111111' }, { id: 'c2', nom: 'Projet social', couleur: '#222222' }];

describe('rappel de fin d’exercice', () => {
  it('prévient dans les 30 derniers jours, puis après la date', () => {
    expect(rappelFinExercice({ numero: 1, date_fin_prevue: '2026-12-31' }, '2026-12-28')).toEqual({ niveau: 'proche', jours: 3 });
    expect(rappelFinExercice({ numero: 1, date_fin_prevue: '2026-12-31' }, '2027-01-05')).toEqual({ niveau: 'passe', jours: 5 });
  });
  it('se tait quand la fin est lointaine', () => {
    expect(rappelFinExercice({ numero: 1, date_fin_prevue: '2027-06-30' }, '2026-12-28')).toBeNull();
  });
  it('compte les jours et trouve le lendemain', () => {
    expect(joursEntre('2026-12-28', '2027-01-01')).toBe(4);
    expect(jourSuivant('2026-12-31')).toBe('2027-01-01');
  });
});

describe('historique d’une membre par exercice', () => {
  const exercices = [ex(1, '2025-07-01', '2026-09-30'), ex(2, '2026-10-01', null), ex(0, '2024-01-01', '2025-06-30')];
  const ops = [
    { date: '2025-08-10', caisse_id: 'c1', sens: 'entree', montant: 5000 },
    { date: '2026-09-30', caisse_id: 'c1', sens: 'entree', montant: 5000 },
    { date: '2026-09-30', caisse_id: 'c2', sens: 'sortie', montant: 2666 },
    { date: '2026-10-01', caisse_id: 'c1', sens: 'entree', montant: 7000 },
    { date: '2026-10-02', caisse_id: 'c2', sens: 'entree', montant: 1000, emprunt_id: 'em' },
  ];
  it('range chaque opération dans son exercice, le plus récent d’abord', () => {
    const h = versementsParExercice(exercices, ops, caisses);
    expect(h.map((x) => x.exercice.numero)).toEqual([2, 1]);
    expect(h[1]).toMatchObject({ verse: 10000, recu: 2666 });
    expect(h[1].parCaisse.map((c) => [c.nom, c.verse, c.recu])).toEqual([['Cotisation', 10000, 0], ['Projet social', 0, 2666]]);
  });
  it('la limite de clôture est incluse, le lendemain est dans l’exercice suivant', () => {
    const h = versementsParExercice(exercices, ops, caisses);
    expect(h[0]).toMatchObject({ verse: 7000, recu: 0 });
  });
  it('omet un exercice passé sans mouvement, garde toujours l’exercice en cours', () => {
    const h = versementsParExercice(exercices, [], caisses);
    expect(h.map((x) => x.exercice.numero)).toEqual([2]);
  });
  it('une caisse inconnue garde un nom lisible', () => {
    const h = versementsParExercice([ex(1, '2026-01-01', null)], [{ date: '2026-02-01', caisse_id: 'zzz', sens: 'entree', montant: 10 }], caisses);
    expect(h[0].parCaisse[0].nom).toBe('Caisse supprimée');
  });
});
