import { describe, expect, it } from 'vitest';
import type { Activite, Etape } from './api';
import { enRetard, grouperParMois, parDossier, progression } from './calculs';

const act = (titre: string, date: string | null): Activite => ({ id: titre, titre, date, lieu: null, responsable: null, budget: null, statut: 'a_planifier', notes: null });
const etape = (titre: string, ordre: number, fait: boolean, dossier: string | null = 'D1'): Etape => ({ id: titre, titre, dossier, ordre, echeance: null, fait, notes: null });

describe('activités par mois', () => {
  it('regroupe par mois, dans l’ordre, et met « Date à fixer » en dernier', () => {
    const g = grouperParMois([act('Noël', null), act('8 mars', '2027-03-08'), act('11 février', '2027-02-11'), act('Mars bis', '2027-03-20')]);
    expect(g.map((x) => x.titre)).toEqual(['février 2027', 'mars 2027', 'Date à fixer']);
    expect(g[1].items.map((a) => a.titre)).toEqual(['8 mars', 'Mars bis']);
  });
  it('ne crée pas de groupe vide', () => { expect(grouperParMois([])).toEqual([]); });
});

describe('démarches', () => {
  it('calcule la progression et la prochaine étape selon l’ordre', () => {
    const p = progression([etape('c', 3, false), etape('a', 1, true), etape('b', 2, false)]);
    expect(p).toMatchObject({ faites: 1, total: 3, pct: 33 });
    expect(p.prochaine?.titre).toBe('b');
  });
  it('dossier terminé : plus de prochaine étape', () => {
    expect(progression([etape('a', 1, true)])).toMatchObject({ pct: 100, prochaine: null });
  });
  it('dossier vide : 0 %', () => { expect(progression([])).toMatchObject({ pct: 0, total: 0 }); });
  it('groupe par dossier dans l’ordre d’apparition, « Sans dossier » pour les orphelines', () => {
    const d = parDossier([etape('x', 1, false, 'GIC'), etape('y', 2, false, null), etape('z', 3, true, 'GIC')]);
    expect(d.map((x) => x.dossier)).toEqual(['GIC', 'Sans dossier']);
    expect(d[0].etapes).toHaveLength(2);
  });
  it('échéance dépassée seulement si l’étape n’est pas faite', () => {
    expect(enRetard('2026-01-01', false, '2026-06-01')).toBe(true);
    expect(enRetard('2026-01-01', true, '2026-06-01')).toBe(false);
    expect(enRetard('2026-12-01', false, '2026-06-01')).toBe(false);
    expect(enRetard(null, false, '2026-06-01')).toBe(false);
  });
});
