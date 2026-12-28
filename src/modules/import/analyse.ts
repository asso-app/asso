/** Analyse d'une grille importée : colonnes reconnues, valeurs lues, doublons, erreurs ligne par ligne. Aucune écriture ici. */

export const sansAccents = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const mots = (s: string) => sansAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
/** Clé de comparaison d'un nom : sans accents ni majuscules, mots triés (« Ngo Marie » = « marie NGO »). */
export const cleNom = (s: string) => mots(s).sort().join(' ');
export const chiffres = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

// ---------------------------------------------------------------- valeurs
/** « 25 000 », « 25000 F », « 25.000 », « 25 000,00 » → 25000 ; décimales, négatifs, texte → null. */
export function lireMontant(brut: string): number | null {
  const s = brut.replace(/[\s\u00a0\u202f]/g, '').replace(/(fcfa|xaf|xof|cfa|f|€)$/i, '');
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));
  const m = s.match(/^(\d+|\d{1,3}([.,]\d{3})+)[.,]0{1,2}$/);
  return m ? Number(m[1].replace(/[.,]/g, '')) : null;
}

/** 14/03/2026, 14-03-26, 14.03.2026, 2026-03-14, ou numéro de série Excel → AAAA-MM-JJ (ou null). */
export function lireDate(brut: string): string | null {
  const s = brut.trim(); let a: number, m: number, j: number;
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (r) { a = +r[1]; m = +r[2]; j = +r[3]; }
  else if ((r = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})$/))) { j = +r[1]; m = +r[2]; a = r[3].length === 2 ? (+r[3] <= 69 ? 2000 : 1900) + +r[3] : +r[3]; }
  else if (/^\d{5}$/.test(s) && +s > 20000 && +s < 80000) return new Date(Date.UTC(1899, 11, 30) + +s * 86_400_000).toISOString().slice(0, 10);
  else return null;
  const d = new Date(Date.UTC(a, m - 1, j));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== j || a < 1990 || a > 2100) return null;
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- colonnes
export interface ChampDef { cle: string; libelle: string; requis: boolean; synonymes: string[] }
export type Correspondance = Record<string, number | null>;

const motsDe = (s: string) => new Set(mots(s));
/** Associe chaque champ à la colonne dont l'en-tête lui ressemble le plus (nom exact d'abord, puis mots contenus). */
export function detecterColonnes(entetes: string[], champs: ChampDef[]): Correspondance {
  const res: Correspondance = Object.fromEntries(champs.map((c) => [c.cle, null]));
  const pris = new Set<number>();
  const norm = entetes.map((e) => mots(e).join(' '));
  for (const c of champs) {
    const i = norm.findIndex((e, k) => !pris.has(k) && e !== '' && c.synonymes.some((s) => mots(s).join(' ') === e));
    if (i >= 0) { res[c.cle] = i; pris.add(i); }
  }
  for (const c of champs) {
    if (res[c.cle] !== null) continue;
    const i = entetes.findIndex((e, k) => { if (pris.has(k)) return false; const m = motsDe(e); return c.synonymes.some((s) => { const t = mots(s); return t.length > 0 && t.every((x) => m.has(x)); }); });
    if (i >= 0) { res[c.cle] = i; pris.add(i); }
  }
  return res;
}

