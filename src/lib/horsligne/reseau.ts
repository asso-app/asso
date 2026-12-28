import { useSyncExternalStore } from 'react';

/** État du réseau tel que l'appli le vit : le navigateur dit « en ligne », mais seule une vraie requête prouve que ça passe. */
let horsLigne = typeof navigator !== 'undefined' && navigator.onLine === false;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());

export function marquerReseau(ok: boolean) {
  const nouveau = !ok;
  if (nouveau !== horsLigne) { horsLigne = nouveau; prevenir(); }
}
export const estHorsLigne = () => horsLigne;
export function abonnerReseau(f: () => void) { abonnes.add(f); return () => { abonnes.delete(f); }; }

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => marquerReseau(false));
  window.addEventListener('online', () => marquerReseau(true));
}
export function useHorsLigne(): boolean { return useSyncExternalStore(abonnerReseau, estHorsLigne, () => false); }

/** Erreur renvoyée par supabase-js quand la requête n'a pas pu partir ou revenir (pas de code SQL, message « Failed to fetch »…). */
export function estErreurReseau(e: { code?: string; message?: string; status?: number } | null | undefined): boolean {
  if (!e) return false;
  if (e.code) return false;                 // une vraie erreur de la base porte toujours un code
  return e.status === 0 || /fetch|network|réseau|load failed|timeout|abort/i.test(e.message ?? '');
}
