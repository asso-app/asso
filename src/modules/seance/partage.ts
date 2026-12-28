import { formaterMontant } from '../../lib/format';

/** Indicatifs téléphoniques des pays proposés dans l'assistant. */
const INDICATIFS: Record<string, string> = {
  Cameroun: '237', Congo: '242', 'République démocratique du Congo': '243', Gabon: '241', Tchad: '235', Centrafrique: '236', 'Guinée équatoriale': '240',
};

/**
 * Numéro au format international sans « + » (celui qu'attend WhatsApp), ou null s'il est inutilisable.
 * « 670 11 22 33 » au Cameroun → 237670112233 ; « +33 6 12 34 56 78 » reste tel quel ; « 237670112233 » aussi.
 */
export function numeroWhatsApp(tel: string | null | undefined, pays: string | null | undefined): string | null {
  const brut = (tel ?? '').trim();
  if (!brut) return null;
  const chiffres = brut.replace(/\D/g, '');
  if (chiffres.length < 8) return null;
  if (brut.startsWith('+')) return chiffres;
  if (chiffres.startsWith('00')) return chiffres.slice(2).length >= 8 ? chiffres.slice(2) : null;
  const indicatif = INDICATIFS[pays ?? ''];
  if (!indicatif) return null;                       // pays inconnu : on ne devine pas
  if (chiffres.startsWith(indicatif) && chiffres.length >= indicatif.length + 8) return chiffres;
  return indicatif + chiffres.replace(/^0+/, '');
}

/** Lien qui ouvre WhatsApp avec le message prêt à envoyer (la personne choisit ou confirme le destinataire). */
export function lienWhatsApp(texte: string, numero?: string | null): string {
  return `https://wa.me/${numero ?? ''}?text=${encodeURIComponent(texte)}`;
}

const dateLongue = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export interface RecapSeance {
  association: string; devise: string; date: string; total: number;
  parCaisse: { nom: string; total: number }[];
  remise: { nom: string; montant: number } | null;
  prochaine?: string | null;
}

/** Résumé collectif de la séance, à poster dans le groupe de l'association : totaux seulement, aucun nom de membre ni montant individuel. */
export function messageResume(r: RecapSeance): string {
  const f = (n: number) => formaterMontant(n, r.devise);
  const l = [`*${r.association}* — séance du ${dateLongue(r.date)}`, ''];
  for (const c of r.parCaisse.filter((x) => x.total > 0)) l.push(`• ${c.nom} : ${f(c.total)}`);
  l.push(`*Total collecté : ${f(r.total)}*`);
  if (r.remise) l.push('', `Remise à ${r.remise.nom} : ${f(r.remise.montant)}`);
  if (r.prochaine) l.push('', `Prochaine séance : ${r.prochaine}`);
  l.push('', 'Merci à toutes 🌱');
  return l.join('\n').replace(/\u202f/g, ' ');
}

export interface RecuMembre { association: string; devise: string; nom: string; date: string; details: { nom: string; montant: number }[] }

/** Reçu personnel, à envoyer à la membre elle-même. */
export function messageRecu(r: RecuMembre): string {
  const f = (n: number) => formaterMontant(n, r.devise);
  const lignes = r.details.filter((d) => d.montant > 0);
  const total = lignes.reduce((s, d) => s + d.montant, 0);
  return [`*${r.association}*`, `Reçu du ${dateLongue(r.date)}`, '', `Bonjour ${r.nom.split(' ')[0]}, voici ce que nous avons enregistré :`,
    ...lignes.map((d) => `• ${d.nom} : ${f(d.montant)}`), `*Total versé : ${f(total)}*`, '', 'Merci 🌱'].join('\n').replace(/\u202f/g, ' ');
}
