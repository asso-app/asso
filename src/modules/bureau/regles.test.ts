import { describe, expect, it } from 'vitest';
import { affectationsDe, etatMandat, finDeMandat, lignesInitiales, resumerPassation, verifierPassation, type MembreBureau } from './regles';

const m = (id: string, nom: string, role: string | null = null, acces = false, active = true): MembreBureau => ({ id, nom, role_bureau: role, acces_bureau: acces, active });
const membres = [m('p', 'Pascaline', 'Présidente', true), m('v', 'Viviane', 'Vice-présidente', true), m('a', 'Alice'), m('b', 'Bernadette'), m('c', 'Clarisse'), m('x', 'Éloïse', 'Trésorière', true, false)];
const ROLES = ['Présidente', 'Vice-présidente', 'Secrétaire', 'Trésorière', 'Commissaire aux comptes'];

describe('lignes de départ', () => {
  it('une ligne par fonction de l’association, avec sa titulaire actuelle', () => {
    const l = lignesInitiales(ROLES, membres);
    expect(l.map((x) => x.fonction)).toEqual(ROLES);
    expect(l[0]).toMatchObject({ membreId: 'p', acces: true });
    expect(l[2]).toMatchObject({ membreId: '', acces: true });          // Secrétaire : poste vacant
    expect(l[3].membreId).toBe('');                                       // Trésorière inactive : on ne la reprend pas
  });
  it('garde les fonctions hors liste et les accès sans fonction', () => {
    const l = lignesInitiales(['Présidente'], [m('p', 'P', 'Présidente', true), m('z', 'Zoé', 'Conseillère', false), m('y', 'Yvonne', null, true)]);
    expect(l.map((x) => [x.fonction, x.membreId])).toEqual([['Présidente', 'p'], ['Conseillère', 'z'], ['Membre du bureau', 'y']]);
  });
  it('une fonction partagée donne une ligne par titulaire', () => {
    const l = lignesInitiales(['Commissaire aux comptes'], [m('1', 'A', 'Commissaire aux comptes'), m('2', 'B', 'Commissaire aux comptes')]);
    expect(l).toHaveLength(2);
  });
});

describe('vérification', () => {
  const ok = [{ fonction: 'Présidente', membreId: 'b', acces: true }, { fonction: 'Secrétaire', membreId: 'c', acces: true }, { fonction: 'Trésorière', membreId: 'a', acces: true }];
  it('un bureau complet est sans erreur ni avertissement', () => {
    expect(verifierPassation(ok, membres)).toEqual({ erreurs: [], avertissements: [] });
  });
  it('refuse une personne deux fois et une fonction donnée à deux personnes', () => {
    expect(verifierPassation([...ok, { fonction: 'Conseillère', membreId: 'b', acces: true }], membres).erreurs.join()).toMatch(/Bernadette a deux fonctions/);
    expect(verifierPassation([...ok, { fonction: 'présidente', membreId: 'p', acces: true }], membres).erreurs.join()).toMatch(/donnée à 2 personnes/);
  });
  it('autorise plusieurs commissaires aux comptes', () => {
    const l = [...ok, { fonction: 'Commissaire aux comptes', membreId: 'p', acces: false }, { fonction: 'commissaire aux comptes', membreId: 'v', acces: false }];
    expect(verifierPassation(l, membres).erreurs).toEqual([]);
  });
  it('refuse une fonction vide ou trop longue pour une personne choisie', () => {
    expect(verifierPassation([{ fonction: '  ', membreId: 'b', acces: true }], membres).erreurs.join()).toMatch(/n'a pas de fonction/);
    expect(verifierPassation([{ fonction: 'x'.repeat(61), membreId: 'b', acces: true }], membres).erreurs.join()).toMatch(/trop longue/);
  });
  it('avertit (sans bloquer) s’il manque une présidence, une trésorière ou une secrétaire', () => {
    const v = verifierPassation([{ fonction: 'Vice-présidente', membreId: 'v', acces: true }], membres);
    expect(v.erreurs).toEqual([]);
    expect(v.avertissements.join(' ')).toMatch(/présidente ni président/);
    expect(v.avertissements.join(' ')).toMatch(/trésorière/);
    expect(v.avertissements.join(' ')).toMatch(/secrétaire/);
  });
  it('avertit si personne n’aura l’accès bureau, et pour un bureau vide', () => {
    expect(verifierPassation(ok.map((l) => ({ ...l, acces: false })), membres).avertissements.join()).toMatch(/accès « bureau »/);
    expect(verifierPassation([], membres).avertissements.join()).toMatch(/Personne n'est dans le bureau/);
  });
  it('les lignes vacantes sont ignorées', () => {
    expect(verifierPassation([...ok, { fonction: 'Conseillère', membreId: '', acces: true }], membres).erreurs).toEqual([]);
    expect(affectationsDe([...ok, { fonction: 'Conseillère', membreId: '', acces: true }])).toHaveLength(3);
  });
});

describe('résumé', () => {
  it('sépare sortants, entrants, reconduits et changements d’accès', () => {
    const lignes = [{ fonction: 'Présidente', membreId: 'b', acces: true }, { fonction: 'Vice-présidente', membreId: 'v', acces: false }];
    const r = resumerPassation(lignes, membres);
    expect(r.sortants).toEqual([{ nom: 'Pascaline', fonction: 'Présidente' }]);
    expect(r.entrants).toEqual([{ nom: 'Bernadette', fonction: 'Présidente' }]);
    expect(r.reconduits).toEqual([{ nom: 'Viviane', fonction: 'Vice-présidente' }]);
    expect(r.accesChange).toEqual([{ nom: 'Viviane', accorde: false }]);
  });
  it('ne compte pas les membres inactives parmi les sortantes', () => {
    expect(resumerPassation([], membres).sortants.map((s) => s.nom)).toEqual(['Pascaline', 'Viviane']);
  });
});

describe('durée du mandat', () => {
  it('fin = la veille du même jour, N mois plus tard', () => {
    expect(finDeMandat('2026-03-14', 24)).toBe('2028-03-13');
    expect(finDeMandat('2026-01-01', 12)).toBe('2026-12-31');
    expect(finDeMandat('2026-11-15', 3)).toBe('2027-02-14');
  });
  it('un jour absent du mois d’arrivée se cale sur la fin du mois (comme la base)', () => {
    expect(finDeMandat('2026-01-31', 1)).toBe('2026-02-27');   // 31 janvier + 1 mois = 28 février, moins un jour
    expect(finDeMandat('2024-01-31', 1)).toBe('2024-02-28');   // année bissextile : 29 février, moins un jour
  });
  it('état du mandat : inconnu, en cours, bientôt (≤ 90 jours), terminé', () => {
    expect(etatMandat(null, '2026-12-28')).toEqual({ etat: 'inconnu', jours: null });
    expect(etatMandat('2027-12-28', '2026-12-28')).toEqual({ etat: 'en_cours', jours: 365 });
    expect(etatMandat('2027-02-01', '2026-12-28').etat).toBe('bientot');
    expect(etatMandat('2026-12-27', '2026-12-28')).toEqual({ etat: 'termine', jours: 1 });
    expect(etatMandat('2026-12-28', '2026-12-28')).toEqual({ etat: 'bientot', jours: 0 });
  });
});
