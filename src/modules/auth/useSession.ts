import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { viderCache } from '../../lib/horsligne/cache';
import { estErreurReseau } from '../../lib/horsligne/reseau';
import { lireSessionMembre, type SessionMembre } from '../../lib/sessionMembre';

function lireSessionLocale(): Session | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^sb-.*-auth-token$/.test(k)) { const s = JSON.parse(localStorage.getItem(k) ?? 'null'); if (s?.access_token && s?.refresh_token && s?.user) return s as Session; }
    }
  } catch { /* stockage indisponible */ }
  return null;
}

/** État de connexion : responsable (Supabase Auth) et/ou membre (jeton PIN). */
export function useSession() {
  const [admin, setAdmin] = useState<Session | null>(null);
  const [membre, setMembre] = useState<SessionMembre | null>(() => lireSessionMembre());
  const [recuperation, setRecuperation] = useState(false);
  const [pret, setPret] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data, error }) => {
      // Hors connexion, le jeton périmé ne peut pas être renouvelé : on garde la session enregistrée sur l'appareil
      // (lecture des dernières données, saisies en file d'attente). Elle se renouvelle toute seule au retour du réseau.
      setAdmin(data.session ?? (error && estErreurReseau({ message: error.message, status: (error as { status?: number }).status }) ? lireSessionLocale() : null));
      setPret(true);
    });
    const { data: abonnement } = supabase.auth.onAuthStateChange((evenement, session) => {
      if (evenement === 'SIGNED_OUT') void viderCache();
      setAdmin(session);
      if (evenement === 'PASSWORD_RECOVERY') setRecuperation(true);
    });
    const surSession = () => setMembre(lireSessionMembre());
    window.addEventListener('gda-session', surSession);
    window.addEventListener('storage', surSession);
    return () => {
      abonnement.subscription.unsubscribe();
      window.removeEventListener('gda-session', surSession);
      window.removeEventListener('storage', surSession);
    };
  }, []);

  return { admin, membre, pret, recuperation, finRecuperation: () => setRecuperation(false) };
}
