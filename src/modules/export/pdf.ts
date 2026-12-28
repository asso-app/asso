import type { jsPDF } from 'jspdf';
import { formaterMontant } from '../../lib/format';
import { LIBELLES_PRESENCE, tauxPresence, type FinancesSeance, type LignePresence, type Rapport } from '../seance/api';
import type { Amende, Emprunt, SyntheseEpargne } from '../tresorerie/api';
import { libelleRecu } from '../fiche/versements';

/** Ce qu'il faut de l'association pour habiller un PDF : nom, couleurs, logo (déjà converti en image). */
export interface EnteteAssociation { nom: string; sous_titre: string | null; devise: string; couleur_principale: string; couleur_accent: string; logo: string | null }

/** Les polices standard du PDF ne connaissent que le latin : on retire emojis et espaces fines, on garde les accents. */
export const propre = (s: string | null | undefined) =>
  (s ?? '').replace(/[\u202f\u2009\u2007]/g, ' ').replace(/[^\u0020-\u00FF\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u20AC\u0152\u0153\n]/g, '');

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const dateFr = (d: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('fr-FR') : '—');
const dateLongue = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** Télécharge le logo et le rend en image intégrable ; null si impossible (hors ligne, adresse refusée…). */
export async function logoEnImage(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!/^image\/(png|jpeg)$/.test(blob.type)) return null;
    return await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(typeof f.result === 'string' ? f.result : null); f.onerror = () => ok(null); f.readAsDataURL(blob); });
  } catch { return null; }
}

/** Mise en page simple : bandeau de couleur + logo, titres, lignes libellé/valeur, paragraphes, sauts de page, pied de page. */
class Feuille {
  y = 0;
  readonly marge = 16;
  readonly largeur = 210;
  constructor(readonly doc: jsPDF, readonly e: EnteteAssociation, readonly titre: string, readonly sousTitre: string) { this.entete(); }

  private entete() {
    const { doc, e } = this;
    doc.setFillColor(...rgb(e.couleur_principale)); doc.rect(0, 0, this.largeur, 30, 'F');
    doc.setFillColor(...rgb(e.couleur_accent)); doc.rect(0, 30, this.largeur, 1.5, 'F');
    let x = this.marge;
    if (e.logo) { try { doc.addImage(e.logo, e.logo.startsWith('data:image/png') ? 'PNG' : 'JPEG', x, 5, 20, 20); x += 25; } catch { /* logo illisible : on s'en passe */ } }
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
    doc.text(propre(e.nom), x, 14, { maxWidth: this.largeur - x - this.marge });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    if (e.sous_titre) doc.text(propre(e.sous_titre), x, 20, { maxWidth: this.largeur - x - this.marge });
    doc.setTextColor(0, 0, 0);
    this.y = 42;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...rgb(e.couleur_principale));
    doc.text(propre(this.titre), this.marge, this.y); this.y += 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90, 90, 90);
    doc.text(propre(this.sousTitre), this.marge, this.y); this.y += 8;
    doc.setTextColor(0, 0, 0);
  }
  private place(h: number) { if (this.y + h > 280) { this.doc.addPage(); this.y = 20; } }
  section(titre: string) {
    this.place(14); this.y += 3;
    this.doc.setFont('helvetica', 'bold'); this.doc.setFontSize(12); this.doc.setTextColor(...rgb(this.e.couleur_principale));
    this.doc.text(propre(titre), this.marge, this.y);
    this.doc.setDrawColor(...rgb(this.e.couleur_accent)); this.doc.setLineWidth(0.4); this.doc.line(this.marge, this.y + 1.5, this.largeur - this.marge, this.y + 1.5);
    this.doc.setTextColor(0, 0, 0); this.y += 7;
  }
  ligne(libelle: string, valeur: string, gras = false) {
    this.place(6);
    this.doc.setFontSize(10.5); this.doc.setFont('helvetica', 'normal'); this.doc.text(propre(libelle), this.marge, this.y, { maxWidth: 110 });
    this.doc.setFont('helvetica', gras ? 'bold' : 'normal'); this.doc.text(propre(valeur), this.largeur - this.marge, this.y, { align: 'right' });
    this.y += 5.5;
  }
  paragraphe(texte: string | null | undefined) {
    if (!texte || !texte.trim()) return;
    this.doc.setFont('helvetica', 'normal'); this.doc.setFontSize(10.5);
    for (const l of this.doc.splitTextToSize(propre(texte.trim()), this.largeur - 2 * this.marge) as string[]) { this.place(5.5); this.doc.text(l, this.marge, this.y); this.y += 5; }
    this.y += 2;
  }
  note(texte: string) {
    this.doc.setFont('helvetica', 'italic'); this.doc.setFontSize(9); this.doc.setTextColor(90, 90, 90);
    for (const l of this.doc.splitTextToSize(propre(texte), this.largeur - 2 * this.marge) as string[]) { this.place(5); this.doc.text(l, this.marge, this.y); this.y += 4.5; }
    this.doc.setTextColor(0, 0, 0); this.y += 1;
  }
  /** Cadres de signature alignés (une colonne par fonction). */
  signatures(fonctions: string[]) {
    this.place(38); this.y += 8;
    const l = (this.largeur - 2 * this.marge) / fonctions.length;
    this.doc.setFont('helvetica', 'normal'); this.doc.setFontSize(9.5); this.doc.setDrawColor(120, 120, 120); this.doc.setLineWidth(0.3);
    fonctions.forEach((f, i) => { const x = this.marge + i * l; this.doc.text(propre(f), x, this.y); this.doc.line(x, this.y + 22, x + l - 6, this.y + 22); });
    this.y += 28;
  }
  fin(): Blob {
    const n = this.doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      this.doc.setPage(i); this.doc.setFont('helvetica', 'normal'); this.doc.setFontSize(8); this.doc.setTextColor(120, 120, 120);
      this.doc.text(propre(`${this.e.nom} — édité le ${new Date().toLocaleDateString('fr-FR')}`), this.marge, 290);
      this.doc.text(`Page ${i}/${n}`, this.largeur - this.marge, 290, { align: 'right' });
    }
    return this.doc.output('blob');
  }
}

