import { describe, expect, it } from 'vitest';
import type { FinancesSeance, LignePresence, Rapport } from '../seance/api';
import { pdfBilanExercice, pdfFicheMembre, pdfRapportSeance, propre, type DonneesFiche, type EnteteAssociation } from './pdf';

const entete: EnteteAssociation = { nom: 'Graines d’avenir', sous_titre: 'Femmes et filles d’Okong', devise: 'FCFA', couleur_principale: '#1f5a3a', couleur_accent: '#c8892b', logo: null };
const texte = async (b: Blob) => new TextDecoder('latin1').decode(await b.arrayBuffer());

describe('PDF', () => {
  it('nettoie les caractères que les polices PDF ne savent pas écrire, sans toucher aux accents', () => {
    expect(propre('Fête 🌱 de l’élève — 25 000 F')).toBe('Fête  de l’élève — 25 000 F');
    expect(propre('a\u202fb')).toBe('a b');
  });

  it('le rapport est un vrai PDF qui reprend les montants exacts saisis', async () => {
    const r: Rapport = { id: '1', date: '2026-03-14', lieu: 'Okong', presidee_par: 'Marie', redige_par: 'Pauline', ordre_du_jour: 'Cotisations', deroulement: null, decisions: 'Acheter 20 chaises', divers: null, prochaine_seance: '11 avril' };
    const pres: LignePresence[] = [{ membre_id: 'a', nom: 'Marie', statut: 'presente' }, { membre_id: 'b', nom: 'Julie', statut: 'absente' }];
    const fin: FinancesSeance = { collecte: [{ caisse_id: '1', nom: 'Cotisation', couleur: '#000', total: 100000 }], total_collecte: 100000, remise: { rang: 3, nom: 'Julie', montant: 90000, caisse: 'Cotisation' }, sorties: [], total_sorties: 0 };
    const t = await texte(await pdfRapportSeance(entete, r, pres, fin));
    expect(t.startsWith('%PDF-')).toBe(true);
    for (const attendu of ['Rapport de s', 'Acheter 20 chaises', '100\u00a0000\u00a0F', '90\u00a0000\u00a0F', 'Marie']) expect(t).toContain(attendu);
  });

  it('la fiche reprend épargne, emprunt et présences', async () => {
    const d: DonneesFiche = {
      nom: 'Julie Mbarga', qualite: 'Native', role_bureau: null, telephone: '699445566', date_adhesion: '2026-01-10', inscription: { frais: 0, payee: true, date_paiement: null },
      versements: [{ caisse: 'Cotisation', type: 'tontine', total: 30000 }], rang: { caisse: 'Cotisation', rang: 2, servie: false },
      epargne: { taux: 12, verse: 10000, retire: 0, solde: 10000, interets: 658 },
      emprunts: [{ id: 'e', membre_id: 'm', nom: 'Julie', caisse_id: 'c', caisse_nom: 'Caisse secours', montant: 10000, taux: 5, unite_taux: 'mois', duree_mois: 4, date_decaissement: '2026-06-01', date_limite: '2026-10-01', total_du: 12000, rembourse: 5000, reste: 7000, statut: 'en_cours', en_retard: true, jours_restants: -88, notes: null }],
      amendes: [{ id: 'a', membre_id: 'm', nom: 'Julie', type_id: 't', type_nom: 'Retard', caisse_id: 'c', caisse_nom: 'Amendes', date: '2026-03-01', montant: 500, motif: 'Arrivée à 15 h', paye: 200, reste: 300, statut: 'a_payer' }],
      presences: { presentes: 1, excusees: 1, absentes: 1, pointees: 3 },
    };
    const t = await texte(await pdfFicheMembre(entete, d));
    expect(t.startsWith('%PDF-')).toBe(true);
    for (const attendu of ['Julie Mbarga', '10\u00a0000\u00a0F', '658\u00a0F', '7\u00a0000\u00a0F', 'En retard de 88', '33 %', 'Gratuite', 'Retard du', 'Arriv', 'Payée en partie', '300\u00a0F']) expect(t).toContain(attendu);
  });

  it('un très long rapport passe sur plusieurs pages', async () => {
    const long = Array.from({ length: 120 }, (_, i) => `Ligne ${i}`).join('\n');
    const r: Rapport = { id: '1', date: '2026-03-14', lieu: null, presidee_par: null, redige_par: null, ordre_du_jour: null, deroulement: long, decisions: null, divers: null, prochaine_seance: null };
    const t = await texte(await pdfRapportSeance(entete, r, [], null));
    expect((t.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  });

  it('le bilan d’exercice est un vrai PDF avec caisses, membres et signatures', async () => {
    const t = await texte(await pdfBilanExercice(entete, {
      exercice: { numero: 2, debut: '2026-01-01', fin: '2027-03-31', cloture_le: '2027-04-02T10:00:00Z', confirme_par: 'Pauline (Présidente)', note: 'AG du 2 avril', duree_mois: 15 },
      caisses: [{ caisse: 'Cotisation', solde_avant: 120000, entrees: 300000, sorties: 180000, destination: 'Reporté au nouvel exercice', reste: 120000 }],
      caisses_fermees: [{ caisse: 'Projet social', solde_avant: 8000, entrees: 9000, sorties: 1000, destination: 'Partagé entre les membres', reste: 0, date: '2026-09-01', note: null }],
      membres: [{ nom: 'Alice', verse: 60000, recu: 0 }, { nom: 'Berthe', verse: 45000, recu: 2666 }],
      amendes_payees: 3500, emprunts: [{ nom: 'Dora', montant: 3000, reste: 1000, rembourse: false }],
    }));
    expect(t.startsWith('%PDF-')).toBe(true);
    for (const attendu of ['Bilan de l', 'Cotisation', '120\u00a0000\u00a0F', 'Alice', 'Dora', 'secr']) expect(t).toContain(attendu);
  });
});
