// Logique pure de la passation de bureau : lignes du formulaire, vérifications, résumé, durée du mandat.
// (Les mêmes règles sont appliquées côté base par passer_bureau() ; ici on les montre avant d'envoyer.)
import { joursDuMois, joursEntre, versIso } from '../calendrier/dates';

export interface MembreBureau { id: string; nom: string; role_bureau: string | null; acces_bureau: boolean; active: boolean }
/** Une ligne du formulaire : une fonction et la personne qui la tient (vide = poste vacant). */
export interface LigneBureau { fonction: string; membreId: string; acces: boolean }
export interface Affectation { membre_id: string; fonction: string; acces_bureau: boolean }

/** Fonctions qui peuvent être tenues par plusieurs personnes (même règle que la base). */
export const FONCTION_PARTAGEABLE = /^(commissaire|conseill|membre|assesseur|charg)/i;
const normaliser = (s: string) => s.trim().toLowerCase();

/** Lignes de départ : une par fonction de l'association (avec sa titulaire actuelle), puis les fonctions hors liste et les accès sans fonction. */
export function lignesInitiales(roles: string[], membres: MembreBureau[]): LigneBureau[] {
  const actives = membres.filter((m) => m.active);
  const lignes: LigneBureau[] = [];
  const dejaPris = new Set<string>();
  const titulaires = (fonction: string) => actives.filter((m) => m.role_bureau && normaliser(m.role_bureau) === normaliser(fonction));
  for (const r of [...new Set(roles.map((x) => x.trim()).filter(Boolean))]) {
    const ts = titulaires(r);
    if (ts.length === 0) { lignes.push({ fonction: r, membreId: '', acces: true }); continue; }
    // plusieurs titulaires (fonction partageable) : une ligne chacune
    ts.forEach((t) => { dejaPris.add(t.id); lignes.push({ fonction: r, membreId: t.id, acces: t.acces_bureau }); });
  }
  for (const m of actives) {
    if (dejaPris.has(m.id)) continue;
    if (m.role_bureau?.trim()) lignes.push({ fonction: m.role_bureau.trim(), membreId: m.id, acces: m.acces_bureau });
    else if (m.acces_bureau) lignes.push({ fonction: 'Membre du bureau', membreId: m.id, acces: true });
  }
  return lignes;
}

export interface Verification { erreurs: string[]; avertissements: string[] }

const EST_PRESIDENCE = /pr[ée]sident/i;
const EST_VICE = /vice|adjoint/i;
const aLaFonction = (lignes: LigneBureau[], re: RegExp) => lignes.some((l) => l.membreId && re.test(l.fonction) && !EST_VICE.test(l.fonction));

export function verifierPassation(lignes: LigneBureau[], membres: MembreBureau[]): Verification {
  const erreurs: string[] = [];
  const avertissements: string[] = [];
  const nom = (id: string) => membres.find((m) => m.id === id)?.nom ?? '—';
  const choisies = lignes.filter((l) => l.membreId);
  const vus = new Set<string>();
  for (const l of choisies) {
    if (vus.has(l.membreId)) { const msg = `${nom(l.membreId)} a deux fonctions : une personne n'en a qu'une.`; if (!erreurs.includes(msg)) erreurs.push(msg); }
    vus.add(l.membreId);
    if (!l.fonction.trim()) erreurs.push(`${nom(l.membreId)} n'a pas de fonction.`);
    else if (l.fonction.trim().length > 60) erreurs.push(`La fonction « ${l.fonction.trim().slice(0, 20)}… » est trop longue (60 caractères au plus).`);
  }
  const parFonction = new Map<string, number>();
  for (const l of choisies) { const k = normaliser(l.fonction); if (k && !FONCTION_PARTAGEABLE.test(k)) parFonction.set(k, (parFonction.get(k) ?? 0) + 1); }
  for (const [k, n] of parFonction) if (n > 1) { const f = choisies.find((l) => normaliser(l.fonction) === k)!.fonction.trim(); erreurs.push(`La fonction « ${f} » est donnée à ${n} personnes.`); }

  if (choisies.length === 0) avertissements.push("Personne n'est dans le bureau : plus aucun membre n'aura l'accès « bureau ».");
  else {
    if (!aLaFonction(choisies, EST_PRESIDENCE)) avertissements.push("Aucune présidente ni président n'est désigné : c'est lui ou elle qui confirme habituellement les clôtures.");
    if (!aLaFonction(choisies, /tr[ée]sori/i)) avertissements.push("Aucune trésorière n'est désignée.");
    if (!aLaFonction(choisies, /secr[ée]taire/i)) avertissements.push("Aucune secrétaire n'est désignée.");
    if (!choisies.some((l) => l.acces)) avertissements.push("Personne n'aura l'accès « bureau » : la confirmation des clôtures sera impossible.");
  }
  return { erreurs, avertissements };
}

export const affectationsDe = (lignes: LigneBureau[]): Affectation[] =>
  lignes.filter((l) => l.membreId).map((l) => ({ membre_id: l.membreId, fonction: l.fonction.trim(), acces_bureau: l.acces }));

export interface ResumePassation {
  sortants: { nom: string; fonction: string | null }[];
  entrants: { nom: string; fonction: string }[];
  reconduits: { nom: string; fonction: string }[];
  /** Fonction gardée mais accès bureau changé (accordé ou retiré). */
  accesChange: { nom: string; accorde: boolean }[];
}

/** Ce qui va changer, en clair, avant de confirmer. */
export function resumerPassation(lignes: LigneBureau[], membres: MembreBureau[]): ResumePassation {
  const choisies = lignes.filter((l) => l.membreId);
  const dans = new Set(choisies.map((l) => l.membreId));
  const res: ResumePassation = { sortants: [], entrants: [], reconduits: [], accesChange: [] };
  for (const m of membres) {
    if (!m.active) continue;
    const avait = !!m.role_bureau?.trim() || m.acces_bureau;
    if (avait && !dans.has(m.id)) res.sortants.push({ nom: m.nom, fonction: m.role_bureau });
  }
  for (const l of choisies) {
    const m = membres.find((x) => x.id === l.membreId);
    if (!m) continue;
    const meme = !!m.role_bureau && normaliser(m.role_bureau) === normaliser(l.fonction);
    if (meme) {
      res.reconduits.push({ nom: m.nom, fonction: l.fonction.trim() });
      if (l.acces !== m.acces_bureau) res.accesChange.push({ nom: m.nom, accorde: l.acces });
    } else res.entrants.push({ nom: m.nom, fonction: l.fonction.trim() });
  }
  return res;
}

/** Fin d'un mandat qui commence le `debut` et dure `mois` mois (même calcul que la base : la veille du même jour, `mois` plus tard). */
export function finDeMandat(debut: string, mois: number): string {
  const [a, m, j] = debut.split('-').map(Number);
  const total = (m - 1) + mois;
  const an = a + Math.floor(total / 12), m0 = total % 12;
  const jour = Math.min(j, joursDuMois(an, m0));
  return versIso(new Date(Date.UTC(an, m0, jour - 1)));
}

export interface EtatMandat { etat: 'inconnu' | 'en_cours' | 'bientot' | 'termine'; jours: number | null }
/** « bientôt » = moins de 90 jours avant la fin. */
export function etatMandat(fin: string | null, auJour: string): EtatMandat {
  if (!fin) return { etat: 'inconnu', jours: null };
  const jours = joursEntre(auJour, fin);
  if (jours < 0) return { etat: 'termine', jours: -jours };
  return { etat: jours <= 90 ? 'bientot' : 'en_cours', jours };
}