async function nouveauDoc(): Promise<jsPDF> {
  const { jsPDF: Pdf } = await import('jspdf');   // chargé à la demande : n'alourdit pas l'ouverture de l'appli
  return new Pdf({ unit: 'mm', format: 'a4' });
}

/** Rapport de séance : en-tête aux couleurs de l'association, présences, texte, finances du jour (montants repris tels quels). */
export async function pdfRapportSeance(e: EnteteAssociation, r: Rapport, presences: LignePresence[], fin: FinancesSeance | null): Promise<Blob> {
  const f = (n: number) => formaterMontant(n, e.devise);
  const p = new Feuille(await nouveauDoc(), e, 'Rapport de séance', `${dateLongue(r.date)}${r.lieu ? ' — ' + r.lieu : ''}`);
  if (r.presidee_par) p.ligne('Présidée par', r.presidee_par);
  if (r.redige_par) p.ligne('Rédigé par', r.redige_par);
  if (presences.length) {
    const presentes = presences.filter((x) => x.statut === 'presente').length;
    p.section(`Présences — ${presentes}/${presences.length} (${tauxPresence(presentes, presences.length)} %)`);
    for (const x of presences) p.ligne(x.nom, LIBELLES_PRESENCE[x.statut], x.statut === 'presente');
  }
  for (const [t, v] of [['Ordre du jour', r.ordre_du_jour], ['Déroulement de la séance', r.deroulement], ['Décisions et résolutions', r.decisions]] as const) {
    if (v && v.trim()) { p.section(t); p.paragraphe(v); }
  }
  if (fin && (fin.collecte.length || fin.remise || fin.sorties.length)) {
    p.section('Finances du jour');
    for (const c of fin.collecte) p.ligne(c.nom, f(c.total));
    p.ligne('Total collecté', f(fin.total_collecte), true);
    if (fin.remise) p.ligne(`Remis à ${fin.remise.nom} (rang ${fin.remise.rang})`, f(fin.remise.montant), true);
    for (const s of fin.sorties) p.ligne(`Sortie : ${s.libelle} (${s.caisse})`, '- ' + f(s.montant));
  }
  for (const [t, v] of [['Divers', r.divers], ['Prochaine séance', r.prochaine_seance]] as const) {
    if (v && v.trim()) { p.section(t); p.paragraphe(v); }
  }
  return p.fin();
}

