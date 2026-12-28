import type { Activite, Etape } from './api';

export const dateFr = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR') : '—');
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Activités groupées par mois (chronologique) ; « Date à fixer » toujours en dernier. */
export function grouperParMois(liste: Activite[]): { cle: string; titre: string; items: Activite[] }[] {
  const datees = liste.filter((a) => a.date).sort((a, b) => a.date!.localeCompare(b.date!));
  const groupes: { cle: string; titre: string; items: Activite[] }[] = [];
  for (const a of datees) {
    const cle = a.date!.slice(0, 7);
    let g = groupes.find((x) => x.cle === cle);
    if (!g) { g = { cle, titre: `${MOIS[Number(cle.slice(5, 7)) - 1]} ${cle.slice(0, 4)}`, items: [] }; groupes.push(g); }
    g.items.push(a);
  }
  const sansDate = liste.filter((a) => !a.date).sort((a, b) => a.titre.localeCompare(b.titre, 'fr'));
  if (sansDate.length) groupes.push({ cle: 'sans-date', titre: 'Date à fixer', items: sansDate });
  return groupes;
}

/** Progression d'un dossier de démarches. */
export function progression(etapes: Etape[]): { faites: number; total: number; pct: number; prochaine: Etape | null } {
  const tri = [...etapes].sort((a, b) => a.ordre - b.ordre);
  const faites = tri.filter((e) => e.fait).length;
  return { faites, total: tri.length, pct: tri.length ? Math.round((faites / tri.length) * 100) : 0, prochaine: tri.find((e) => !e.fait) ?? null };
}

export function parDossier(etapes: Etape[]): { dossier: string; etapes: Etape[] }[] {
  const noms: string[] = [];
  for (const e of [...etapes].sort((a, b) => a.ordre - b.ordre)) { const n = e.dossier ?? 'Sans dossier'; if (!noms.includes(n)) noms.push(n); }
  return noms.map((n) => ({ dossier: n, etapes: etapes.filter((e) => (e.dossier ?? 'Sans dossier') === n).sort((a, b) => a.ordre - b.ordre) }));
}

export const enRetard = (echeance: string | null, fait: boolean, aujourdhui = new Date().toISOString().slice(0, 10)) => !!echeance && !fait && echeance < aujourdhui;
