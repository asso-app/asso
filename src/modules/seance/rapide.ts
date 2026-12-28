/** Aides à la saisie rapide d'une séance : reprise de la dernière séance, absentes, comptage des billets. */

export interface LigneVersement { seance_id: string | null; date: string; membre_id: string | null; caisse_id: string; montant: number; emprunt_id: string | null; amende_id: string | null }

/**
 * Montants de la séance la plus récente (versements de membres dans des caisses, sans emprunts ni amendes),
 * sous la forme « membre|caisse » → montant. Seules les membres et caisses encore proposées sont reprises.
 */
export function valeursDerniereSeance(ops: LigneVersement[], membresOk: string[], caissesOk: string[]): { date: string; valeurs: Record<string, number> } | null {
  const candidates = ops.filter((o) => o.seance_id && o.membre_id && !o.emprunt_id && !o.amende_id);
  if (candidates.length === 0) return null;
  const recente = candidates.reduce((a, b) => (b.date > a.date ? b : a));
  const valeurs: Record<string, number> = {};
  for (const o of candidates) {
    if (o.seance_id !== recente.seance_id || !membresOk.includes(o.membre_id!) || !caissesOk.includes(o.caisse_id)) continue;
    const k = `${o.membre_id}|${o.caisse_id}`;
    valeurs[k] = (valeurs[k] ?? 0) + o.montant;
  }
  return { date: recente.date, valeurs };
}

/** Une membre absente ne verse rien dans les caisses ; revenue présente, elle retrouve les montants habituels. */
export function marquerAbsente(valeurs: Record<string, number>, membreId: string, caisseIds: string[]): Record<string, number> {
  const n = { ...valeurs };
  for (const c of caisseIds) delete n[`${membreId}|${c}`];
  return n;
}
export function marquerPresente(valeurs: Record<string, number>, membreId: string, habituels: { id: string; montant_defaut: number }[]): Record<string, number> {
  const n = { ...valeurs };
  for (const c of habituels) if (c.montant_defaut > 0 && n[`${membreId}|${c.id}`] === undefined) n[`${membreId}|${c.id}`] = c.montant_defaut;
  return n;
}

/** Billets et pièces proposés pour compter l'argent (FCFA par défaut ; autre monnaie : valeurs courantes). */
export function denominations(devise: string): number[] {
  return /^(f\s?cfa|xaf|xof|cfa)$/i.test(devise.trim()) ? [10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5] : [100, 50, 20, 10, 5, 2, 1];
}
export const totalBilletage = (comptes: Record<number, number>) => Object.entries(comptes).reduce((s, [valeur, n]) => s + Number(valeur) * (n || 0), 0);
