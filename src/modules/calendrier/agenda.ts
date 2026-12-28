import type { Activite, Etape, Projet } from '../vie/api';
import type { Emprunt } from '../tresorerie/api';
import { ajouterJours, depuisIso, joursDuMois, joursEntre, versIso } from './dates';

export type Repetition = 'aucune' | 'hebdo' | 'quinzaine' | 'mensuelle';
export type GenreEvenement = 'seance' | 'reunion' | 'activite' | 'autre';
export interface Evenement {
  id: string; titre: string; genre: GenreEvenement; date: string; heure: string | null; lieu: string | null; note: string | null;
  repetition: Repetition; fin_repetition: string | null; exceptions: string[];
}
export type Categorie = GenreEvenement | 'tour' | 'emprunt' | 'projet' | 'demarche' | 'exercice' | 'objectif' | 'mandat';

export interface ItemAgenda {
  cle: string;                  // identifiant stable (calendrier .ics, listes React)
  date: string; heure: string | null;
  titre: string; detail: string | null; categorie: Categorie;
  retard: boolean;              // échéance dépassée et pas encore faite
  evenementId?: string; serie?: boolean;
  lieu?: string | null;
}

/** Dates d'un rendez-vous entre `de` et `a` (inclus), séries comprises, sans les dates écartées. */
export function occurrences(e: Pick<Evenement, 'date' | 'repetition' | 'fin_repetition' | 'exceptions'>, de: string, a: string): string[] {
  const fin = e.fin_repetition && e.fin_repetition < a ? e.fin_repetition : a;
  const gardees = (liste: string[]) => liste.filter((d) => d >= de && d <= fin && !e.exceptions.includes(d));
  if (e.repetition === 'aucune') return gardees([e.date]);
  const sortie: string[] = [];
  if (e.repetition === 'mensuelle') {
    const debut = depuisIso(e.date); const jour = debut.getUTCDate();
    for (let k = 0; k < 600; k++) {
      const m = debut.getUTCMonth() + k; const an = debut.getUTCFullYear() + Math.floor(m / 12); const m0 = ((m % 12) + 12) % 12;
      const d = versIso(new Date(Date.UTC(an, m0, Math.min(jour, joursDuMois(an, m0)))));   // 31 janvier → 28 février
      if (d > fin) break;
      sortie.push(d);
    }
  } else {
    const pas = e.repetition === 'hebdo' ? 7 : 14;
    const premier = Math.max(0, Math.ceil(joursEntre(e.date, de) / pas));
    for (let k = premier; k < premier + 600; k++) { const d = ajouterJours(e.date, k * pas); if (d > fin) break; sortie.push(d); }
  }
  return gardees(sortie);
}

export interface Sources {
  evenements: Evenement[];
  tours: { rang: number; nom: string; date_prevue: string | null; statut: string; caisse: string }[];
  emprunts: Pick<Emprunt, 'id' | 'nom' | 'reste' | 'date_limite' | 'statut'>[];
  projets: Pick<Projet, 'id' | 'titre' | 'echeance' | 'statut'>[];
  activites: Pick<Activite, 'id' | 'titre' | 'date' | 'lieu' | 'statut'>[];
  etapes: Pick<Etape, 'id' | 'titre' | 'dossier' | 'echeance' | 'fait'>[];
  exercice: { numero: number; date_fin_prevue: string } | null;
  objectifs: { id: string; nom: string; objectif: number; objectif_date: string | null; solde: number }[];
  /** Fin prévue du mandat du bureau (null si non renseignée). */
  mandat: { fin: string } | null;
}
export const SOURCES_VIDES: Sources = { evenements: [], tours: [], emprunts: [], projets: [], activites: [], etapes: [], exercice: null, objectifs: [], mandat: null };

/**
 * Tout ce qui est daté dans l'association, de la plus proche à la plus lointaine.
 * - À venir : de aujourd'hui jusqu'à `horizon` jours.
 * - En retard : seulement ce qui reste à faire (emprunt non remboursé, étape non faite, projet non terminé…) ; les rendez-vous passés disparaissent.
 */
