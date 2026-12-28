import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { useCaisses } from '../association/useCaisses';
import { construireAgenda, type Evenement, type ItemAgenda, SOURCES_VIDES, type Sources } from './agenda';
import { chargerSources } from './api';
import { aujourdHui } from './dates';

/** L'agenda de l'association tel que la personne connectée a le droit de le voir. */
export function useAgenda(horizon = 120) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const { caisses } = useCaisses(assoc!.id);
  const [sources, setSources] = useState<Sources | null>(null);
  const [partiel, setPartiel] = useState(false);
  const recharger = useCallback(async () => {
    if (!caisses) return;
    const r = await chargerSources(client, assoc!.id, caisses, assoc!.mandat_fin);
    setSources(r.sources); setPartiel(r.partiel);
  }, [client, assoc, caisses]);
  useEffect(() => { void recharger(); }, [recharger]);
  const auJour = aujourdHui();
  const items: ItemAgenda[] | null = useMemo(
    () => (sources ? construireAgenda(sources, auJour, horizon, (n) => formaterMontant(n, assoc!.devise)) : null),
    [sources, auJour, horizon, assoc],
  );
  const evenements: Evenement[] = sources?.evenements ?? SOURCES_VIDES.evenements;
  return { items, evenements, partiel, auJour, recharger };
}
