import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { appliquerMarque, reinitialiserMarque } from '../../lib/theme';
import { appliquerManifeste, reinitialiserManifeste } from '../../lib/manifeste';
import { useDonnees } from '../../lib/donnees';
import { listerMesAssociations } from './api';
import type { Association } from './types';

interface Ctx {
  assoc: Association | null;
  charge: boolean;
  erreur: boolean;
  remplacer: (a: Association) => void;
  recharger: () => Promise<void>;
}
const AssociationCtx = createContext<Ctx | null>(null);

/** Charge l'association du responsable connecté et applique ses couleurs à toute l'interface. */
export function AssociationProvider({ children }: { children: ReactNode }) {
  const { client } = useDonnees();
  const [assoc, setAssoc] = useState<Association | null>(null);
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState(false);

  const recharger = useCallback(async () => {
    try {
      const liste = await listerMesAssociations(client);
      setAssoc(liste[0] ?? null);
      setErreur(false);
    } catch { setErreur(true); }
    setCharge(true);
  }, [client]);

  useEffect(() => { void recharger(); return () => { reinitialiserMarque(); reinitialiserManifeste(); }; }, [recharger]);
  useEffect(() => { if (assoc) { appliquerMarque(assoc); appliquerManifeste(assoc); } }, [assoc]);

  return (
    <AssociationCtx.Provider value={{ assoc, charge, erreur, remplacer: setAssoc, recharger }}>
      {children}
    </AssociationCtx.Provider>
  );
}

export function useAssociation() {
  const c = useContext(AssociationCtx);
  if (!c) throw new Error('useAssociation hors AssociationProvider');
  return c;
}