export const CHAMPS_MEMBRES: ChampDef[] = [
  { cle: 'nom', libelle: 'Nom', requis: true, synonymes: ['nom', 'noms', 'nom et prenom', 'nom et prenoms', 'nom prenom', 'nom complet', 'membre', 'membres', 'nom du membre', 'adherente', 'adherent', 'name'] },
  { cle: 'prenom', libelle: 'Prénom', requis: false, synonymes: ['prenom', 'prenoms', 'first name'] },
  { cle: 'telephone', libelle: 'Téléphone', requis: false, synonymes: ['telephone', 'tel', 'numero', 'numero de telephone', 'phone', 'portable', 'mobile', 'contact', 'whatsapp', 'gsm'] },
  { cle: 'qualite', libelle: 'Qualité', requis: false, synonymes: ['qualite', 'statut', 'fonction', 'categorie'] },
  { cle: 'date_adhesion', libelle: "Date d'adhésion", requis: false, synonymes: ['date adhesion', 'date d adhesion', 'adhesion', 'date inscription', 'date d inscription', 'inscrite le', 'entree'] },
];
export const CHAMPS_VERSEMENTS: ChampDef[] = [
  { cle: 'date', libelle: 'Date', requis: true, synonymes: ['date', 'jour', 'date versement', 'date du versement', 'date de paiement', 'le'] },
  { cle: 'nom', libelle: 'Membre (nom)', requis: true, synonymes: ['nom', 'noms', 'nom et prenom', 'nom prenom', 'membre', 'membres', 'nom du membre', 'adherente', 'cotisante', 'name'] },
  { cle: 'prenom', libelle: 'Prénom', requis: false, synonymes: ['prenom', 'prenoms', 'first name'] },
  { cle: 'caisse', libelle: 'Caisse', requis: false, synonymes: ['caisse', 'rubrique', 'type', 'objet', 'nature', 'cotisation'] },
  { cle: 'montant', libelle: 'Montant', requis: true, synonymes: ['montant', 'somme', 'versement', 'verse', 'cotise', 'amount', 'valeur'] },
  { cle: 'libelle', libelle: 'Libellé (facultatif)', requis: false, synonymes: ['libelle', 'motif', 'observation', 'observations', 'commentaire', 'note', 'remarque'] },
];

const cellule = (ligne: string[], i: number | null | undefined) => (i === null || i === undefined ? '' : (ligne[i] ?? '').trim());
const nomComplet = (ligne: string[], m: Correspondance) => [cellule(ligne, m.prenom), cellule(ligne, m.nom)].filter(Boolean).join(' ');
const vide = (l: string[]) => l.every((c) => c === '');

export type Statut = 'ok' | 'doublon' | 'erreur';
export interface LigneAnalysee<T> { ligne: number; statut: Statut; message: string | null; donnees: T | null; brut: string[] }
export interface Resume { ok: number; doublons: number; erreurs: number }
export const resumer = (l: LigneAnalysee<unknown>[]): Resume => ({ ok: l.filter((x) => x.statut === 'ok').length, doublons: l.filter((x) => x.statut === 'doublon').length, erreurs: l.filter((x) => x.statut === 'erreur').length });

// ---------------------------------------------------------------- membres
export interface MembreImporte { nom: string; telephone: string | null; qualite: string | null; date_adhesion: string | null }
export interface ContexteMembres { existants: { nom: string; telephone: string | null }[]; qualites: string[] }

export function analyserMembres(grille: string[][], m: Correspondance, ctx: ContexteMembres): LigneAnalysee<MembreImporte>[] {
  const noms = new Map(ctx.existants.map((e) => [cleNom(e.nom), e.nom]));
  const tels = new Map(ctx.existants.filter((e) => chiffres(e.telephone).length >= 8).map((e) => [chiffres(e.telephone), e.nom]));
  const out: LigneAnalysee<MembreImporte>[] = [];
  grille.slice(1).forEach((brut, k) => {
    if (vide(brut)) return;
    const ligne = k + 2;
    const fin = (statut: Statut, message: string | null, donnees: MembreImporte | null) => out.push({ ligne, statut, message, donnees, brut });
    const nom = nomComplet(brut, m).replace(/\s+/g, ' ');
    if (!nom) return fin('erreur', 'Nom manquant.', null);
    if (nom.length > 120) return fin('erreur', 'Nom trop long.', null);
    const tel = cellule(brut, m.telephone) || null;
    const dBrut = cellule(brut, m.date_adhesion);
    const date = dBrut ? lireDate(dBrut) : null;
    if (dBrut && !date) return fin('erreur', `Date d'adhésion illisible : « ${dBrut} » (jour/mois/année attendu).`, null);
    const qBrut = cellule(brut, m.qualite);
    const qualite = qBrut ? (ctx.qualites.find((q) => cleNom(q) === cleNom(qBrut)) ?? qBrut) : null;
    const donnees = { nom, telephone: tel, qualite, date_adhesion: date };
    const cle = cleNom(nom), t = chiffres(tel);
    if (noms.has(cle)) return fin('doublon', `Déjà dans la liste : ${noms.get(cle)}.`, donnees);
    if (t.length >= 8 && tels.has(t)) return fin('doublon', `Ce numéro est déjà celui de ${tels.get(t)}.`, donnees);
    noms.set(cle, nom); if (t.length >= 8) tels.set(t, nom);   // un 2e exemplaire dans le fichier est un doublon du 1er
    fin('ok', null, donnees);
  });
  return out;
}

