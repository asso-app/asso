import { formaterMontant } from '../../lib/format';
import type { Caisse } from './types';
import { phraseObjectif, progressionObjectif } from './objectif';

/** Jauge d'objectif d'une caisse ; n'affiche rien si la caisse n'a pas d'objectif. */
export function JaugeObjectif({ caisse, solde, devise, couleur }: { caisse: Pick<Caisse, 'nom' | 'objectif' | 'objectif_date'> | undefined; solde: number; devise: string; couleur: string }) {
  if (!caisse?.objectif) return null;
  const p = progressionObjectif(solde, caisse.objectif, caisse.objectif_date);
  const f = (n: number) => formaterMontant(n, devise);
  const phrase = phraseObjectif(p, caisse.objectif, caisse.objectif_date, f);
  return (
    <div className="flex flex-col gap-1" data-testid="jauge-objectif">
      <div className="h-3 overflow-hidden rounded-full bg-bord" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.pourcent} aria-label={`Objectif de ${caisse.nom}`}>
        <div className="h-full rounded-full" style={{ width: `${Math.max(2, p.pourcent)}%`, background: p.atteint ? 'var(--c-secondaire)' : couleur }} />
      </div>
      <p className="text-xs" style={{ color: p.enRetard ? 'var(--c-erreur)' : 'var(--c-doux)' }}>{phrase}</p>
    </div>
  );
}
