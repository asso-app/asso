import { describe, expect, it } from 'vitest';
import { SOURCES_VIDES, type Evenement } from '../calendrier/agenda';
import { ajouterNumero, brouillonCompteRendu, prochaineSeance, trouverFonction, type EntreeBrouillon } from './brouillon';

const f = (n: number) => `${n} F`;
const ev = (p: Partial<Evenement> = {}): Evenement => ({ id: 'e', titre: 'Séance', genre: 'seance', date: '2027-04-10', heure: '15:00', lieu: 'Okong', note: null, repetition: 'aucune', fin_repetition: null, exceptions: [], ...p });
const base = (p: Partial<EntreeBrouillon> = {}): EntreeBrouillon => ({
  date: '2027-03-13', lieu: 'Okong', presideePar: 'Pauline Eto', devise: 'FCFA', format: f,
  presences: [{ nom: 'Marie', statut: 'presente' }, { nom: 'Julie', statut: 'presente' }, { nom: 'Rose', statut: 'excusee' }, { nom: 'Ida', statut: 'absente' }],
  finances: { collecte: [{ caisse_id: '1', nom: 'Cotisation', couleur: '#000', total: 100000 }, { caisse_id: '2', nom: 'Secours', couleur: '#000', total: 0 }], total_collecte: 100000, remise: { rang: 3, nom: 'Julie', montant: 90000, caisse: 'Cotisation' }, sorties: [{ libelle: 'Chaises', caisse: 'Dév.', montant: 5000 }], total_sorties: 5000 },
  sources: SOURCES_VIDES, amendes: [], precedent: null,
  bureau: [{ nom: 'Pauline Eto', role_bureau: 'Présidente' }, { nom: 'Sara', role_bureau: 'Vice-présidente' }, { nom: 'Lise', role_bureau: 'Secrétaire adjointe' }, { nom: 'Odile', role_bureau: 'Secrétaire' }],
  ...p,
});

describe('brouillon de compte rendu', () => {
  it('reprend présences, cotisations, remise et dépenses', () => {
    const b = brouillonCompteRendu(base());
    expect(b.deroulement).toContain("La séance du samedi 13 mars 2027 s'est tenue à Okong sous la présidence de Pauline Eto.");
    expect(b.deroulement).toContain('2 membres présentes sur 4, 1 excusée (Rose). Absentes : Ida.');
    expect(b.deroulement).toContain('Cotisations : Cotisation 100000 F. Total collecté : 100000 F.');
    expect(b.deroulement).not.toContain('Secours 0');
    expect(b.deroulement).toContain('La tontine (rang 3) a été remise à Julie : 90000 F.');
    expect(b.deroulement).toContain('Dépenses : Chaises (5000 F). Total : 5000 F.');
    expect(b.deroulement.endsWith('Points discutés :\n- ')).toBe(true);
  });
  it('ordre du jour de base, numéroté', () => {
    const l = brouillonCompteRendu(base()).ordre_du_jour.split('\n');
    expect(l[0]).toBe('1. Ouverture de la séance et mot de la présidence');
    expect(l).toContain('3. Remise de la tontine à Julie');
    expect(l[l.length - 1]).toMatch(/^\d+\. Date de la prochaine séance$/);
  });
  it('ajoute les points utiles : décisions passées, retards, amendes, démarches, projets', () => {
    const b = brouillonCompteRendu(base({
      finances: null, amendes: [{ nom: 'Ida', reste: 500 }, { nom: 'Rose', reste: 1000 }],
      precedent: { date: '2027-02-13', decisions: '1. Acheter 20 chaises' },
      sources: {
        ...SOURCES_VIDES,
        emprunts: [{ id: 'm', nom: 'Dora', reste: 3000, date_limite: '2027-03-01', statut: 'en_cours' }, { id: 'n', nom: 'Rose', reste: 500, date_limite: '2027-06-01', statut: 'en_cours' }],
        etapes: [{ id: 'd', titre: 'Déclaration en préfecture', dossier: null, echeance: '2027-03-20', fait: false }, { id: 'x', titre: 'Statuts', dossier: null, echeance: null, fait: true }],
        projets: [{ id: 'p', titre: 'Puits', echeance: '2027-04-01', statut: 'en_cours' }],
        activites: [{ id: 'a', titre: 'Fête des mères', date: '2027-04-20', lieu: null, statut: 'a_planifier' }],
        tours: [{ rang: 4, nom: 'Ida', date_prevue: null, statut: 'a_venir', caisse: 'Tontine' }],
      },
    }));
    const o = b.ordre_du_jour;
    expect(o).toContain("Lecture et adoption du compte rendu de la séance du samedi 13 février 2027");
    expect(o).toContain('Suivi des décisions de la séance précédente');
    expect(o).toContain("Remboursements d'emprunt en retard : Dora (3000 F)");
    expect(o).not.toContain('Rose (500 F)');
    expect(o).toContain('Amendes à régler : 2 amendes, 1500 F au total');
    expect(o).toContain('Démarches administratives en cours : Déclaration en préfecture');
    expect(o).toContain('Projets et activités à venir : projet « Puits » et Fête des mères');
    expect(o).toContain('Tontine : prochaine bénéficiaire, Ida (rang 4)');
    expect(b.deroulement).toContain('Remboursements en retard rappelés : Dora, reste 3000 F.');
    expect(b.deroulement).not.toContain('Total collecté');
  });
  it('sans données financières ni lieu, le texte reste correct', () => {
    const b = brouillonCompteRendu(base({ lieu: ' ', presideePar: '', presences: [] }));
    expect(b.deroulement.split('\n')[0]).toBe("La séance du samedi 13 mars 2027 s'est tenue.");
  });
  it('journée sans versement : le dit', () => {
    expect(brouillonCompteRendu(base({ finances: { collecte: [], total_collecte: 0, remise: null, sorties: [], total_sorties: 0 } })).deroulement).toContain("Aucun versement n'a été enregistré ce jour-là.");
  });
  it('suggère la présidente et la secrétaire, pas les adjointes', () => {
    const b = brouillonCompteRendu(base());
    expect(b.presidee_par).toBe('Pauline Eto');
    expect(b.redige_par).toBe('Odile');
    expect(trouverFonction([{ nom: 'X', role_bureau: 'Vice-présidente' }], /pr[ée]sident/i)).toBeNull();
  });
  it('reprend la prochaine séance du calendrier, strictement après la date', () => {
    expect(prochaineSeance({ ...SOURCES_VIDES, evenements: [ev({ date: '2027-03-13' }), ev()] }, '2027-03-13')).toBe('samedi 10 avril 2027 à 15 h, Okong');
    expect(prochaineSeance(SOURCES_VIDES, '2027-03-13')).toBeNull();
  });
});

describe('décisions numérotées', () => {
  it('numérote à la suite', () => {
    expect(ajouterNumero('')).toBe('1. ');
    expect(ajouterNumero('1. Acheter des chaises\n')).toBe('1. Acheter des chaises\n2. ');
    expect(ajouterNumero('Rien de numéroté')).toBe('Rien de numéroté\n1. ');
    expect(ajouterNumero('1. a\n2. b\n\n')).toBe('1. a\n2. b\n3. ');
    expect(ajouterNumero('1. ')).toBe('1. ');                    // pas de ligne vide en double
    expect(ajouterNumero(ajouterNumero(''))).toBe('1. ');
  });
});
