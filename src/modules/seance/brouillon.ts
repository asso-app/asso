import { occurrences, type Sources } from '../calendrier/agenda';
import { ajouterJours, dateComplete, heureFr } from '../calendrier/dates';
import type { FinancesSeance, StatutPresence } from './api';

export interface EntreeBrouillon {
  date: string; lieu: string; presideePar: string;
  devise: string; format: (n: number) => string;
  presences: { nom: string; statut: StatutPresence }[];
  finances: FinancesSeance | null;
  sources: Sources;
  amendes: { nom: string; reste: number }[];                          // amendes encore à payer
  precedent: { date: string; decisions: string | null } | null;       // dernier rapport avant cette séance
  bureau: { nom: string; role_bureau: string | null }[];
}
export interface Brouillon { presidee_par: string | null; redige_par: string | null; ordre_du_jour: string; deroulement: string; prochaine_seance: string | null }

const liste = (l: string[]) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}`);
const pluriel = (n: number, un: string, plu = un + 's') => `${n} ${n > 1 ? plu : un}`;
const abrege = (l: string[], max: number) => (l.length > max ? [...l.slice(0, max), `${l.length - max} autre${l.length - max > 1 ? 's' : ''}`] : l);

/** Première membre du bureau dont la fonction correspond (« Vice-présidente » n'est pas « Présidente »). */
export function trouverFonction(bureau: EntreeBrouillon['bureau'], re: RegExp, exclure = /vice|adjoint/i): string | null {
  return bureau.find((b) => b.role_bureau && re.test(b.role_bureau) && !exclure.test(b.role_bureau))?.nom ?? null;
}

/** Prochaine séance ou réunion du calendrier strictement après `date`. */
export function prochaineSeance(s: Sources, date: string): string | null {
  const l = s.evenements.filter((e) => e.genre === 'seance' || e.genre === 'reunion')
    .flatMap((e) => occurrences(e, ajouterJours(date, 1), ajouterJours(date, 400)).map((d) => ({ d, e })))
    .sort((a, b) => a.d.localeCompare(b.d) || (a.e.heure ?? '').localeCompare(b.e.heure ?? ''));
  const p = l[0]; if (!p) return null;
  return [dateComplete(p.d) + (p.e.heure ? ` à ${heureFr(p.e.heure)}` : ''), p.e.lieu].filter(Boolean).join(', ');
}

/**
 * Brouillon de compte rendu construit UNIQUEMENT à partir de ce que l'appli sait déjà (présences cochées, versements du jour,
 * retards, démarches, calendrier). Rien n'est inventé : les discussions et les décisions restent à écrire par la secrétaire.
 */
export function brouillonCompteRendu(e: EntreeBrouillon): Brouillon {
  const f = e.format, { sources: s, finances: fin } = e;
  const presentes = e.presences.filter((p) => p.statut === 'presente'), excusees = e.presences.filter((p) => p.statut === 'excusee'), absentes = e.presences.filter((p) => p.statut === 'absente');
  const enRetard = s.emprunts.filter((x) => x.statut === 'en_cours' && x.date_limite < e.date);
  const demarches = s.etapes.filter((x) => !x.fait).sort((a, b) => (a.echeance ?? '9999').localeCompare(b.echeance ?? '9999'));
  const horizon = ajouterJours(e.date, 45);
  const avenir = [
    ...s.projets.filter((x) => x.statut !== 'termine' && x.echeance && x.echeance >= e.date && x.echeance <= horizon).map((x) => ({ d: x.echeance as string, t: `projet « ${x.titre} »` })),
    ...s.activites.filter((x) => x.date && x.date >= e.date && x.date <= horizon && (x.statut === 'a_planifier' || x.statut === 'en_preparation')).map((x) => ({ d: x.date as string, t: x.titre })),
  ].sort((a, b) => a.d.localeCompare(b.d));
  const prochainTour = s.tours.filter((t) => t.statut === 'a_venir').sort((a, b) => a.rang - b.rang)[0];
  const montantAmendes = e.amendes.reduce((t, a) => t + a.reste, 0);

  // ---- Ordre du jour
  const pts: string[] = ['Ouverture de la séance et mot de la présidence'];
  if (e.precedent) pts.push(`Lecture et adoption du compte rendu de la séance du ${dateComplete(e.precedent.date)}`);
  if (e.precedent?.decisions?.trim()) pts.push('Suivi des décisions de la séance précédente');
  pts.push('Cotisations et situation des caisses');
  if (fin?.remise) pts.push(`Remise de la tontine à ${fin.remise.nom}`);
  else if (prochainTour) pts.push(`Tontine : prochaine bénéficiaire, ${prochainTour.nom} (rang ${prochainTour.rang})`);
  if (enRetard.length) pts.push(`Remboursements d'emprunt en retard : ${liste(abrege(enRetard.map((x) => `${x.nom} (${f(x.reste)})`), 4))}`);
  if (e.amendes.length) pts.push(`Amendes à régler : ${pluriel(e.amendes.length, 'amende')}, ${f(montantAmendes)} au total`);
  if (demarches.length) pts.push(`Démarches administratives en cours : ${liste(abrege(demarches.map((x) => x.titre), 3))}`);
  if (avenir.length) pts.push(`Projets et activités à venir : ${liste(abrege(avenir.map((x) => x.t), 3))}`);
  pts.push('Divers', 'Date de la prochaine séance');

  // ---- Déroulement
  const para: string[] = [];
  const ou = e.lieu.trim() ? ` à ${e.lieu.trim()}` : '';
  const sous = e.presideePar.trim() ? ` sous la présidence de ${e.presideePar.trim()}` : '';
  let ouverture = `La séance du ${dateComplete(e.date)} s'est tenue${ou}${sous}.`;
  if (e.presences.length) {
    ouverture += ` ${pluriel(presentes.length, 'membre présente', 'membres présentes')} sur ${e.presences.length}`;
    ouverture += excusees.length ? `, ${pluriel(excusees.length, 'excusée')} (${liste(abrege(excusees.map((x) => x.nom), 6))})` : '';
    ouverture += absentes.length && absentes.length <= 8 ? `. Absentes : ${liste(absentes.map((x) => x.nom))}.` : absentes.length ? `, ${pluriel(absentes.length, 'absente')}.` : '.';
  }
  para.push(ouverture);
  if (fin && fin.total_collecte > 0) para.push(`Cotisations : ${fin.collecte.filter((c) => c.total > 0).map((c) => `${c.nom} ${f(c.total)}`).join(' ; ')}. Total collecté : ${f(fin.total_collecte)}.`);
  else if (fin) para.push("Aucun versement n'a été enregistré ce jour-là.");
  if (fin?.remise) para.push(`La tontine (rang ${fin.remise.rang}) a été remise à ${fin.remise.nom} : ${f(fin.remise.montant)}.`);
  if (fin && fin.sorties.length) para.push(`Dépenses : ${fin.sorties.map((x) => `${x.libelle || x.caisse} (${f(x.montant)})`).join(' ; ')}. Total : ${f(fin.total_sorties)}.`);
  if (enRetard.length) para.push(`Remboursements en retard rappelés : ${liste(abrege(enRetard.map((x) => `${x.nom}, reste ${f(x.reste)}`), 4))}.`);
  para.push('Points discutés :\n- ');

  return {
    presidee_par: trouverFonction(e.bureau, /pr[ée]sident/i),
    redige_par: trouverFonction(e.bureau, /secr[ée]taire/i),
    ordre_du_jour: pts.map((p, i) => `${i + 1}. ${p}`).join('\n'),
    deroulement: para.join('\n\n'),
    prochaine_seance: prochaineSeance(s, e.date),
  };
}

/** Ajoute une ligne numérotée à la suite d'une liste (« 1. … », « 2. … ») : pratique pour noter les décisions une à une. */
export function ajouterNumero(texte: string): string {
  const lignes = texte.replace(/\s+$/, '').split('\n').filter((l) => l.trim());
  const derniere = lignes[lignes.length - 1] ?? '';
  if (/^\d+\.$/.test(derniere)) return lignes.join('\n') + ' ';      // la dernière décision est encore vide : on n'en ouvre pas une autre
  const dernier = lignes.map((l) => l.match(/^(\d+)\.(\s|$)/)?.[1]).filter(Boolean).map(Number).pop() ?? 0;
  return `${lignes.length ? lignes.join('\n') + '\n' : ''}${dernier + 1}. `;
}
