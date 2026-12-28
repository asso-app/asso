import { describe, expect, it } from 'vitest';
import { creerFetchCache, estLecture, subDuJeton, type EntreeCache } from './cache';
import { MagasinMemoire } from './magasin';

const jeton = (p: object) => `x.${btoa(JSON.stringify(p)).replace(/=/g, '')}.y`;
const JETON_A = jeton({ sub: 'user-a', role: 'authenticated' });
const JETON_B = jeton({ sub: 'user-b', role: 'authenticated' });
const attendre = () => new Promise((r) => setTimeout(r, 10));
const URL_MEMBRES = 'http://x/rest/v1/membres?select=id,nom&association_id=eq.A';

function montage(reseau: { ok: boolean }, corps = '[{"nom":"Marie"}]') {
  const magasin = new MagasinMemoire<EntreeCache>();
  const f: typeof fetch = async () => { if (!reseau.ok) throw new TypeError('Failed to fetch'); return new Response(corps, { status: 200, headers: { 'content-type': 'application/json' } }); };
  return { magasin, fetch: creerFetchCache({ fetch: f, magasin, subSecours: () => null }) };
}
const avec = (jetonAuth: string, extra: RequestInit = {}) => ({ headers: { authorization: `Bearer ${jetonAuth}` }, ...extra });

describe('quelles requêtes sont mises en cache', () => {
  it('les lectures GET et les fonctions de lecture seule, jamais les écritures', () => {
    expect(estLecture('GET', URL_MEMBRES)).toBe(true);
    expect(estLecture('POST', 'http://x/rest/v1/rpc/suivi_emprunts')).toBe(true);
    expect(estLecture('POST', 'http://x/rest/v1/rpc/enregistrer_versements_seance')).toBe(false);
    expect(estLecture('POST', 'http://x/rest/v1/rpc/generer_pin')).toBe(false);
    expect(estLecture('POST', 'http://x/rest/v1/operations')).toBe(false);
    expect(estLecture('PATCH', URL_MEMBRES)).toBe(false);
    expect(estLecture('GET', 'http://x/auth/v1/user')).toBe(false);
    expect(estLecture('GET', 'pas une url')).toBe(false);
  });
  it('l’identifiant vient d’un jeton « authenticated », jamais de la clé anonyme', () => {
    expect(subDuJeton(`Bearer ${JETON_A}`)).toBe('user-a');
    expect(subDuJeton(`Bearer ${jeton({ role: 'anon' })}`)).toBeNull();
    expect(subDuJeton(null)).toBeNull();
    expect(subDuJeton('Bearer n-importe-quoi')).toBeNull();
  });
});

describe('consultation hors connexion', () => {
  it('rend la dernière lecture réussie quand le réseau tombe', async () => {
    const reseau = { ok: true }; const { fetch } = montage(reseau);
    expect(await (await fetch(URL_MEMBRES, avec(JETON_A))).text()).toContain('Marie');
    await attendre();
    reseau.ok = false;
    const rep = await fetch(URL_MEMBRES, avec(JETON_A));
    expect(rep.headers.get('x-hors-ligne')).toBe('1');
    expect(await rep.json()).toEqual([{ nom: 'Marie' }]);
  });
  it('rend une erreur s’il n’y a rien en cache', async () => {
    const { fetch } = montage({ ok: false });
    await expect(fetch(URL_MEMBRES, avec(JETON_A))).rejects.toThrow();
  });
  it('NE rend JAMAIS les données d’une autre personne (même appareil)', async () => {
    const reseau = { ok: true }; const { fetch } = montage(reseau);
    await fetch(URL_MEMBRES, avec(JETON_A)); await attendre();
    reseau.ok = false;
    await expect(fetch(URL_MEMBRES, avec(JETON_B))).rejects.toThrow();
  });
  it('sans identité (clé anonyme), rien n’est gardé ni rendu', async () => {
    const reseau = { ok: true }; const { fetch, magasin } = montage(reseau);
    await fetch(URL_MEMBRES, avec(jeton({ role: 'anon' }))); await attendre();
    expect(await magasin.tout()).toHaveLength(0);
    reseau.ok = false;
    await expect(fetch(URL_MEMBRES, avec(jeton({ role: 'anon' })))).rejects.toThrow();
  });
  it('une écriture hors ligne échoue franchement (elle n’est pas « simulée »)', async () => {
    const { fetch } = montage({ ok: false });
    await expect(fetch('http://x/rest/v1/operations', avec(JETON_A, { method: 'POST', body: '{}' }))).rejects.toThrow();
  });
  it('distingue deux appels RPC qui n’ont pas les mêmes paramètres', async () => {
    const reseau = { ok: true };
    const magasin = new MagasinMemoire<EntreeCache>();
    const f: typeof fetch = async (_u, init) => { if (!reseau.ok) throw new TypeError('Failed to fetch'); return new Response(String(init?.body)); };
    const fc = creerFetchCache({ fetch: f, magasin, subSecours: () => null });
    const u = 'http://x/rest/v1/rpc/suivi_emprunts';
    await fc(u, avec(JETON_A, { method: 'POST', body: '{"p_membre":"1"}' })); await fc(u, avec(JETON_A, { method: 'POST', body: '{"p_membre":"2"}' })); await attendre();
    reseau.ok = false;
    expect(await (await fc(u, avec(JETON_A, { method: 'POST', body: '{"p_membre":"2"}' }))).text()).toBe('{"p_membre":"2"}');
  });
  it('une réponse d’erreur du serveur (403) n’est jamais gardée', async () => {
    const magasin = new MagasinMemoire<EntreeCache>();
    const fc = creerFetchCache({ fetch: async () => new Response('{"message":"refusé"}', { status: 403 }), magasin, subSecours: () => null });
    await fc(URL_MEMBRES, avec(JETON_A)); await attendre();
    expect(await magasin.tout()).toHaveLength(0);
  });
});
