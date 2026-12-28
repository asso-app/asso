import type { SupabaseClient } from '@supabase/supabase-js';
import { traduire } from '../association/api';
import type { Association, Caisse } from '../association/types';
import { listerInscriptions, listerMembres, resumeMembres } from '../membres/api';
import { listerSeances } from '../seance/api';
import { epargneMembres, listerOperations, listerTours, suiviAmendes } from '../tresorerie/api';
import { LIBELLES_ACTIVITE, LIBELLES_PROJET, listerActivites, listerEtapes, listerProjets } from '../vie/api';
import { dateCsv } from './csv';

export interface JeuCsv { fichier: string; colonnes: string[]; lignes: unknown[][] }
export interface DefinitionExport { id: string; titre: string; charger: (c: SupabaseClient, a: Association, caisses: Caisse[]) => Promise<JeuCsv> }

const oui = (b: boolean) => (b ? 'oui' : 'non');

export const EXPORTS: DefinitionExport[] = [
  {
    id: 'membres', titre: 'Membres',
    async charger(c, a) {
      const [m, r] = await Promise.all([listerMembres(c, a.id), resumeMembres(c, a.id)]);
      const par = new Map(r.map((x) => [x.membre_id, x]));
      return {
        fichier: 'membres', colonnes: ['Nom', 'Téléphone', 'Qualité', 'Rôle', 'Accès bureau', 'Date d’adhésion', 'Active', 'Rang de cotisation', `Cotisé cette année (${a.devise})`, `Solde d’épargne (${a.devise})`, `Emprunt restant (${a.devise})`],
        lignes: m.map((x) => { const s = par.get(x.id); return [x.nom, x.telephone, x.qualite, x.role_bureau, oui(x.acces_bureau), dateCsv(x.date_adhesion), oui(x.active), s?.rang ?? '', s?.cotise_annee ?? 0, s?.epargne_solde ?? 0, s?.emprunt_reste ?? 0]; }),
      };
    },
  },
  {
    id: 'inscriptions', titre: 'Inscriptions',
    async charger(c, a) {
      const l = await listerInscriptions(c, a.id);
      return {
        fichier: 'inscriptions', colonnes: ['Nom', 'Téléphone', 'Qualité', 'Marraine', 'Date de la demande', `Frais (${a.devise})`, 'Payée', 'Date de paiement', 'Validée', 'Statut', 'Devenue membre', 'Notes'],
        lignes: l.map((x) => [x.nom, x.telephone, x.qualite, x.marraine, dateCsv(x.date_demande), x.frais, oui(x.payee), dateCsv(x.date_paiement), oui(x.validee), x.statut === 'en_attente' ? 'En attente' : x.statut === 'validee' ? 'Validée' : 'Refusée', oui(!!x.membre_id), x.notes]),
      };
    },
  },
  {
    id: 'mouvements', titre: 'Mouvements des caisses',
    async charger(c, a, caisses) {
      const [membres] = await Promise.all([listerMembres(c, a.id)]);
      const nomCaisse = new Map(caisses.map((x) => [x.id, x.nom])), nomMembre = new Map(membres.map((x) => [x.id, x.nom]));
      const toutes = [];
      for (let debut = 0; ; debut += 1000) {
        const page = await listerOperations(c, a.id, { caisse: '', membre: '', annee: null }, debut, 1000);
        toutes.push(...page);
        if (page.length < 1000) break;
      }
      return {
        fichier: 'mouvements-caisses', colonnes: ['Date', 'Caisse', 'Sens', 'Membre', 'Libellé', `Montant (${a.devise})`, 'N° de pièce'],
        lignes: toutes.map((o) => [dateCsv(o.date), nomCaisse.get(o.caisse_id) ?? '', o.sens === 'entree' ? 'Entrée' : 'Sortie', o.membre_id ? nomMembre.get(o.membre_id) ?? '' : '', o.libelle, o.montant, o.numero_piece]),
      };
    },
  },
  {
    id: 'amendes', titre: 'Amendes',
    async charger(c, a) {
      const l = await suiviAmendes(c, a.id);
      const statut = { a_payer: 'À payer', payee: 'Payée', annulee: 'Annulée' } as const;
      return {
        fichier: 'amendes', colonnes: ['Date', 'Membre', 'Type d’amende', 'Motif', `Montant (${a.devise})`, `Payé (${a.devise})`, `Reste à payer (${a.devise})`, 'Statut', 'Caisse'],
        lignes: [...l].sort((x, y) => (x.date < y.date ? 1 : -1)).map((x) => [dateCsv(x.date), x.nom, x.type_nom, x.motif, x.montant, x.paye, x.reste, statut[x.statut], x.caisse_nom]),
      };
    },
  },
  {
    id: 'classement', titre: 'Classement de la cotisation',
    async charger(c, a, caisses) {
      const membres = await listerMembres(c, a.id);
      const nom = new Map(membres.map((x) => [x.id, x.nom]));
      const lignes: unknown[][] = [];
      for (const k of caisses.filter((x) => x.type === 'tontine')) {
        for (const t of await listerTours(c, k.id)) lignes.push([k.nom, t.rang, nom.get(t.membre_id) ?? '', dateCsv(t.date_prevue), dateCsv(t.date_remise), t.montant_remis ?? '', t.statut === 'servie' ? 'Servie' : 'À venir']);
      }
      return { fichier: 'classement', colonnes: ['Caisse', 'Rang', 'Bénéficiaire', 'Date prévue', 'Date de remise', `Montant remis (${a.devise})`, 'Statut'], lignes };
    },
  },
  {
    id: 'epargne', titre: 'Épargne par membre',
    async charger(c, a, caisses) {
      const lignes: unknown[][] = [];
      for (const k of caisses.filter((x) => x.type === 'epargne')) {
        for (const e of await epargneMembres(c, a.id, k.id)) lignes.push([k.nom, e.nom, e.verse, e.retire, e.solde, e.interets]);
      }
      return { fichier: 'epargne', colonnes: ['Caisse', 'Membre', `Versé (${a.devise})`, `Retiré (${a.devise})`, `Solde (${a.devise})`, `Intérêts cumulés (${a.devise})`], lignes };
    },
  },
  {
    id: 'seances', titre: 'Rapports de séances',
    async charger(c, a) {
      const [resume, plein] = await Promise.all([listerSeances(c, a.id), c.from('seances').select('*').eq('association_id', a.id).order('date', { ascending: false })]);
      if (plein.error) throw traduire(plein.error);
      const par = new Map(resume.map((x) => [x.seance_id, x]));
      type S = { id: string; date: string; lieu: string | null; presidee_par: string | null; redige_par: string | null; ordre_du_jour: string | null; deroulement: string | null; decisions: string | null; divers: string | null; prochaine_seance: string | null };
      return {
        fichier: 'rapports-seances', colonnes: ['Date', 'Lieu', 'Présidée par', 'Rédigé par', 'Présentes', 'Membres pointées', `Collecté (${a.devise})`, 'Ordre du jour', 'Déroulement', 'Décisions', 'Divers', 'Prochaine séance'],
        lignes: (plein.data as S[]).map((s) => [dateCsv(s.date), s.lieu, s.presidee_par, s.redige_par, par.get(s.id)?.nb_presentes ?? 0, par.get(s.id)?.nb_pointes ?? 0, par.get(s.id)?.collecte ?? 0, s.ordre_du_jour, s.deroulement, s.decisions, s.divers, s.prochaine_seance]),
      };
    },
  },
  {
    id: 'activites', titre: 'Activités',
    async charger(c, a) {
      const l = await listerActivites(c, a.id);
      return { fichier: 'activites', colonnes: ['Titre', 'Date', 'Lieu', 'Responsable', `Budget (${a.devise})`, 'Statut', 'Notes'], lignes: l.map((x) => [x.titre, dateCsv(x.date), x.lieu, x.responsable, x.budget, LIBELLES_ACTIVITE[x.statut], x.notes]) };
    },
  },
  {
    id: 'projets', titre: 'Projets',
    async charger(c, a) {
      const l = await listerProjets(c, a.id);
      return { fichier: 'projets', colonnes: ['Titre', 'Objectif', 'Responsable', `Budget (${a.devise})`, 'Échéance', 'Avancement (%)', 'Statut'], lignes: l.map((x) => [x.titre, x.objectif, x.responsable, x.budget, dateCsv(x.echeance), x.avancement, LIBELLES_PROJET[x.statut]]) };
    },
  },
  {
    id: 'demarches', titre: 'Démarches administratives',
    async charger(c, a) {
      const l = await listerEtapes(c, a.id);
      return { fichier: 'demarches', colonnes: ['Dossier', 'Ordre', 'Étape', 'Échéance', 'Faite', 'Notes'], lignes: l.map((x) => [x.dossier, x.ordre, x.titre, dateCsv(x.echeance), oui(x.fait), x.notes]) };
    },
  },
];

/** Nom de fichier : « graines-davenir_membres_2026-12-28.csv » */
export const nomFichier = (slug: string, base: string, ext: string, date = new Date()) => `${slug}_${base}_${date.toISOString().slice(0, 10)}.${ext}`;
