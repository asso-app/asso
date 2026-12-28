import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDonnees } from '../../lib/donnees';
import { useAssociation } from '../association/AssociationContext';
import { listerExercices, type Exercice } from './api';
import { rappelFinExercice } from './periode';

/** Bandeau du tableau de bord : la fin de l'exercice approche (30 jours) ou est passée. Réservé à la responsable. */
export function RappelExercice() {
  const { assoc } = useAssociation();
  const { client, ecriture, base } = useDonnees();
  const [courant, setCourant] = useState<Exercice | null>(null);
  useEffect(() => {
    if (!ecriture) return;
    void listerExercices(client, assoc!.id).then((l) => setCourant(l.find((e) => e.date_fin === null) ?? null)).catch(() => setCourant(null));
  }, [client, assoc, ecriture]);
  const r = courant ? rappelFinExercice(courant) : null;
  if (!courant || !r) return null;
  const texte = r.niveau === 'passe'
    ? `La fin prévue de l'exercice n° ${courant.numero} est passée depuis ${r.jours} jour${r.jours > 1 ? 's' : ''}.`
    : r.jours === 0 ? `L'exercice n° ${courant.numero} se termine aujourd'hui.` : `L'exercice n° ${courant.numero} se termine dans ${r.jours} jour${r.jours > 1 ? 's' : ''}.`;
  return (
    <div role="status" className={`carte flex flex-wrap items-center justify-between gap-3 text-sm font-medium ${r.niveau === 'passe' ? 'border-erreur text-erreur' : 'border-principale text-principale'}`} data-testid="rappel-exercice">
      <span>{texte}</span>
      <Link to={`${base}/tresorerie`} className="btn btn-doux">Clôturer l'exercice</Link>
    </div>
  );
}