export interface DonneesFiche {
  nom: string; qualite: string | null; role_bureau: string | null; telephone: string | null; date_adhesion: string | null;
  inscription: { frais: number; payee: boolean; date_paiement: string | null } | null;
  versements: { caisse: string; type: string; total: number; recu?: number }[];
  /** Historique par exercice (le plus récent d'abord). */
  exercices?: { libelle: string; verse: number; recu: number }[];
  rang: { caisse: string; rang: number; servie: boolean } | null;
  epargne: SyntheseEpargne; emprunts: Emprunt[]; amendes: Amende[];
  presences: { presentes: number; excusees: number; absentes: number; pointees: number };
}

/** Fiche membre : identité, versements par caisse, épargne et intérêts, emprunts et échéances, rang de cotisation, présences. */
export async function pdfFicheMembre(e: EnteteAssociation, d: DonneesFiche): Promise<Blob> {
  const f = (n: number) => formaterMontant(n, e.devise);
  const p = new Feuille(await nouveauDoc(), e, `Fiche de ${d.nom}`, `Situation au ${new Date().toLocaleDateString('fr-FR')}`);
  p.section('Identité');
  p.ligne('Nom', d.nom, true);
  if (d.qualite) p.ligne('Qualité', d.qualite);
  if (d.role_bureau) p.ligne('Rôle au bureau', d.role_bureau);
  if (d.telephone) p.ligne('Téléphone', d.telephone);
  p.ligne('Date d’adhésion', dateFr(d.date_adhesion));
  if (d.inscription) p.ligne('Frais d’inscription', d.inscription.frais === 0 ? 'Gratuite' : `${f(d.inscription.frais)} — ${d.inscription.payee ? 'payés le ' + dateFr(d.inscription.date_paiement) : 'à payer'}`);

  p.section('Mes versements par caisse');
  for (const v of d.versements) { p.ligne(v.caisse, f(v.total)); if (v.recu) p.note(`${libelleRecu(v.type)} : ${f(v.recu)} (${v.caisse})`); }
  if (!d.versements.length) p.note('Aucun versement enregistré.');
  if (d.exercices?.length) {
    p.section('Historique par exercice');
    for (const x of d.exercices) { p.ligne(x.libelle, f(x.verse)); if (x.recu) p.note(`Reçu pendant cet exercice : ${f(x.recu)}`); }
  }
  if (d.rang) p.ligne(`Rang de cotisation (${d.rang.caisse})`, `${d.rang.rang}${d.rang.servie ? ' — servie' : ''}`, true);

  p.section('Épargne');
  p.ligne('Solde d’épargne', f(d.epargne.solde), true);
  p.ligne('Total versé', f(d.epargne.verse)); p.ligne('Total retiré', f(d.epargne.retire));
  if (d.epargne.taux > 0) {
    p.ligne('Taux d’épargne', `${String(d.epargne.taux).replace('.', ',')} % par an`); p.ligne('Intérêts cumulés', f(d.epargne.interets));
    p.note('Intérêts simples calculés au prorata des jours, à ce jour ; ils ne sont pas encore versés.');
  }

  p.section('Emprunts');
  if (!d.emprunts.length) p.note('Aucun emprunt.');
  for (const m of d.emprunts) {
    p.ligne(`Emprunt de ${f(m.montant)} du ${dateFr(m.date_decaissement)}`, m.statut === 'rembourse' ? 'Remboursé' : m.en_retard ? `En retard de ${Math.abs(m.jours_restants)} j` : 'En cours', true);
    p.ligne(`Taux : ${String(m.taux).replace('.', ',')} % par ${m.unite_taux} sur ${m.duree_mois} mois — total à rendre`, f(m.total_du));
    p.ligne('Déjà remboursé', f(m.rembourse)); p.ligne('Reste à payer', f(m.reste), m.statut === 'en_cours');
    p.ligne('Date limite', dateFr(m.date_limite)); p.y += 2;
  }

  p.section('Amendes');
  if (!d.amendes.length) p.note('Aucune amende.');
  for (const a of d.amendes) {
    p.ligne(`${a.type_nom} du ${dateFr(a.date)}${a.motif ? ' — ' + a.motif : ''}`, a.statut === 'annulee' ? 'Annulée' : a.statut === 'payee' ? 'Payée' : a.paye > 0 ? 'Payée en partie' : 'À payer', a.statut === 'a_payer');
    p.ligne('Montant', f(a.montant));
    if (a.statut === 'a_payer') p.ligne('Reste à payer', f(a.reste), true);
    p.y += 2;
  }

  p.section('Présences aux séances');
  if (d.presences.pointees === 0) p.note('Aucune séance pointée.');
  else {
    p.ligne('Taux de présence', `${tauxPresence(d.presences.presentes, d.presences.pointees)} %`, true);
    p.ligne('Présente', String(d.presences.presentes)); p.ligne('Excusée', String(d.presences.excusees)); p.ligne('Absente', String(d.presences.absentes));
  }
  return p.fin();
}

