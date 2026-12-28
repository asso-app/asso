// Qui regarde, et avec quel client ? Le même écran (liste des membres, trésorerie…) sert au
// responsable (lecture + écriture), au bureau (lecture seule de toute l'association)
// et à la membre (sa fiche). La RLS côté base reste la vraie barrière ; ceci ne fait que
// choisir le bon jeton et masquer les boutons inutiles.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clientMembre, supabase } from './supabase';
import type { SessionMembre } from './sessionMembre';

export type RoleUi = 'admin' | 'bureau' | 'membre';

interface Donnees {
  client: SupabaseClient;
  role: RoleUi;
  membreId: string | null;
  /** Préfixe des adresses : /espace (responsable) ou /mon-espace (membre, bureau). */
  base: string;
  slug: string | null;
  /** Vrai seulement pour le responsable. */
  ecriture: boolean;
}

const Ctx = createContext<Donnees | null>(null);

export function DonneesProvider({ membre, children }: { membre?: SessionMembre | null; children: ReactNode }) {
  const valeur = useMemo<Donnees>(() => {
    if (!membre) return { client: supabase, role: 'admin', membreId: null, base: '/espace', slug: null, ecriture: true };
    return {
      client: clientMembre(membre.access_token),
      role: membre.acces_bureau ? 'bureau' : 'membre',
      membreId: membre.membre_id, base: '/mon-espace', slug: membre.slug, ecriture: false,
    };
  }, [membre?.access_token]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Ctx.Provider value={valeur}>{children}</Ctx.Provider>;
}

export function useDonnees() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useDonnees hors DonneesProvider');
  return c;
}
