// ============================================================
// Faux « Supabase » local pour essayer l'interface SANS projet Supabase.
// Il sert 3 routes, branchées sur le VRAI code SQL des migrations (Postgres embarqué) :
//   POST /rest/v1/rpc/infos_connexion | liste_connexion   (rôle anon)
//   POST /functions/v1/member-login                       (rôle service_role)
//   /auth/v1/*  (connexion e-mail + mot de passe simulée), /rest/v1/<table> (mini PostgREST : eq, in, order, select, insert, update, delete),
//   /storage/v1/object/logos/* (dépôt de logo, soumis aux vraies politiques RLS)
// Responsables d'essai (mot de passe : essai-mdp-2026) : plateforme@exemple.org (super-admin), autre@exemple.org (admin de « Mamans solidaires »), coadmin@exemple.org (compte à nommer co-admin), essai@exemple.org (association Graines d'avenir déjà configurée, 3 membres avec code, aucune opération) et nouvelle@exemple.org (aucune association).
// Les données d'essai sont écrites dans supabase/tests/.seed.json (codes PIN inclus).
// ⚠ Outil de test uniquement.
// ============================================================
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Comme PostgREST : les dates restent « 2026-12-28 » (pas d'objet Date décalé par le fuseau) et les bigint sont des nombres.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1182, (v) => (v === '{}' ? [] : v.slice(1, -1).split(','))); // date[] → ["2026-12-30"], comme PostgREST
pg.types.setTypeParser(20, (v) => Number(v));
const ici = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(ici, '.pgdata-local');
const PG_PORT = 54331, HTTP_PORT = 54330;

fs.rmSync(dataDir, { recursive: true, force: true });
const serveur = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: 'postgres', port: PG_PORT, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {} });
await serveur.initialise(); await serveur.start(); await serveur.createDatabase('local');
const db = new pg.Client({ host: 'localhost', port: PG_PORT, user: 'postgres', password: 'postgres', database: 'local' });
await db.connect();

await db.query(fs.readFileSync(path.join(ici, 'shim.sql'), 'utf8'));
const mig = path.join(ici, '..', 'migrations');
for (const f of fs.readdirSync(mig).sort()) await db.query(fs.readFileSync(path.join(mig, f), 'utf8'));

