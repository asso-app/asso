// Session d'une membre : conservée 30 jours sur l'appareil (localStorage),
// jusqu'à « Se déconnecter ». Le serveur reste maître : si l'admin régénère
// le PIN ou désactive la membre, le jeton cesse de fonctionner même s'il n'a pas expiré.
import { viderCache } from './horsligne/cache';
import { cleAnon, urlSupabase } from './supabase';

export interface SessionMembre {
  access_token: string;
  expires_at: number; // secondes Unix
  membre_id: string;
  association_id: string;
  acces_bureau: boolean;
  slug: string;
}

const CLE = 'gda.session.membre';

export function lireSessionMembre(): SessionMembre | null {
  try {
    const brut = localStorage.getItem(CLE);
    if (!brut) return null;
    const s = JSON.parse(brut) as SessionMembre;
    if (!s.access_token || s.expires_at * 1000 < Date.now()) {
      localStorage.removeItem(CLE);
      return null;
    }
    return s;
  } catch {
    localStorage.removeItem(CLE);
    return null;
  }
}

export function ecrireSessionMembre(s: SessionMembre) {
  localStorage.setItem(CLE, JSON.stringify(s));
  window.dispatchEvent(new Event('gda-session'));
}

export function effacerSessionMembre() {
  localStorage.removeItem(CLE);
  void viderCache();        // rien de cette personne ne doit rester lisible sur l'appareil
  window.dispatchEvent(new Event('gda-session'));
}

export type ResultatConnexion =
  | { ok: true; session: SessionMembre }
  | { ok: false; erreur: 'identifiants' | 'bloque' | 'reseau' | 'serveur'; essaisRestants: number | null; bloqueJusqua: Date | null };

/** Appelle l'Edge Function member-login. Aucune donnée n'est conservée en cas d'échec. */
export async function connecterMembre(args: {
  slug: string; pin: string; membreId?: string; telephone?: string;
}): Promise<ResultatConnexion> {
  try {
    const rep = await fetch(`${urlSupabase}/functions/v1/member-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cleAnon, Authorization: `Bearer ${cleAnon}` },
      body: JSON.stringify({ slug: args.slug, pin: args.pin, membre_id: args.membreId, telephone: args.telephone }),
    });
    const corps = await rep.json().catch(() => ({}));
    if (rep.ok && corps.access_token) {
      return {
        ok: true,
        session: {
          access_token: corps.access_token, expires_at: corps.expires_at, membre_id: corps.membre_id,
          association_id: corps.association_id, acces_bureau: !!corps.acces_bureau, slug: args.slug,
        },
      };
    }
    return {
      ok: false,
      erreur: corps.erreur === 'bloque' ? 'bloque' : corps.erreur === 'identifiants' ? 'identifiants' : 'serveur',
      essaisRestants: typeof corps.essais_restants === 'number' ? corps.essais_restants : null,
      bloqueJusqua: corps.bloque_jusqua ? new Date(corps.bloque_jusqua) : null,
    };
  } catch {
    return { ok: false, erreur: 'reseau', essaisRestants: null, bloqueJusqua: null };
  }
}
