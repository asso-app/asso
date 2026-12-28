import { marquerReseau } from './reseau';
import { magasinIdb, type Magasin } from './magasin';

/**
 * Cache de lecture pour la consultation hors connexion.
 * Principe : « réseau d'abord ». Une lecture réussie est gardée ; si la requête ne peut pas partir (pas de réseau),
 * on rend la dernière réponse gardée POUR LA MÊME PERSONNE. Les écritures ne passent jamais par ici.
 * Le cache est vidé à la déconnexion, et chaque entrée est rattachée à l'identifiant de la personne connectée.
 */
export interface EntreeCache { cle: string; sub: string; statut: number; corps: string; entetes: [string, string][]; le: number }

/** Fonctions de lecture seule appelées en POST par supabase-js (les autres appels RPC modifient des données). */
export const LECTURES_RPC = new Set([
  'resume_membres', 'totaux_caisses', 'epargne_membres', 'totaux_journal', 'classement_cotisation', 'resume_seances',
  'presences_rapport', 'finances_seance', 'synthese_epargne', 'synthese_presences', 'suivi_emprunts', 'suivi_amendes',
]);

const TAILLE_MAX = 1_500_000;
const ENTREES_MAX = 600;

export function estLecture(methode: string, url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (!u.pathname.includes('/rest/v1/')) return false;
  if (methode === 'GET') return true;
  const m = /\/rest\/v1\/rpc\/([a-z_]+)$/.exec(u.pathname);
  return methode === 'POST' && !!m && LECTURES_RPC.has(m[1]);
}

/** Identifiant de la personne d'après le jeton (sans le vérifier : il ne sert qu'à ranger le cache, jamais à autoriser). */
export function subDuJeton(autorisation: string | null): string | null {
  const jeton = autorisation?.replace(/^Bearer\s+/i, '');
  if (!jeton || jeton.split('.').length !== 3) return null;
  try {
    const p = JSON.parse(atob(jeton.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return p.role === 'authenticated' && typeof p.sub === 'string' ? p.sub : null;
  } catch { return null; }
}

interface Deps { fetch: typeof fetch; magasin: Magasin<EntreeCache>; subSecours: () => string | null; maintenant?: () => number }

export function creerFetchCache({ fetch: f, magasin, subSecours, maintenant = Date.now }: Deps): typeof fetch {
  let ecritures = 0;
  const elaguer = async () => {
    const tout = await magasin.tout();
    if (tout.length <= ENTREES_MAX) return;
    for (const e of tout.sort((a, b) => a.le - b.le).slice(0, tout.length - ENTREES_MAX)) await magasin.supprimer(e.cle);
  };
  return async (entree, init) => {
    const methode = (init?.method ?? (entree instanceof Request ? entree.method : 'GET')).toUpperCase();
    const url = entree instanceof Request ? entree.url : String(entree);
    if (!estLecture(methode, url)) return f(entree, init);

    const entetes = new Headers(init?.headers ?? (entree instanceof Request ? entree.headers : undefined));
    const corpsRequete = typeof init?.body === 'string' ? init.body : '';
    const sub = subDuJeton(entetes.get('authorization'));
    let rep: Response;
    try { rep = await f(entree, init); }
    catch (erreur) {
      // Pas de réseau : on rend la dernière réponse connue de CETTE personne, sinon l'erreur normale
      marquerReseau(false);
      const proprio = sub ?? subSecours();
      const cle = `${proprio}|${methode}|${url}|${corpsRequete}`;
      const garde = proprio ? await magasin.lire(cle).catch(() => undefined) : undefined;
      if (garde && garde.sub === proprio) return new Response(garde.corps, { status: garde.statut, headers: [...garde.entetes, ['x-hors-ligne', '1']] });
      throw erreur;
    }
    marquerReseau(true);
    if (sub && rep.ok) {
      const copie = rep.clone();
      void copie.text().then(async (corps) => {
        if (corps.length > TAILLE_MAX) return;
        const garder = ['content-type', 'content-range'].map((n) => [n, rep.headers.get(n)] as [string, string | null]).filter((x): x is [string, string] => x[1] !== null);
        const cle = `${sub}|${methode}|${url}|${corpsRequete}`;
        await magasin.ecrire(cle, { cle, sub, statut: rep.status, corps, entetes: garder, le: maintenant() });
        if (++ecritures % 50 === 0) await elaguer();
      }).catch(() => undefined);
    }
    return rep;
  };
}

/** Identifiant de la personne dont la session responsable est gardée sur l'appareil (jeton périmé et impossible à renouveler hors ligne). */
export function subSessionResponsable(): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^sb-.*-auth-token$/.test(k)) { const s = JSON.parse(localStorage.getItem(k) ?? 'null'); if (s?.user?.id) return s.user.id as string; }
    }
  } catch { /* stockage indisponible */ }
  return null;
}

export const magasinCache: Magasin<EntreeCache> = magasinIdb<EntreeCache>('cache', 'cle');
export const viderCache = () => magasinCache.vider().catch(() => undefined);
export const fetchAvecCache: typeof fetch = creerFetchCache({ fetch: (...a) => fetch(...a), magasin: magasinCache, subSecours: subSessionResponsable });