export interface DonneesBilan {
  exercice: { numero: number; debut: string; fin: string; cloture_le: string | null; confirme_par: string | null; note: string | null; duree_mois: number };
  caisses: { caisse: string; solde_avant: number; entrees: number; sorties: number; destination: string; reste: number }[];
  caisses_fermees: { caisse: string; solde_avant: number; entrees: number; sorties: number; destination: string; reste: number; date: string; note: string | null }[];
  membres: { nom: string; verse: number; recu: number }[];
  amendes_payees: number;
  emprunts: { nom: string; montant: number; reste: number; rembourse: boolean }[];
}

/** Bilan de fin d'exercice, à présenter à l'assemblée : caisses, versements par membre, emprunts, signatures du bureau. */
export async function pdfBilanExercice(e: EnteteAssociation, d: DonneesBilan): Promise<Blob> {
  const f = (n: number) => formaterMontant(n, e.devise);
  const x = d.exercice;
  const p = new Feuille(await nouveauDoc(), e, `Bilan de l'exercice n° ${x.numero}`, `Du ${dateFr(x.debut)} au ${dateFr(x.fin)}`);
  p.section('Résumé');
  p.ligne('Période', `${dateFr(x.debut)} – ${dateFr(x.fin)}`);
  p.ligne('Clôturé le', dateFr(x.cloture_le));
  if (x.confirme_par) p.ligne('Clôture confirmée par', x.confirme_par);
  const totalAvant = d.caisses.reduce((s, c) => s + c.solde_avant, 0), totalReste = d.caisses.reduce((s, c) => s + c.reste, 0);
  p.ligne('Total des caisses à la clôture', f(totalAvant), true);
  p.ligne('Reporté au nouvel exercice', f(totalReste), true);
  p.paragraphe(x.note);

  p.section('Les caisses');
  for (const c of d.caisses) {
    p.ligne(c.caisse, f(c.solde_avant), true);
    p.note(`Entrées ${f(c.entrees)} · Sorties ${f(c.sorties)} · ${c.destination}${c.reste !== c.solde_avant ? ` · reste ${f(c.reste)}` : ''}`);
  }
  if (!d.caisses.length) p.note('Aucune caisse.');

  if (d.caisses_fermees.length) {
    p.section('Caisses fermées pendant l\'exercice');
    for (const c of d.caisses_fermees) { p.ligne(`${c.caisse} (${dateFr(c.date)})`, f(c.solde_avant), true); p.note(`${c.destination}${c.note ? ' · ' + c.note : ''}`); }
  }

  p.section(`Versements des membres (${d.membres.length})`);
  for (const m of d.membres) p.ligne(m.nom, f(m.verse));
  const recus = d.membres.filter((m) => m.recu > 0);
  if (recus.length) { p.note('Sommes revenues aux membres (remises de tontine, épargne rendue, partages) :'); for (const m of recus) p.ligne(m.nom, f(m.recu)); }
  if (!d.membres.length) p.note('Aucun versement.');

  if (d.amendes_payees > 0) { p.section('Amendes'); p.ligne('Amendes payées pendant l\'exercice', f(d.amendes_payees), true); }
  if (d.emprunts.length) {
    p.section(`Emprunts accordés (${d.emprunts.length})`);
    for (const m of d.emprunts) p.ligne(`${m.nom} — ${f(m.montant)}`, m.rembourse ? 'remboursé' : `reste ${f(m.reste)}`);
  }
  p.signatures(['La présidente / Le président', 'La secrétaire', 'La trésorière / Le trésorier']);
  return p.fin();
}
