import type { Exercice } from './api';
import type { LigneOperation } from '../fiche/versements';

const JOUR = 86_400_000;
/** Jours entiers entre deux dates ISO (AAAA-MM-JJ) ; positif si `fin` est après `debut`. */
export const joursEntre = (debut: string, fin: string) => Math.round((Date.parse(fin) - Date.parse(debut)) / JOUR);
export const jourSuivant = (iso: string) => new Date(Date.parse(iso) + JOUR).toISOString().slice(0, 10);
export const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** « Fin prévue dans 12 jours » / « La fin prévue est passée depuis 3 jours » — null si rien à signaler (plus de 30 jours). */
export function rappelFinExercice(e: Pick<Exercice, 'numero' | 'date_fin_prevue'>, auJour = aujourdhui()): { niveau: 'proche' | 'passe'; jours: number } | null {
  const j = joursEntre(auJour, e.date_fin_prevue);
  if (j < 0) return { niveau: 'passe', jours: -j };
  if (j <= 30) return { niveau: 'proche', jours: j };
  return null;
}

export interface VersementExercice { exercice: Exercice; verse: number; recu: number; parCaisse: { caisse_id: string; nom: string; couleur: string; verse: number; recu: number }[] }

/**
 * Historique d'une membre exercice par exercice (le plus récent d'abord) : ce qu'elle a versé et reçu, caisse par caisse.
 * Les mouvements d'emprunt et d'amende ont leur propre section. L'exercice en cours est toujours listé ; les exercices
 * passés sans aucun mouvement sont omis.
 */
export function versementsParExercice(
  exercices: Exercice[], operations: (LigneOperation & { date: string })[], caisses: { id: string; nom: string; couleur: string }[],
): VersementExercice[] {
  const lignes = exercices.map((exercice) => {
    const dans = operations.filter((o) => !o.emprunt_id && !o.amende_id && o.date >= exercice.date_debut && (exercice.date_fin === null || o.date <= exercice.date_fin));
    const parId = new Map<string, { verse: number; recu: number }>();
    for (const o of dans) {
      const v = parId.get(o.caisse_id) ?? { verse: 0, recu: 0 };
      if (o.sens === 'entree') v.verse += o.montant; else v.recu += o.montant;
      parId.set(o.caisse_id, v);
    }
    const parCaisse = [...parId.entries()].map(([id, v]) => {
      const c = caisses.find((x) => x.id === id);
      return { caisse_id: id, nom: c?.nom ?? 'Caisse supprimée', couleur: c?.couleur ?? '#888888', ...v };
    }).sort((a, b) => b.verse - a.verse || a.nom.localeCompare(b.nom, 'fr'));
    return { exercice, verse: parCaisse.reduce((s, c) => s + c.verse, 0), recu: parCaisse.reduce((s, c) => s + c.recu, 0), parCaisse };
  });
  return lignes.filter((l) => l.exercice.date_fin === null || l.parCaisse.length > 0).sort((a, b) => b.exercice.numero - a.exercice.numero);
}
