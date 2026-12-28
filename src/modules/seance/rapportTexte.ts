import { formaterMontant } from '../../lib/format';
import { LIBELLES_PRESENCE, tauxPresence, type FinancesSeance, type LignePresence, type Rapport } from './api';

const dateLongue = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** Rapport au format WhatsApp : *gras* pour les titres, listes à tirets. Les sections vides sont omises. */
export function texteWhatsApp(nomAssociation: string, r: Rapport, presences: LignePresence[], fin: FinancesSeance | null, devise: string): string {
  const f = (n: number) => formaterMontant(n, devise);
  const bloc = (titre: string, texte: string | null | undefined) => (texte && texte.trim() ? `\n*${titre}*\n${texte.trim()}\n` : '');
  const out: string[] = [];
  out.push(`*${nomAssociation} — Rapport de séance*`);
  out.push(`📅 ${dateLongue(r.date)}${r.lieu ? ` · ${r.lieu}` : ''}`);
  if (r.presidee_par) out.push(`Présidée par : ${r.presidee_par}`);
  if (r.redige_par) out.push(`Rédigé par : ${r.redige_par}`);

  if (presences.length > 0) {
    const par = (s: LignePresence['statut']) => presences.filter((p) => p.statut === s).map((p) => p.nom);
    const taux = tauxPresence(par('presente').length, presences.length);
    out.push(`\n*Présences* (${par('presente').length}/${presences.length}${taux !== null ? ` · ${taux} %` : ''})`);
    for (const s of ['presente', 'excusee', 'absente'] as const) {
      const noms = par(s);
      if (noms.length) out.push(`${LIBELLES_PRESENCE[s]} : ${noms.join(', ')}`);
    }
  }
  out.push(bloc('Ordre du jour', r.ordre_du_jour).trimEnd());
  out.push(bloc('Déroulement', r.deroulement).trimEnd());
  out.push(bloc('Décisions et résolutions', r.decisions).trimEnd());

  if (fin && (fin.total_collecte > 0 || fin.remise || fin.sorties.length > 0)) {
    out.push('\n*Finances du jour*');
    for (const c of fin.collecte) out.push(`- ${c.nom} : ${f(c.total)}`);
    if (fin.collecte.length > 1) out.push(`Total collecté : ${f(fin.total_collecte)}`);
    if (fin.remise) out.push(`Remis à ${fin.remise.nom} (rang ${fin.remise.rang}) : ${f(fin.remise.montant)}`);
    for (const s of fin.sorties) out.push(`- Sortie « ${s.libelle} » (${s.caisse}) : ${f(s.montant)}`);
  }
  out.push(bloc('Divers', r.divers).trimEnd());
  out.push(bloc('Prochaine séance', r.prochaine_seance).trimEnd());
  return out.filter((l) => l !== '').join('\n').replace(/\n{3,}/g, '\n\n');
}