// ---- Données d'essai ----
const admin = (await db.query(`insert into auth.users (email) values ('essai@exemple.org') returning id`)).rows[0].id;
await db.query(`insert into auth.users (email) values ('nouvelle@exemple.org')`); // responsable sans association : assistant complet
const superId = (await db.query(`insert into auth.users (email) values ('plateforme@exemple.org') returning id`)).rows[0].id; // super-admin de la plateforme
await db.query('insert into plateforme_admins (user_id) values ($1)', [superId]);
const autreId = (await db.query(`insert into auth.users (email) values ('autre@exemple.org') returning id`)).rows[0].id; // admin d'une 2e association
await db.query(`insert into auth.users (email) values ('coadmin@exemple.org')`); // compte existant, à nommer co-admin
const comme = async (role, claims, sql, p = []) => {
  const c = new pg.Client({ host: 'localhost', port: PG_PORT, user: 'postgres', password: 'postgres', database: 'local' });
  await c.connect();
  try {
    await c.query('begin'); await c.query(`set local role ${role}`);
    await c.query(`select set_config('request.jwt.claims',$1,true)`, [JSON.stringify(claims)]);
    const r = await c.query(sql, p); await c.query('commit'); return r.rows;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { await c.end(); }
};
const adm = { sub: admin, role: 'authenticated' };
const [{ id: assoc }] = await comme('authenticated', adm, `select creer_association('Graines d''avenir','graines-davenir','Femmes et filles d''Okong','Okong','Cameroun') id`);
await db.query(`update associations set couleur_principale='#1f5a3a', couleur_secondaire='#5fa35a', couleur_accent='#c8892b', options = options || '{"assistant_termine": true}'::jsonb where id=$1`, [assoc]);
const seed = { slug: 'graines-davenir', membres: [] };
for (const [nom, tel, bureau] of [['Marie Ngo Bassa', '670112233', false], ['Julie Mbarga', '699445566', false], ['Pauline Eto', '655000111', true]]) {
  const m = (await db.query(`insert into membres (association_id, nom, telephone, acces_bureau) values ($1,$2,$3,$4) returning id`, [assoc, nom, tel, bureau])).rows[0].id;
  const [{ p }] = await comme('authenticated', adm, 'select generer_pin($1) p', [m]);
  seed.membres.push({ id: m, nom, telephone: tel, pin: p, bureau });
}
await comme('authenticated', { sub: autreId, role: 'authenticated' }, `select creer_association('Mamans solidaires','mamans-solidaires','Entraide de quartier','Bafoussam','Cameroun') id`);
fs.writeFileSync(path.join(ici, '.seed.json'), JSON.stringify(seed, null, 2));

// ---- Mini serveur HTTP ----
// Les jetons « responsable » sont de faux JWT (3 parties) dont la charge contient les claims ;
// le serveur les relit puis exécute chaque requête sous le rôle `authenticated` avec ces claims :
// la vraie RLS s'applique donc.
const MDP_ESSAI = 'essai-mdp-2026';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, prefer, accept, accept-profile, content-profile, x-upsert, cache-control, range',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'content-range',
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const envoyer = (res, code, corps, type = 'application/json') => {
  res.writeHead(code, { ...CORS, 'Content-Type': type });
  res.end(corps === undefined ? undefined : Buffer.isBuffer(corps) ? corps : JSON.stringify(corps));
};
const journal = [];
const fichiers = new Map(); // stockage en mémoire
const ID = /^[a-z_][a-z0-9_]*$/;

function claimsDe(req) {
  const m = (req.headers.authorization ?? '').match(/^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/);
  if (!m) return null;
  try { const c = JSON.parse(Buffer.from(m[2], 'base64url').toString()); return c.sub && c.exp * 1000 > Date.now() ? c : null; } catch { return null; }
}
const roleEtClaims = (req) => { const c = claimsDe(req); return c ? ['authenticated', c] : ['anon', {}]; };

async function session(email) {
  const u = (await db.query('select id, email from auth.users where email=$1', [email])).rows[0];
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', b64({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, exp }), 'signature-factice'].join('.');
  return { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r-' + u.id,
    user: { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } };
}

const codeHttp = (e) => (e.code === '23505' ? 409 : e.code === '42501' ? 403 : e.code === '23503' ? 409 : 400);
const erreurPg = (res, e) => envoyer(res, codeHttp(e), { code: e.code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null });

function filtres(url, debut = 1) {
  const clauses = [], valeurs = [];
  for (const [k, v] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'columns'].includes(k)) continue;
    if (!ID.test(k)) throw new Error('colonne invalide');
    const m = v.match(/^(eq|neq|gt|gte|lt|lte|in)\.(.*)$/);
    if (!m) throw new Error('filtre non géré : ' + v);
    if (m[1] !== 'in') { valeurs.push(m[2]); clauses.push(`"${k}" ${{ eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }[m[1]]} $${debut + valeurs.length - 1}`); }
    else { const liste = m[2].replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')); valeurs.push(liste); clauses.push(`"${k}"::text = any($${debut + valeurs.length - 1})`); }
  }
  return { where: clauses.length ? ' where ' + clauses.join(' and ') : '', valeurs };
}
// Écritures de tables : objets et tableaux → JSON (colonnes jsonb).
// Colonnes de type tableau Postgres (text[], date[]…) : PostgREST y range un tableau JSON tel quel.
const colsTableau = new Set((await db.query("select table_name || '.' || column_name as k from information_schema.columns where table_schema = 'public' and data_type = 'ARRAY'")).rows.map((r) => r.k));
const valeurPg = (v, table, col) => (v !== null && typeof v === 'object' ? (Array.isArray(v) && colsTableau.has(`${table.replace('public.', '')}.${col}`) ? v : JSON.stringify(v)) : v);
// Arguments de fonctions : tableaux de textes (uuid[]) tels quels, le reste en JSON (jsonb).
const valeurRpc = (v) => (v !== null && typeof v === 'object' && !(Array.isArray(v) && v.every((x) => typeof x === 'string')) ? JSON.stringify(v) : v);
async function rest(req, res, url, corps) {
  const [role, claims] = roleEtClaims(req);
  const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
  if (rpc) {
    const args = Object.entries(corps ?? {});
    for (const [k] of args) if (!ID.test(k)) return envoyer(res, 400, { message: 'argument invalide' });
    const sql = `select * from public.${rpc[1]}(${args.map(([k], i) => `${k} => $${i + 1}`).join(', ')})`;
    try {
      const lignes = await comme(role, claims, sql, args.map(([, v]) => valeurRpc(v)));
      const cols = lignes[0] ? Object.keys(lignes[0]) : [];
      return envoyer(res, 200, cols.length === 1 && cols[0] === rpc[1] ? lignes[0][rpc[1]] : lignes); // fonction scalaire → valeur seule
    } catch (e) { return erreurPg(res, e); }
  }
  const t = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
  if (!t) return envoyer(res, 404, { message: 'introuvable' });
  const table = `public.${t[1]}`;
  const veutRepresentation = (req.headers.prefer ?? '').includes('return=representation');
  const unique = (req.headers.accept ?? '').includes('vnd.pgrst.object');
  const repondre = (lignes, code = 200) => {
    if (unique) return lignes.length === 1 ? envoyer(res, code, lignes[0]) : envoyer(res, 406, { code: 'PGRST116', message: 'The result contains ' + lignes.length + ' rows' });
    return envoyer(res, code, lignes);
  };
  try {
    if (req.method === 'GET') {
      const f = filtres(url);
      const ordre = (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map((o) => { const [c, d] = o.split('.'); if (!ID.test(c)) throw new Error('tri'); return `"${c}" ${d === 'desc' ? 'desc' : 'asc'}`; });
      return repondre(await comme(role, claims, `select * from ${table}${f.where}${ordre.length ? ' order by ' + ordre.join(', ') : ''}${/^\d+$/.test(url.searchParams.get('limit') ?? '') ? ' limit ' + url.searchParams.get('limit') : ''}${/^\d+$/.test(url.searchParams.get('offset') ?? '') ? ' offset ' + url.searchParams.get('offset') : ''}`, f.valeurs));
    }
    if (req.method === 'POST') {
      const lignes = Array.isArray(corps) ? corps : [corps];
      const cols = [...new Set(lignes.flatMap((l) => Object.keys(l)))];
      if (!cols.every((c) => ID.test(c))) throw new Error('colonne invalide');
      const valeurs = [];
      const rangs = lignes.map((l) => '(' + cols.map((c) => (c in l ? (valeurs.push(valeurPg(l[c], table, c)),`$${valeurs.length}`) : 'default')).join(', ') + ')');
      const r = await comme(role, claims, `insert into ${table} (${cols.map((c) => `"${c}"`).join(', ')}) values ${rangs.join(', ')} returning *`, valeurs);
      return veutRepresentation ? repondre(r, 201) : envoyer(res, 201);
    }
    if (req.method === 'PATCH') {
      const cols = Object.keys(corps);
      if (!cols.every((c) => ID.test(c))) throw new Error('colonne invalide');
      const f = filtres(url, cols.length + 1);
      const r = await comme(role, claims, `update ${table} set ${cols.map((c, i) => `"${c}" = $${i + 1}`).join(', ')}${f.where} returning *`, [...cols.map((c) => valeurPg(corps[c], table, c)),...f.valeurs]);
      return veutRepresentation ? repondre(r) : envoyer(res, 204);
    }
    if (req.method === 'DELETE') {
      const f = filtres(url);
      const r = await comme(role, claims, `delete from ${table}${f.where} returning *`, f.valeurs);
      return veutRepresentation ? repondre(r) : envoyer(res, 204);
    }
  } catch (e) { return erreurPg(res, e); }
  return envoyer(res, 405, {});
}

function partieFichier(buf, typeContenu) {
  const bord = typeContenu.match(/boundary=(.+)$/)?.[1];
  if (!bord) return buf;
  const delim = Buffer.from('--' + bord);
  let pos = buf.indexOf(delim);
  while (pos !== -1) {
    const suite = buf.indexOf(delim, pos + delim.length);
    if (suite === -1) break;
    const part = buf.subarray(pos + delim.length + 2, suite - 2); // retire \r\n avant/après
    const finEntetes = part.indexOf('\r\n\r\n');
    if (finEntetes !== -1 && part.subarray(0, finEntetes).toString().includes('filename')) return part.subarray(finEntetes + 4);
    pos = suite;
  }
  return null;
}

async function stockage(req, res, url, brut) {
  const [role, claims] = roleEtClaims(req);
  const dep = url.pathname.match(/^\/storage\/v1\/object\/(logos)\/(.+)$/);
  if (dep && (req.method === 'POST' || req.method === 'PUT')) {
    const nom = decodeURIComponent(dep[2]);
    const octets = partieFichier(brut, req.headers['content-type'] ?? '');
    if (!octets) return envoyer(res, 400, { message: 'fichier absent' });
    try {
      const maj = await comme(role, claims, `update storage.objects set name = name where bucket_id = 'logos' and name = $1 returning 1`, [nom]);
      if (!maj.length) await comme(role, claims, `insert into storage.objects (bucket_id, name) values ('logos', $1)`, [nom]);
      fichiers.set(nom, octets);
      return envoyer(res, 200, { Key: `logos/${nom}`, Id: crypto.randomUUID() });
    } catch (e) { return envoyer(res, 403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }); }
  }
  const lect = url.pathname.match(/^\/storage\/v1\/object\/public\/logos\/(.+)$/);
  if (lect && req.method === 'GET') {
    const f = fichiers.get(decodeURIComponent(lect[1]));
    return f ? envoyer(res, 200, f, 'image/png') : envoyer(res, 404, { message: 'introuvable' });
  }
  return envoyer(res, 404, {});
}

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { ...CORS, 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? CORS['Access-Control-Allow-Headers'] }); return res.end(); }
  const morceaux = []; for await (const c of req) morceaux.push(c);
  const brut = Buffer.concat(morceaux);
  const url = new URL(req.url, 'http://local');
  journal.push(`${req.method} ${url.pathname}`);
  const json = (req.headers['content-type'] ?? '').includes('json') && brut.length ? JSON.parse(brut.toString()) : {};
  try {
    const m = url.pathname.match(/^\/rest\/v1\/rpc\/(infos_connexion|liste_connexion)$/);
    if (m) return envoyer(res, 200, await comme('anon', {}, `select * from ${m[1]}($1)`, [json.p_slug])); // écran de connexion (anonyme)
    if (url.pathname.startsWith('/rest/v1/')) return rest(req, res, url, json);
    if (url.pathname.startsWith('/storage/v1/')) return stockage(req, res, url, brut);

    if (url.pathname === '/functions/v1/member-login') {
      const [{ j }] = await comme('service_role', { role: 'service_role' }, 'select connexion_membre($1,$2,$3,$4) j', [json.slug, json.membre_id ?? null, json.telephone ?? null, json.pin]);
      if (!j.ok) return envoyer(res, j.erreur === 'bloque' ? 429 : 401, j);
      const exp = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
      return envoyer(res, 200, { access_token: ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', b64({ sub: j.membre_id, role: 'authenticated', aud: 'authenticated', type: 'membre', association_id: j.association_id, pv: (await db.query('select pin_version from membre_secrets where membre_id=$1', [j.membre_id])).rows[0].pin_version, exp }), 'signature-factice'].join('.'), expires_at: exp, membre_id: j.membre_id, association_id: j.association_id, acces_bureau: j.acces_bureau });
    }
    if (url.pathname === '/functions/v1/inviter-admin') { // imite l'Edge Function : seul un admin principal invite ; le compte est créé s'il n'existe pas
      const c = claimsDe(req);
      if (!c) return envoyer(res, 401, { erreur: 'non_connecte' });
      if ((await db.query(`select 1 from association_admins where user_id=$1 and role='admin'`, [c.sub])).rowCount === 0) return envoyer(res, 403, { erreur: 'interdit' });
      const mail = String(json.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return envoyer(res, 400, { erreur: 'email' });
      await db.query('insert into auth.users (email) values ($1) on conflict (email) do nothing', [mail]);
      return envoyer(res, 200, { ok: true });
    }
    if (url.pathname === '/auth/v1/token') {
      const mode = url.searchParams.get('grant_type');
      if (mode === 'password') {
        const ok = json.password === MDP_ESSAI && (await db.query('select 1 from auth.users where email=$1', [json.email])).rowCount === 1;
        return ok ? envoyer(res, 200, await session(json.email)) : envoyer(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
      }
      if (mode === 'refresh_token') {
        const u = (await db.query('select email from auth.users where id=$1', [String(json.refresh_token).slice(2)])).rows[0];
        return u ? envoyer(res, 200, await session(u.email)) : envoyer(res, 400, { error: 'invalid_grant' });
      }
    }
    if (url.pathname === '/auth/v1/signup') {
      const mail = String(json.email ?? '').trim().toLowerCase();
      if ((await db.query('select 1 from auth.users where email=$1', [mail])).rowCount) return envoyer(res, 422, { code: 'user_already_exists', msg: 'User already registered' });
      await db.query('insert into auth.users (email) values ($1)', [mail]);
      return envoyer(res, 200, await session(mail)); // confirmation d'e-mail désactivée sur le faux serveur : session ouverte tout de suite
    }
    if (url.pathname === '/auth/v1/logout') return envoyer(res, 204);
    if (url.pathname === '/auth/v1/recover') return envoyer(res, 200, {});
    if (url.pathname === '/auth/v1/user') { const c = claimsDe(req); return c ? envoyer(res, 200, { id: c.sub, email: c.email, aud: 'authenticated', role: 'authenticated' }) : envoyer(res, 401, {}); }
    if (url.pathname === '/__journal') return envoyer(res, 200, journal);
    return envoyer(res, 404, {});
  } catch (e) { return envoyer(res, 500, { message: e.message }); }
}).listen(HTTP_PORT, () => console.log(`Faux Supabase prêt sur http://localhost:${HTTP_PORT}`));

process.on('SIGINT', async () => { await serveur.stop(); process.exit(0); });