// ---------------------------------------------------------------- versements
export interface VersementImporte { date: string; membre_id: string; caisse_id: string; montant: number; libelle: string | null }
export interface ContexteVersements {
  membres: { id: string; nom: string; active: boolean }[];
  caisses: { id: string; nom: string }[];                    // caisses ouvertes qui acceptent des versements (ni amendes ni clôturées)
  caisseParDefaut: string | null;
  derniereCloture: string | null;                            // dernier jour clôturé : aucune écriture à cette date ou avant
  existants: { date: string; membre_id: string | null; caisse_id: string; montant: number }[];
}
const cleOp = (d: string, m: string | null, c: string, n: number) => `${d}|${m}|${c}|${n}`;

export function analyserVersements(grille: string[][], m: Correspondance, ctx: ContexteVersements, aujourdHui: string): LigneAnalysee<VersementImporte>[] {
  const parNom = new Map<string, typeof ctx.membres>();
  for (const x of ctx.membres) parNom.set(cleNom(x.nom), [...(parNom.get(cleNom(x.nom)) ?? []), x]);
  const parCaisse = new Map(ctx.caisses.map((c) => [cleNom(c.nom), c]));
  const restants = new Map<string, number>();                // déjà enregistrés : chaque ligne du fichier en « consomme » un
  for (const e of ctx.existants) { const k = cleOp(e.date, e.membre_id, e.caisse_id, e.montant); restants.set(k, (restants.get(k) ?? 0) + 1); }
  const out: LigneAnalysee<VersementImporte>[] = [];
  grille.slice(1).forEach((brut, k) => {
    if (vide(brut)) return;
    const ligne = k + 2;
    const fin = (statut: Statut, message: string | null, donnees: VersementImporte | null = null) => out.push({ ligne, statut, message, donnees, brut });
    const dBrut = cellule(brut, m.date), date = dBrut ? lireDate(dBrut) : null;
    if (!dBrut) return fin('erreur', 'Date manquante.');
    if (!date) return fin('erreur', `Date illisible : « ${dBrut} » (jour/mois/année attendu).`);
    if (date > aujourdHui) return fin('erreur', `Date dans le futur : ${dBrut}.`);
    if (ctx.derniereCloture && date <= ctx.derniereCloture) return fin('erreur', "Cette date appartient à un exercice déjà clôturé : aucune écriture n'est possible.");
    const nom = nomComplet(brut, m);
    if (!nom) return fin('erreur', 'Nom du membre manquant.');
    const trouves = parNom.get(cleNom(nom)) ?? [];
    if (trouves.length === 0) return fin('erreur', `Membre introuvable : « ${nom} ». Ajoutez-la d'abord, ou corrigez l'orthographe.`);
    if (trouves.length > 1) return fin('erreur', `Plusieurs membres s'appellent « ${nom} » : précisez avec le prénom.`);
    const caBrut = cellule(brut, m.caisse);
    const caisse = caBrut ? parCaisse.get(cleNom(caBrut)) : ctx.caisses.find((c) => c.id === ctx.caisseParDefaut);
    if (!caisse) return fin('erreur', caBrut ? `Caisse inconnue ou fermée : « ${caBrut} ».` : 'Aucune caisse indiquée (choisissez une caisse par défaut).');
    const mBrut = cellule(brut, m.montant);
    if (!mBrut) return fin('erreur', 'Montant manquant.');
    const montant = lireMontant(mBrut);
    if (montant === null || montant <= 0) return fin('erreur', `Montant illisible : « ${mBrut} » (nombre entier positif attendu).`);
    if (montant > 100_000_000) return fin('erreur', `Montant trop grand : « ${mBrut} ».`);
    const donnees: VersementImporte = { date, membre_id: trouves[0].id, caisse_id: caisse.id, montant, libelle: cellule(brut, m.libelle) || null };
    const cle = cleOp(date, donnees.membre_id, donnees.caisse_id, montant);
    if ((restants.get(cle) ?? 0) > 0) { restants.set(cle, restants.get(cle)! - 1); return fin('doublon', 'Déjà enregistré (même date, membre, caisse et montant).', donnees); }
    fin('ok', null, donnees);
  });
  return out;
}

/** Lignes à envoyer à la base. */
export const aImporter = <T,>(l: LigneAnalysee<T>[]) => l.filter((x) => x.statut === 'ok' && x.donnees).map((x) => x.donnees as T);
