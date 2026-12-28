import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { fetchAvecCache } from './horsligne/cache';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const cle = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configurationPresente = Boolean(url && cle);
export const urlSupabase = url ?? '';
export const cleAnon = cle ?? '';

/**
 * Client « responsable » : session Supabase Auth (e-mail + mot de passe).
 * Sert aussi, sans session, aux deux seules fonctions publiques de l'écran de connexion.
 */
export const supabase: SupabaseClient = createClient(
  url ?? 'http://localhost:54321',
  cle ?? 'cle-absente',
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }, global: { fetch: fetchAvecCache } },
);

/** Client « membre » : utilise le JWT de 30 jours délivré par l'Edge Function. */
export function clientMembre(jeton: string): SupabaseClient {
  return createClient(url ?? 'http://localhost:54321', cle ?? 'cle-absente', {
    accessToken: async () => jeton,
    global: { fetch: fetchAvecCache },
  });
}
