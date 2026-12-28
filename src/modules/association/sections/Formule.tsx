import { useEffect, useState } from 'react';
import { limitesAssociation, type LimitesAssociation } from '../../plateforme/api';
import type { Association } from '../types';

/** Formule de l'association et nombre de membres actives utilisé. Lecture seule : la plateforme définit l'abonnement. */
export function Formule({ assoc }: { assoc: Association }) {
  const [l, setL] = useState<LimitesAssociation | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => { void limitesAssociation(assoc.id).then(setL).catch(() => setErreur(true)); }, [assoc.id]);
  if (erreur) return <p className="text-sm text-doux">Formule indisponible pour le moment.</p>;
  if (!l) return <p className="text-sm text-doux">Chargement…</p>;
  const part = l.max_membres ? Math.min(100, Math.round((l.nb_membres / l.max_membres) * 100)) : 0;
  const proche = l.max_membres !== null && l.nb_membres >= l.max_membres * 0.9;
  return (
    <div className="flex flex-col gap-3" data-testid="formule">
      <p className="text-sm"><b>Formule {l.formule === 'payante' ? 'payante' : 'gratuite'}</b>
        {l.statut === 'expire' && ' — votre abonnement est échu, vous êtes revenue à la formule gratuite'}
        {l.fin && l.formule === 'payante' && ` — valable jusqu'au ${new Date(l.fin).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`}</p>
      <div>
        <p className="mb-1 text-sm">Membres actives : <b>{l.nb_membres}</b>{l.max_membres !== null ? ` sur ${l.max_membres}` : ' (illimité)'}</p>
        {l.max_membres !== null && (
          <div className="h-3 overflow-hidden rounded-full bg-bord" role="progressbar" aria-valuemin={0} aria-valuemax={l.max_membres} aria-valuenow={l.nb_membres} aria-label="Membres actives sur le plafond">
            <div className="h-full rounded-full" style={{ width: `${part}%`, background: proche ? 'var(--c-erreur)' : 'var(--c-secondaire)' }} />
          </div>
        )}
      </div>
      <p className="text-sm">Co-admins : <b>{l.nb_co_admins}</b> sur {l.co_admins_max}</p>
      {proche && <p className="text-sm text-erreur">Vous approchez du plafond : au-delà, aucune nouvelle membre active ne pourra être ajoutée. Désactivez les membres parties ou demandez la formule payante.</p>}
      <p className="text-xs text-doux">La formule payante (membres illimitées) se met en place avec l'équipe de la plateforme ; le paiement par Mobile Money viendra plus tard.</p>
    </div>
  );
}