export function construireAgenda(s: Sources, auJour: string, horizon = 120, formatMontant: (n: number) => string = String): ItemAgenda[] {
  const fin = ajouterJours(auJour, horizon);
  const out: ItemAgenda[] = [];
  const ajoute = (i: Omit<ItemAgenda, 'retard'> & { retard?: boolean }, aFaire = false) => {
    if (i.date >= auJour && i.date <= fin) out.push({ retard: false, ...i });
    else if (aFaire && i.date < auJour) out.push({ retard: true, ...i });
  };
  for (const e of s.evenements) {
    for (const d of occurrences(e, auJour, fin)) {
      ajoute({ cle: `ev:${e.id}:${d}`, date: d, heure: e.heure, titre: e.titre, detail: [e.lieu, e.note].filter(Boolean).join(' · ') || null, categorie: e.genre, evenementId: e.id, serie: e.repetition !== 'aucune', lieu: e.lieu });
    }
  }
  for (const t of s.tours) if (t.date_prevue && t.statut === 'a_venir') ajoute({ cle: `tour:${t.caisse}:${t.rang}`, date: t.date_prevue, heure: null, titre: `Remise de la tontine : ${t.nom}`, detail: `Rang ${t.rang} · ${t.caisse}`, categorie: 'tour' }, true);
  for (const e of s.emprunts) if (e.statut === 'en_cours') ajoute({ cle: `emprunt:${e.id}`, date: e.date_limite, heure: null, titre: `Fin de remboursement : ${e.nom}`, detail: `Reste ${formatMontant(e.reste)}`, categorie: 'emprunt' }, true);
  for (const p of s.projets) if (p.echeance && p.statut !== 'termine') ajoute({ cle: `projet:${p.id}`, date: p.echeance, heure: null, titre: `Échéance du projet « ${p.titre} »`, detail: null, categorie: 'projet' }, true);
  for (const a of s.activites) if (a.date && (a.statut === 'a_planifier' || a.statut === 'en_preparation')) ajoute({ cle: `activite:${a.id}`, date: a.date, heure: null, titre: a.titre, detail: a.lieu, categorie: 'activite', lieu: a.lieu }, true);
  for (const e of s.etapes) if (e.echeance && !e.fait) ajoute({ cle: `demarche:${e.id}`, date: e.echeance, heure: null, titre: e.titre, detail: e.dossier ? `Démarche · ${e.dossier}` : 'Démarche administrative', categorie: 'demarche' }, true);
  if (s.exercice) ajoute({ cle: `exercice:${s.exercice.numero}`, date: s.exercice.date_fin_prevue, heure: null, titre: `Fin prévue de l'exercice n° ${s.exercice.numero}`, detail: 'Penser à la clôture avec le bureau', categorie: 'exercice' }, true);
  for (const o of s.objectifs) if (o.objectif_date && o.solde < o.objectif) ajoute({ cle: `objectif:${o.id}`, date: o.objectif_date, heure: null, titre: `Objectif de « ${o.nom} »`, detail: `Il manque ${formatMontant(o.objectif - o.solde)}`, categorie: 'objectif' }, true);
  if (s.mandat) ajoute({ cle: `mandat:${s.mandat.fin}`, date: s.mandat.fin, heure: null, titre: 'Fin du mandat du bureau', detail: 'Prévoir l\'assemblée et la passation de bureau', categorie: 'mandat' }, true);
  return out.sort((a, b) => (a.retard !== b.retard ? (a.retard ? -1 : 1) : a.date.localeCompare(b.date) || (a.heure ?? '').localeCompare(b.heure ?? '') || a.titre.localeCompare(b.titre, 'fr')));
}

/** À mettre en avant : en retard, ou dans les `jours` prochains jours. */
/** La fin du mandat est annoncée plus tôt (60 jours) : une assemblée se prépare. */
export const rappelsProches = (items: ItemAgenda[], auJour: string, jours = 7) =>
  items.filter((i) => i.retard || joursEntre(auJour, i.date) <= (i.categorie === 'mandat' ? Math.max(jours, 60) : jours));

export const LIBELLE_CATEGORIE: Record<Categorie, string> = {
  seance: 'Séance', reunion: 'Réunion', activite: 'Activité', autre: 'Rendez-vous', tour: 'Tontine', emprunt: 'Emprunt', projet: 'Projet', demarche: 'Démarche', exercice: 'Exercice', objectif: 'Objectif', mandat: 'Bureau',
};
