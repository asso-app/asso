import { Link } from 'react-router-dom';
import { useDonnees } from '../../lib/donnees';
import { rappelsProches } from './agenda';
import { LigneAgenda } from './Calendrier';
import { useAgenda } from './useAgenda';

/** Carte « Bientôt » du tableau de bord : ce qui est en retard ou arrive dans les 7 jours (la fin du mandat du bureau : 60 jours). N'affiche rien s'il n'y a rien. */
export function RappelsProches() {
  const { base } = useDonnees();
  const { items, auJour } = useAgenda(60);
  const l = items ? rappelsProches(items, auJour, 7) : [];
  if (l.length === 0) return null;
  return (
    <div className="carte flex flex-col gap-3" data-testid="rappels-proches">
      <h2 className="titre text-lg">Bientôt</h2>
      <ul className="flex flex-col gap-2">{l.slice(0, 4).map((i) => <LigneAgenda key={i.cle} i={i} auJour={auJour} />)}</ul>
      <Link to={`${base}/calendrier`} className="text-sm font-medium text-principale underline">{l.length > 4 ? `Voir les ${l.length} rappels et le calendrier` : 'Voir le calendrier'}</Link>
    </div>
  );
}
