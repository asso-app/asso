import { useCallback, useEffect, useState } from 'react';
import { useDonnees } from '../../lib/donnees';
import { listerCaisses } from './api';
import type { Caisse } from './types';

export function useCaisses(associationId: string) {
  const { client } = useDonnees();
  const [caisses, setCaisses] = useState<Caisse[] | null>(null);
  const recharger = useCallback(async () => { try { setCaisses(await listerCaisses(associationId, client)); } catch { setCaisses([]); } }, [associationId, client]);
  useEffect(() => { void recharger(); }, [recharger]);
  return { caisses, recharger };
}
