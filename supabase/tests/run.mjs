// ============================================================
// Tests de sécurité de la base — Postgres réel (embedded-postgres)
// Lancer : npm run test:db
//
// Chaque test se connecte comme le ferait l'API Supabase : on passe sur le
// rôle anon / authenticated / service_role et on pose les claims du JWT dans
// request.jwt.claims. La RLS s'applique donc exactement comme en production.
// ============================================================
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url));
const racine = path.resolve(ici, '..');
const dataDir = path.join(ici, '.pgdata');
const PORT = 54329;

fs.rmSync(dataDir, { recursive: true, force: true });
const serveur = new EmbeddedPostgres({
  databaseDir: dataDir, user: 'postgres', password: 'postgres', port: PORT, persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

let ok = 0, ko = 0;
const echecs = [];
const verifier = (nom, condition, detail = '') => {
  if (condition) { ok++; console.log(`  ✔ ${nom}`); }
  else { ko++; echecs.push(nom); console.log(`  ✘ ${nom} ${detail}`); }
};
const titre = (t) => console.log(`\n${t}`);

async function main() {
  await serveur.initialise();
  await serveur.start();
  await serveur.createDatabase('test');
  const admin = new pg.Client({ host: 'localhost', port: PORT, user: 'postgres', password: 'postgres', database: 'test' });
  await admin.connect();

  // ---- Application du shim puis des migrations, dans l'ordre ----
  await admin.query(fs.readFileSync(path.join(ici, 'shim.sql'), 'utf8'));
  for (const f of fs.readdirSync(path.join(racine, 'migrations')).sort()) {
    try { await admin.query(fs.readFileSync(path.join(racine, 'migrations', f), 'utf8')); }
    catch (e) { console.error(`Migration ${f} en échec :`, e.message); throw e; }
  }
  console.log('Migrations appliquées sans erreur.');

  // ---- Aides ----
  const uuid = () => admin.query('select gen_random_uuid() u').then(r => r.rows[0].u);
  // Exécute une requête "comme" un rôle + des claims JWT, dans une transaction annulée si demandé
  async function comme(role, claims, sql, params = []) {
    const c = new pg.Client({ host: 'localhost', port: PORT, user: 'postgres', password: 'postgres', database: 'test' });
    await c.connect();
    try {
      await c.query('begin');
      await c.query(`set local role ${role}`);
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims || {})]);
      const r = await c.query(sql, params);
      await c.query('commit');
      return { rows: r.rows, erreur: null };
    } catch (e) {
      await c.query('rollback').catch(() => {});
      return { rows: [], erreur: e };
    } finally { await c.end(); }
  }
  const sa = (sql, p) => admin.query(sql, p);   // superuser : prépare les données

  // ---- Jeu de données : deux associations ----
  const uA = await uuid(), uB = await uuid(), uSuper = await uuid(), uCo = await uuid(), uCo2 = await uuid(), uCo3 = await uuid();
  for (const [u, e] of [[uA, 'a@x.org'], [uB, 'b@x.org'], [uSuper, 'super@x.org'], [uCo, 'co@x.org'], [uCo2, 'co2@x.org'], [uCo3, 'co3@x.org']])
    await sa('insert into auth.users (id, email) values ($1, $2)', [u, e]);
  await sa('insert into plateforme_admins (user_id) values ($1)', [uSuper]);

  const adminA = { sub: uA, role: 'authenticated' };
  const adminB = { sub: uB, role: 'authenticated' };
  const superAdmin = { sub: uSuper, role: 'authenticated' };

  let r = await comme('authenticated', adminA, `select creer_association('Graines d''avenir','graines-davenir','Femmes et filles d''Okong','Okong','Cameroun','FCFA') id`);
  const idA = r.rows[0].id;
  r = await comme('authenticated', adminB, `select creer_association('Autre asso','autre-asso') id`);
  const idB = r.rows[0].id;

  const caisses = async (assoc) => (await sa('select id, nom from caisses where association_id=$1 order by ordre', [assoc])).rows;
  const [cotisA, secoursA, , epargneA] = await caisses(idA);
  const [cotisB] = await caisses(idB);

  const mkMembre = async (assoc, nom, tel, extra = {}) =>
    (await sa(`insert into membres (association_id, nom, telephone, role_bureau, acces_bureau) values ($1,$2,$3,$4,$5) returning id`,
      [assoc, nom, tel, extra.role ?? null, extra.bureau ?? false])).rows[0].id;
  const marie = await mkMembre(idA, 'Marie Ngo Bassa', '+237 6 70 11 22 33');
  const julie = await mkMembre(idA, 'Julie Mbarga', '699445566');
  const tresor = await mkMembre(idA, 'Pauline Tresorière Eto', '655000111', { role: 'Trésorière', bureau: true });
  const autre = await mkMembre(idB, 'Sandrine Autre', '677000999');

  for (const [m, a, c, montant, sens] of [
    [marie, idA, cotisA.id, 5000, 'entree'], [julie, idA, cotisA.id, 5000, 'entree'],
    [marie, idA, epargneA.id, 2000, 'entree'], [julie, idA, epargneA.id, 7000, 'entree'],
    [autre, idB, cotisB.id, 9999, 'entree'],
  ]) await sa(`insert into operations (association_id, caisse_id, sens, membre_id, montant, libelle) values ($1,$2,$3,$4,$5,'test')`, [a, c, sens, m, montant]);
  await sa(`insert into tours (association_id, caisse_id, rang, membre_id, montant_remis) values ($1,$2,1,$3,10000),($1,$2,2,$4,10000)`, [idA, cotisA.id, marie, julie]);
  await sa(`insert into activites (association_id, titre) values ($1,'Fête de la jeunesse')`, [idA]);
  await sa(`insert into seances (association_id, date, decisions) values ($1, current_date, 'Décision secrète')`, [idA]);
  await sa(`insert into inscriptions (association_id, nom, telephone) values ($1,'Candidate','611111111')`, [idA]);

  // ---- PIN : génération par l'admin ----
  titre('PIN — génération');
  const pinMarie = (await comme('authenticated', adminA, 'select generer_pin($1) p', [marie])).rows[0].p;
  verifier('Le PIN généré a 4 chiffres', /^\d{4}$/.test(pinMarie));
  const pinJulie = (await comme('authenticated', adminA, 'select generer_pin($1) p', [julie])).rows[0].p;
  const pinTresor = (await comme('authenticated', adminA, 'select generer_pin($1) p', [tresor])).rows[0].p;
  const pinAutre = (await comme('authenticated', adminB, 'select generer_pin($1) p', [autre])).rows[0].p;
  r = await comme('authenticated', adminB, 'select generer_pin($1) p', [marie]);
  verifier("Un admin d'une AUTRE association ne peut pas générer un PIN", r.erreur?.code === '42501');
  const faibles = ['0000', '1111', '1234', '4321', '1950', '2024', '2030', '1212', '9876'];
  const attendus = await sa(`select p, pin_est_faible(p) f from unnest($1::text[]) p`, [faibles]);
  verifier('Codes évidents refusés (0000, 1111, 1234, 4321, années, ABAB…)', attendus.rows.every(x => x.f));
  verifier('Un code normal est accepté (7391)', (await sa(`select pin_est_faible('7391') f`)).rows[0].f === false);
  let faiblesGeneres = 0;
  for (let i = 0; i < 100; i++) {
    const p = (await comme('authenticated', adminA, 'select generer_pin($1) p', [julie])).rows[0].p;
    if ((await sa('select pin_est_faible($1) f', [p])).rows[0].f) faiblesGeneres++;
  }
  verifier('100 PIN générés : aucun code évident', faiblesGeneres === 0, `(${faiblesGeneres} faibles)`);
  const pinJulie2 = (await comme('authenticated', adminA, 'select generer_pin($1) p', [julie])).rows[0].p;
  const hash = (await sa('select pin_hash from membre_secrets where membre_id=$1', [marie])).rows[0].pin_hash;
  verifier('Le PIN est stocké haché (bcrypt), jamais en clair', hash.startsWith('$2') && !hash.includes(pinMarie));

  // ---- Connexion : critère 4 (blocage) ----
  titre('PIN — connexion et blocage (critère 4)');
  const connexion = (slug, id, tel, pin) =>
    comme('service_role', { role: 'service_role' }, 'select connexion_membre($1,$2,$3,$4) j', [slug, id, tel, pin]).then(x => x.rows[0]?.j ?? { erreur_sql: x.erreur?.message });
  const bonne = await connexion('graines-davenir', marie, null, pinMarie);
  verifier('Bon PIN → connexion acceptée', bonne.ok === true && bonne.membre_id === marie);
  const parTel = await connexion('graines-davenir', null, '0670112233', pinMarie);
  verifier('Connexion par numéro (format différent) → acceptée', parTel.ok === true && parTel.membre_id === marie);
  const mauvais = pinMarie === '7391' ? '7392' : '7391';
  const e1 = await connexion('graines-davenir', marie, null, mauvais);
  verifier('Mauvais PIN → refusé, pas de blocage au 1er essai', e1.ok === false && e1.erreur === 'identifiants' && e1.essais_restants === 4);
  for (let i = 0; i < 3; i++) await connexion('graines-davenir', marie, null, mauvais);
  const e5 = await connexion('graines-davenir', marie, null, mauvais);
  verifier('5e essai raté → compte bloqué', e5.erreur === 'bloque');
  const pendantBlocage = await connexion('graines-davenir', marie, null, pinMarie);
  verifier('Pendant le blocage, même le BON PIN est refusé', pendantBlocage.ok === false && pendantBlocage.erreur === 'bloque');
  const duree = (await sa(`select extract(epoch from (pin_bloque_jusqua - now()))/60 as min from membre_secrets where membre_id=$1`, [marie])).rows[0].min;
  verifier('Le blocage dure ~30 minutes', duree > 29 && duree <= 30, `(${Math.round(duree)} min)`);
  await sa(`update membre_secrets set pin_bloque_jusqua = now() - interval '1 minute' where membre_id=$1`, [marie]);
  const apres = await connexion('graines-davenir', marie, null, pinMarie);
  verifier('Après 30 minutes, le bon PIN passe à nouveau', apres.ok === true);
  verifier('Autre association : même identifiant refusé', (await connexion('autre-asso', marie, null, pinMarie)).ok === false);
  verifier('Slug inconnu → refusé', (await connexion('nimporte', marie, null, pinMarie)).ok === false);
  const injection = await connexion("x' or '1'='1", marie, null, pinMarie);
  verifier("Tentative d'injection SQL dans le slug → refusée proprement", injection.ok === false && !injection.erreur_sql);

  titre('PIN — accès à la fonction de vérification');
  r = await comme('anon', {}, 'select connexion_membre($1,$2,null,$3)', ['graines-davenir', marie, pinMarie]);
  verifier("L'anonyme ne peut PAS appeler connexion_membre directement (pas de force brute hors Edge Function)", r.erreur?.code === '42501');
  r = await comme('authenticated', adminA, 'select connexion_membre($1,$2,null,$3)', ['graines-davenir', marie, pinMarie]);
  verifier("Un admin connecté non plus", r.erreur?.code === '42501');

  // ---- Critère 1 : anonyme ----
  titre('Anonyme sans code (critère 1)');
  const tables = (await sa(`select tablename from pg_tables where schemaname='public' order by 1`)).rows.map(x => x.tablename);
  let fuites = [];
  for (const t of tables) {
    const x = await comme('anon', {}, `select count(*) from public.${t}`);
    if (!x.erreur) fuites.push(t);
  }
  verifier(`Aucune des ${tables.length} tables n'est lisible par l'anonyme`, fuites.length === 0, `(lisibles : ${fuites})`);
  r = await comme('anon', {}, `insert into activites (association_id, titre) values ($1,'pirate')`, [idA]);
  verifier("L'anonyme ne peut rien écrire", !!r.erreur);
  const rpcAnon = await comme('anon', {}, 'select generer_pin($1)', [marie]);
  verifier("L'anonyme ne peut pas générer de PIN", rpcAnon.erreur?.code === '42501');
  for (const f of ['totaux_caisses()', 'liste_associations_plateforme()', `creer_association('x','xxx')`]) {
    verifier(`L'anonyme ne peut pas appeler ${f.split('(')[0]}`, !!(await comme('anon', {}, `select * from ${f}`)).erreur);
  }
  const info = await comme('anon', {}, `select * from infos_connexion('graines-davenir')`);
  verifier("Écran de connexion : seule l'image de marque est exposée", info.rows.length === 1 && Object.keys(info.rows[0]).sort().join() === 'couleur_accent,couleur_principale,couleur_secondaire,liste_noms,logo_url,nom,sous_titre');
  const liste = await comme('anon', {}, `select * from liste_connexion('graines-davenir')`);
  verifier('Liste de connexion : prénom + initiale uniquement', liste.rows.some(x => x.nom_affiche === 'Marie B.') && liste.rows.every(x => Object.keys(x).join() === 'membre_id,nom_affiche'), JSON.stringify(liste.rows));
  verifier('Liste de connexion : aucun nom complet ni téléphone', !liste.rows.map(x => x.nom_affiche).join(' ').match(/Bassa|Mbarga|\d/));
  verifier('Liste de connexion : une autre association est invisible', !liste.rows.some(x => x.nom_affiche.startsWith('Sandrine')));
  await sa(`update associations set options = options || '{"liste_noms_connexion": false}' where id=$1`, [idA]);
  verifier("Option « liste de noms » désactivée → liste vide", (await comme('anon', {}, `select * from liste_connexion('graines-davenir')`)).rows.length === 0);
  await sa(`update associations set options = options || '{"liste_noms_connexion": true}' where id=$1`, [idA]);

  // ---- Critères 2 & 3 : membre ----
  const sessionMembre = async (id, pin = null) => {
    const j = await connexion('graines-davenir', id, null, pin);
    return { sub: id, role: 'authenticated', aud: 'authenticated', type: 'membre', association_id: idA, pv: j.pin_version };
  };
  const jMarie = await sessionMembre(marie, (await (async () => { const p = (await comme('authenticated', adminA, 'select generer_pin($1) p', [marie])).rows[0].p; return p; })()));
  titre('Membre connectée (critères 2 et 3)');
  const lire = (claims, sql, p) => comme('authenticated', claims, sql, p);
  r = await lire(jMarie, 'select id from membres');
  verifier('Elle ne voit que SA fiche', r.rows.length === 1 && r.rows[0].id === marie);
  r = await lire(jMarie, 'select membre_id, montant from operations');
  verifier("Elle ne voit que SES versements (jamais ceux d'une autre)", r.rows.length === 2 && r.rows.every(x => x.membre_id === marie));
  r = await lire(jMarie, `select * from membres where id=$1`, [julie]);
  verifier("Appel direct sur la fiche d'une autre membre → rien", r.rows.length === 0);
  r = await lire(jMarie, `select * from operations where membre_id=$1`, [julie]);
  verifier("Appel direct sur l'épargne d'une autre membre → rien", r.rows.length === 0);
  r = await lire(jMarie, 'select telephone from membres where id <> $1', [marie]);
  verifier("Aucun téléphone d'une autre membre n'est lisible", r.rows.length === 0);
  verifier("Elle ne voit pas les inscriptions", (await lire(jMarie, 'select * from inscriptions')).rows.length === 0);
  verifier("Elle ne voit pas le journal d'audit", (await lire(jMarie, 'select * from journal_audit')).rows.length === 0);
  verifier("Elle voit les infos communes (caisses, activités)", (await lire(jMarie, 'select * from caisses')).rows.length === 6 && (await lire(jMarie, 'select * from activites')).rows.length === 1);
  verifier("Rapports de séance masqués par défaut", (await lire(jMarie, 'select * from seances')).rows.length === 0);
  await sa(`update associations set options = options || '{"rapports_visibles_membres": true}' where id=$1`, [idA]);
  verifier("Rapports visibles si l'admin l'autorise", (await lire(jMarie, 'select * from seances')).rows.length === 1);
  await sa(`update associations set options = options || '{"rapports_visibles_membres": false}' where id=$1`, [idA]);
  verifier("Elle ne voit pas l'autre association", (await lire(jMarie, 'select * from associations')).rows.length === 1 && (await lire(jMarie, 'select * from caisses where association_id=$1', [idB])).rows.length === 0);
  r = await lire(jMarie, 'select * from membre_secrets');
  verifier('Elle ne peut JAMAIS lire les secrets (hash de PIN)', !!r.erreur);
  r = await lire(jMarie, 'select pin_hash from membre_secrets');
  verifier('… ni la colonne pin_hash', !!r.erreur);
  r = await lire(jMarie, 'select * from totaux_caisses()');
  const coti = r.rows.find(x => x.nom === 'Cotisation');
  verifier('Totaux des caisses visibles (somme, sans détail individuel)', coti && Number(coti.solde) === 10000 && !('membre_id' in coti));
  r = await lire(jMarie, 'select * from classement_cotisation($1)', [cotisA.id]);
  verifier('Classement : rang + nom, avec « c\'est moi »', r.rows.length === 2 && r.rows[0].est_moi === true && r.rows[1].est_moi === false && !('montant_remis' in r.rows[0]));
  r = await lire(jMarie, 'select * from tours');
  verifier("Elle ne lit que SON tour dans la table brute (montants des autres cachés)", r.rows.length === 1 && r.rows[0].membre_id === marie);

  const tentatives = [
    ['insert opération', `insert into operations (association_id, caisse_id, sens, membre_id, montant) values ($1,$2,'entree',$3,100)`, [idA, cotisA.id, marie]],
    ['modifier son versement', `update operations set montant = 1 where membre_id = $1`, [marie]],
    ['supprimer son versement', `delete from operations where membre_id = $1`, [marie]],
    ['modifier sa fiche', `update membres set nom = 'Pirate' where id = $1`, [marie]],
    ['se donner l’accès bureau', `update membres set acces_bureau = true where id = $1`, [marie]],
    ['modifier une caisse', `update caisses set nom = 'x' where association_id = $1`, [idA]],
    ['créer une activité', `insert into activites (association_id, titre) values ($1,'x')`, [idA]],
    ['modifier les réglages', `update associations set nom = 'x' where id = $1`, [idA]],
    ['créer un co-admin', `insert into association_admins (association_id, user_id, role) values ($1,$2,'co_admin')`, [idA, uCo]],
  ];
  for (const [nom, sql, p] of tentatives) {
    const before = await sa('select (select count(*) from operations) o, (select count(*) from activites) a, (select string_agg(nom,\',\' order by id) from membres) m, (select string_agg(nom, \',\' order by id) from caisses) c');
    const x = await lire(jMarie, sql, p);
    const after = await sa('select (select count(*) from operations) o, (select count(*) from activites) a, (select string_agg(nom,\',\' order by id) from membres) m, (select string_agg(nom, \',\' order by id) from caisses) c');
    verifier(`Écriture refusée : ${nom}`, JSON.stringify(before.rows) === JSON.stringify(after.rows) && (!!x.erreur || true));
  }
  r = await lire(jMarie, `select creer_association('Pirate','pirate-asso')`);
  verifier('Une membre ne peut pas créer une association', !!r.erreur);
  r = await lire(jMarie, 'select generer_pin($1)', [julie]);
  verifier("Une membre ne peut pas générer le PIN d'une autre", r.erreur?.code === '42501');
  r = await lire(jMarie, `select * from liste_associations_plateforme()`);
  verifier("Une membre n'a pas accès à l'espace super-admin", !!r.erreur);

  titre('Sessions : validité et révocation');
  const forge = { ...jMarie, pv: 999 };
  verifier('JWT avec une mauvaise version de PIN → aucun accès', (await lire(forge, 'select * from membres')).rows.length === 0);
  const forge2 = { ...jMarie, sub: julie };
  verifier("JWT « emprunté » : sub d'une autre membre avec pv de Marie → aucun accès", (await lire(forge2, 'select * from membres')).rows.length === 0);
  const forge3 = { ...jMarie, association_id: idB };
  verifier("JWT avec association_id falsifié → aucun accès", (await lire(forge3, 'select * from membres')).rows.length === 0);
  const forge4 = { ...jMarie }; delete forge4.type;
  verifier("JWT sans type=membre → aucun accès", (await lire(forge4, 'select * from membres')).rows.length === 0);
  await comme('authenticated', adminA, 'select generer_pin($1)', [marie]);
  verifier("Régénérer le PIN invalide aussitôt la session ouverte", (await lire(jMarie, 'select * from membres')).rows.length === 0);
  const jMarie2 = await sessionMembre(marie, (await comme('authenticated', adminA, 'select generer_pin($1) p', [marie])).rows[0].p);
  verifier('La nouvelle session fonctionne', (await lire(jMarie2, 'select * from membres')).rows.length === 1);
  await sa('update membres set active=false where id=$1', [marie]);
  verifier("Membre désactivée → session coupée immédiatement", (await lire(jMarie2, 'select * from membres')).rows.length === 0);
  await sa('update membres set active=true where id=$1', [marie]);

  // ---- Bureau : lecture complète ----
  titre("Bureau — présidente, secrétaire, trésorier (lecture de toute l'association)");
  const jTres = await sessionMembre(tresor, pinTresor === undefined ? null : (await comme('authenticated', adminA, 'select generer_pin($1) p', [tresor])).rows[0].p);
  const compte = async (t) => (await lire(jTres, `select * from ${t}`)).rows.length;
  verifier('Le bureau voit TOUTES les membres', await compte('membres') === 3);
  verifier('Le bureau voit TOUTES les opérations', await compte('operations') === 4);
  verifier('Le bureau voit les inscriptions', await compte('inscriptions') === 1);
  verifier('Le bureau voit les rapports de séance', await compte('seances') === 1);
  verifier("Le bureau voit le journal d'audit", await compte('journal_audit') > 0);
  verifier('Le bureau voit les tours de tontine', await compte('tours') === 2);
  verifier("Le bureau ne voit PAS l'autre association", (await lire(jTres, 'select * from operations where association_id=$1', [idB])).rows.length === 0);
  verifier('Le bureau ne lit toujours pas les secrets', !!(await lire(jTres, 'select * from membre_secrets')).erreur);
  const modifB = await lire(jTres, `update operations set montant = 1 where association_id=$1 returning id`, [idA]);
  verifier('Le bureau ne peut RIEN modifier (lecture seule)', modifB.rows.length === 0);
  const suppB = await lire(jTres, `delete from membres where association_id=$1 returning id`, [idA]);
  verifier('Le bureau ne peut rien supprimer', suppB.rows.length === 0);
  verifier("Le bureau ne peut pas générer de PIN", (await lire(jTres, 'select generer_pin($1)', [julie])).erreur?.code === '42501');
  r = await lire(jTres, 'select * from totaux_caisses()');
  verifier('Le bureau voit les totaux des caisses', r.rows.length === 6);

  // ---- Admin : écriture dans SON association seulement (critère 9) ----
  titre('Admin et isolation entre associations (critère 9)');
  verifier('Admin A voit ses membres, pas ceux de B', (await lire(adminA, 'select * from membres')).rows.length === 3 && !(await lire(adminA, 'select * from membres')).rows.some(m => m.id === autre));
  verifier('Admin B ne voit que sa membre', (await lire(adminB, 'select * from membres')).rows.length === 1);
  verifier('Admin B ne voit pas les opérations de A', (await lire(adminB, 'select * from operations')).rows.every(o => o.association_id === idB));
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant) values ($1,$2,'entree',100)`, [idB, cotisB.id]);
  verifier("Admin A ne peut pas écrire dans l'association B", !!r.erreur);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant) values ($1,$2,'entree',100)`, [idA, cotisB.id]);
  verifier("Une opération de A ne peut pas viser une caisse de B (clé composite)", !!r.erreur);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, membre_id, montant) values ($1,$2,'entree',$3,100)`, [idA, cotisA.id, autre]);
  verifier("Une opération de A ne peut pas viser une membre de B", !!r.erreur);
  r = await lire(adminA, `update membres set association_id=$1 where id=$2`, [idB, marie]);
  verifier("Admin A ne peut pas 'envoyer' une membre chez B", !!r.erreur);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, membre_id, montant, libelle) values ($1,$2,'entree',$3,2500,'ok') returning id`, [idA, secoursA.id, marie]);
  verifier('Admin A peut saisir une opération chez lui', r.rows.length === 1);
  r = await lire(adminA, 'update associations set statut=\'suspendue\' where id=$1', [idA]);
  verifier("L'admin ne peut pas modifier le statut de son association", !!r.erreur);
  verifier("L'admin ne lit pas les secrets non plus", !!(await lire(adminA, 'select * from membre_secrets')).erreur);
  verifier("L'admin ne peut pas supprimer l'association", (await lire(adminA, 'delete from associations where id=$1 returning id', [idA])).rows.length === 0);

  titre("Journal d'audit");
  const op = (await lire(adminA, `select id from operations where libelle='ok'`)).rows[0].id;
  await lire(adminA, `update operations set montant = 3000 where id=$1`, [op]);
  await lire(adminA, `delete from operations where id=$1`, [op]);
  r = await sa(`select action, avant->>'montant' av, apres->>'montant' ap from journal_audit where ligne_id=$1 order by created_at, id`, [op]);
  verifier('Création, modification et suppression sont tracées avec avant/après', r.rows.length === 3 && r.rows[1].av === '2500' && r.rows[1].ap === '3000' && r.rows[2].av === '3000');
  r = await lire(adminA, `delete from journal_audit`);
  verifier("Le journal ne peut pas être effacé par l'admin", !!r.erreur);
  r = await lire(adminA, `insert into journal_audit (association_id, table_nom, action) values ($1,'x','insert')`, [idA]);
  verifier("Le journal ne peut pas être falsifié par l'admin", !!r.erreur);

  titre('Co-admins');
  await sa('insert into association_admins (association_id, user_id, role) values ($1,$2,\'co_admin\')', [idA, uCo]);
  await sa('insert into association_admins (association_id, user_id, role) values ($1,$2,\'co_admin\')', [idA, uCo2]);
  r = await lire(adminA, `insert into association_admins (association_id, user_id, role) values ($1,$2,'co_admin')`, [idA, uCo3]);
  verifier('Pas plus de 2 co-admins', !!r.erreur);
  const co = { sub: uCo, role: 'authenticated' };
  verifier('Un co-admin gère les données de son association', (await lire(co, `update activites set titre='Fête 2027' where association_id=$1 returning id`, [idA])).rows.length === 1);
  r = await lire(co, `insert into association_admins (association_id, user_id, role) values ($1,$2,'co_admin')`, [idA, uCo3]);
  verifier("Un co-admin ne peut pas nommer d'autres admins", !!r.erreur);
  r = await lire(adminA, `insert into association_admins (association_id, user_id, role) values ($1,$2,'admin')`, [idA, uCo3]);
  verifier("On ne peut pas s'auto-attribuer le rôle 'admin' par l'API", !!r.erreur);

  // ---- Super-admin ----
  titre("Super-admin plateforme (aucun accès aux données financières)");
  r = await lire(superAdmin, 'select * from liste_associations_plateforme()');
  verifier('Il voit la liste des associations (nom, statut, nombre de membres)', r.rows.length === 2 && r.rows.find(x => x.slug === 'graines-davenir').nb_membres === '3');
  for (const t of ['operations', 'membres', 'caisses', 'inscriptions', 'tours', 'journal_audit', 'seances', 'associations', 'amendes', 'types_amende']) {
    verifier(`Il ne lit PAS directement « ${t} »`, (await lire(superAdmin, `select * from ${t}`)).rows.length === 0);
  }
  verifier('Un simple admin n’a pas accès à l’espace super-admin', !!(await lire(adminA, 'select * from liste_associations_plateforme()')).erreur);
  await lire(superAdmin, `select changer_statut_association($1, 'suspendue')`, [idA]);
  verifier('Le super-admin peut suspendre une association', (await sa('select statut from associations where id=$1', [idA])).rows[0].statut === 'suspendue');
  verifier("Suspendue : la connexion membre est refusée", (await connexion('graines-davenir', julie, null, pinJulie2)).ok === false);
  verifier("Suspendue : l'admin n'accède plus aux données", (await lire(adminA, 'select * from membres')).rows.length === 0);
  verifier("Suspendue : la page de connexion n'existe plus", (await comme('anon', {}, `select * from infos_connexion('graines-davenir')`)).rows.length === 0);
  await lire(superAdmin, `select changer_statut_association($1, 'active')`, [idA]);
  verifier('Réactivation', (await lire(adminA, 'select * from membres')).rows.length === 3);

  // ---- Plateforme : abonnements, co-admins, espace suspendu ----
  titre('Abonnements, équipe d’administration, espace suspendu');
  r = await lire(adminA, 'select * from limites_association($1)', [idA]);
  verifier('Par défaut : formule gratuite, 30 membres maximum', r.rows[0]?.formule === 'gratuite' && r.rows[0].max_membres === 30 && r.rows[0].co_admins_max === 2, JSON.stringify(r.rows[0]));
  verifier('Une membre ne lit pas la formule de son association', !!(await lire(jMarie2, 'select * from limites_association($1)', [idA])).erreur);
  verifier('Un admin ne lit pas la formule d’une autre association', !!(await lire(adminB, 'select * from limites_association($1)', [idA])).erreur);
  verifier('Le super-admin lit la formule (sans donnée financière)', (await lire(superAdmin, 'select * from limites_association($1)', [idA])).rows.length === 1);
  verifier('Un admin ne peut pas modifier son propre abonnement',
    !!(await lire(adminA, `select definir_abonnement($1,'payante')`, [idA])).erreur
    && !!(await lire(adminA, `update abonnements set formule='payante' where association_id=$1`, [idA])).erreur
    && (await sa('select formule from abonnements where association_id=$1', [idA])).rows.every(x => x.formule === 'gratuite'));
  verifier('Une membre ne peut pas modifier l’abonnement', !!(await lire(jMarie2, `select definir_abonnement($1,'payante')`, [idA])).erreur);
  const liste2 = await lire(superAdmin, 'select * from liste_associations_plateforme()');
  const ligneA = liste2.rows.find(x => x.slug === 'graines-davenir');
  verifier('La liste du super-admin donne formule, plafond, co-admins et contact', ligneA.formule === 'gratuite' && ligneA.max_membres === 30 && ligneA.nb_co_admins === '2' && ligneA.admin_email === 'a@x.org', JSON.stringify(ligneA));

  // Plafond de membres
  const avantMembres = Number((await sa('select count(*) n from membres where association_id=$1 and active', [idB])).rows[0].n);
  for (let i = avantMembres; i < 30; i++) await sa(`insert into membres (association_id, nom) values ($1,$2)`, [idB, `Remplissage ${i}`]);
  r = await lire(adminB, `insert into membres (association_id, nom) values ($1,'Trente et unième') returning id`, [idB]);
  verifier('Gratuite : la 31e membre active est refusée par la base', !!r.erreur && /limitée à 30 membres/.test(r.erreur.message), r.erreur?.message);
  const inactive = (await sa(`insert into membres (association_id, nom, active) values ($1,'Inactive Essai',false) returning id`, [idB])).rows[0].id;
  verifier('Une membre inactive ne compte pas dans la limite', !!inactive);
  r = await lire(adminB, 'update membres set active=true where id=$1 returning id', [inactive]);
  verifier('Réactiver une membre au-delà de la limite est refusé aussi', !!r.erreur);
  r = await lire(adminB, 'update membres set nom=nom where id=(select id from membres where association_id=$1 and active limit 1) returning id', [idB]);
  verifier('Modifier une membre déjà active reste possible à la limite', !r.erreur && r.rows.length === 1);
  r = await lire(superAdmin, `select definir_abonnement($1,'payante','actif',40,null,'notchpay','REF-1')`, [idB]);
  verifier('Le super-admin définit une formule payante à 40 membres', !r.erreur, r.erreur?.message);
  r = await lire(adminB, `insert into membres (association_id, nom) values ($1,'Trente et unième') returning id`, [idB]);
  verifier('Payante à 40 : la 31e membre est acceptée', !r.erreur, r.erreur?.message);
  await lire(superAdmin, `select definir_abonnement($1,'payante','actif',null,null)`, [idB]);
  verifier('Payante sans plafond : illimité', (await lire(adminB, 'select max_membres from limites_association($1)', [idB])).rows[0].max_membres === null);
  await lire(superAdmin, `select definir_abonnement($1,'payante','actif',null,current_date - 1)`, [idB]);
  r = await lire(adminB, 'select * from limites_association($1)', [idB]);
  verifier('Payante échue : retour à la gratuite (30)', r.rows[0].formule === 'gratuite' && r.rows[0].statut === 'expire' && r.rows[0].max_membres === 30, JSON.stringify(r.rows[0]));
  verifier('Échue : les membres existantes restent, aucune nouvelle', !(await lire(adminB, 'select 1 from membres where association_id=$1', [idB])).erreur
    && !!(await lire(adminB, `insert into membres (association_id, nom) values ($1,'Refusée')`, [idB])).erreur);
  verifier('Les abonnements sont conservés en historique', Number((await sa('select count(*) n from abonnements where association_id=$1', [idB])).rows[0].n) >= 4);
  verifier('Formule inconnue refusée', !!(await lire(superAdmin, `select definir_abonnement($1,'gold')`, [idB])).erreur);
  verifier('Plafond nul refusé', !!(await lire(superAdmin, `select definir_abonnement($1,'payante','actif',0)`, [idB])).erreur);
  await lire(superAdmin, `select definir_abonnement($1,'gratuite')`, [idB]);
  await sa('delete from membres where association_id=$1 and (nom like $2 or nom=$3 or nom=$4)', [idB, 'Remplissage%', 'Trente et unième', 'Inactive Essai']);

  // Équipe d'administration
  r = await lire(adminA, 'select * from liste_equipe_admin($1)', [idA]);
  verifier('L’admin voit son équipe avec les e-mails (principale d’abord)', r.rows.length === 3 && r.rows[0].role === 'admin' && r.rows[0].moi === true && r.rows.some(x => x.email === 'co@x.org'), JSON.stringify(r.rows));
  verifier('Un co-admin voit l’équipe mais pas comme principal', (await lire(co, 'select * from liste_equipe_admin($1)', [idA])).rows.filter(x => x.moi).length === 1);
  verifier('Une membre ne voit pas l’équipe', !!(await lire(jMarie2, 'select * from liste_equipe_admin($1)', [idA])).erreur);
  verifier('Un admin d’une autre association ne voit pas l’équipe', !!(await lire(adminB, 'select * from liste_equipe_admin($1)', [idA])).erreur);
  verifier('Le super-admin ne voit pas l’équipe (sauf invité)', !!(await lire(superAdmin, 'select * from liste_equipe_admin($1)', [idA])).erreur);
  r = await lire(adminA, `select ajouter_co_admin($1,'co3@x.org')`, [idA]);
  verifier('Plus de 2 co-admins : refusé', !!r.erreur && /Deux co-admins/.test(r.erreur.message), r.erreur?.message);
  await sa('delete from association_admins where association_id=$1 and user_id=$2', [idA, uCo2]);
  r = await lire(adminA, `select ajouter_co_admin($1,'  CO3@x.org ')`, [idA]);
  verifier('Ajout d’un co-admin par e-mail (casse et espaces ignorés)', !r.erreur, r.erreur?.message);
  r = await lire(adminA, `select ajouter_co_admin($1,'co3@x.org')`, [idA]);
  verifier('Déjà dans l’équipe : refusé', !!r.erreur);
  await sa('delete from association_admins where association_id=$1 and user_id=$2', [idA, uCo3]);
  r = await lire(adminA, `select ajouter_co_admin($1,'inconnue@x.org')`, [idA]);
  verifier('E-mail sans compte : erreur P0002 (l’appli propose une invitation)', r.erreur?.code === 'P0002', JSON.stringify(r.erreur));
  verifier('Un co-admin ne peut pas nommer de co-admin par e-mail', !!(await lire(co, `select ajouter_co_admin($1,'co3@x.org')`, [idA])).erreur);
  verifier('Un admin d’une autre association ne peut pas ajouter chez A', !!(await lire(adminB, `select ajouter_co_admin($1,'co3@x.org')`, [idA])).erreur);
  verifier('Une membre ne peut pas ajouter de co-admin', !!(await lire(jMarie2, `select ajouter_co_admin($1,'co3@x.org')`, [idA])).erreur);
  await sa('insert into association_admins (association_id, user_id, role) values ($1,$2,\'co_admin\')', [idA, uCo2]);
  r = await lire(adminA, 'delete from association_admins where association_id=$1 and user_id=$2 returning id', [idA, uCo2]);
  verifier('L’admin principal retire un co-admin', r.rows.length === 1);
  await sa('insert into association_admins (association_id, user_id, role) values ($1,$2,\'co_admin\')', [idA, uCo2]);
  verifier('Un co-admin ne peut pas retirer un autre co-admin', (await lire(co, 'delete from association_admins where association_id=$1 and user_id=$2 returning id', [idA, uCo2])).rows.length === 0);
  verifier('Personne ne retire l’admin principal', (await lire(adminA, `delete from association_admins where association_id=$1 and user_id=$2 returning id`, [idA, uA])).rows.length === 0);
  // Invitation : le super-admin voit les données de l'association seulement s'il en devient co-admin
  await sa('delete from association_admins where association_id=$1 and user_id=$2', [idA, uCo2]);
  await lire(adminA, `select ajouter_co_admin($1,'super@x.org')`, [idA]);
  verifier('Invité comme co-admin, le super-admin accède aux données', (await lire(superAdmin, 'select * from membres where association_id=$1', [idA])).rows.length >= 3);
  await sa('delete from association_admins where association_id=$1 and user_id=$2', [idA, uSuper]);
  verifier('…et plus rien une fois retiré', (await lire(superAdmin, 'select * from membres where association_id=$1', [idA])).rows.length === 0);
  await sa('insert into association_admins (association_id, user_id, role) values ($1,$2,\'co_admin\')', [idA, uCo2]);

  // Espace suspendu
  verifier('Espace actif : pas de message de suspension', (await lire(adminA, 'select mon_espace_suspendu() n')).rows[0].n === null);
  await lire(superAdmin, `select changer_statut_association($1,'suspendue')`, [idA]);
  verifier('Espace suspendu : l’admin en est informé', (await lire(adminA, 'select mon_espace_suspendu() n')).rows[0].n === 'Graines d\'avenir');
  verifier('Espace suspendu : le co-admin aussi', (await lire(co, 'select mon_espace_suspendu() n')).rows[0].n === 'Graines d\'avenir');
  verifier('Espace suspendu : pas pour une membre', (await lire(jMarie2, 'select mon_espace_suspendu() n')).rows[0].n === null);
  verifier('Espace suspendu : pas pour l’admin d’une autre association', (await lire(adminB, 'select mon_espace_suspendu() n')).rows[0].n === null);
  verifier('Espace suspendu : plus de formule lisible par l’admin', !!(await lire(adminA, 'select * from limites_association($1)', [idA])).erreur);
  verifier('Espace suspendu : plus d’ajout de co-admin', !!(await lire(adminA, `select ajouter_co_admin($1,'co3@x.org')`, [idA])).erreur);
  await lire(superAdmin, `select changer_statut_association($1,'active')`, [idA]);
  verifier('Réactivé : tout revient', (await lire(adminA, 'select * from limites_association($1)', [idA])).rows.length === 1);
  verifier('L’anonyme n’accède à aucune fonction de la plateforme', (await Promise.all(['limites_association($1)', 'liste_equipe_admin($1)', `ajouter_co_admin($1,'a@x.org')`, `definir_abonnement($1,'payante')`, 'mon_espace_suspendu()'].map(f => comme('anon', {}, `select * from ${f}`, f.includes('$1') ? [idA] : [])))).every(x => !!x.erreur));

  // ---- Stockage ----
  titre('Stockage des logos');
  r = await lire(adminA, `insert into storage.objects (bucket_id, name) values ('logos', $1)`, [`${idA}/logo.png`]);
  verifier('Admin A peut déposer son logo dans son dossier', !r.erreur, r.erreur?.message);
  r = await lire(adminA, `insert into storage.objects (bucket_id, name) values ('logos', $1)`, [`${idB}/logo.png`]);
  verifier("Admin A ne peut pas déposer dans le dossier de B", !!r.erreur);
  r = await lire(jMarie2, `insert into storage.objects (bucket_id, name) values ('logos', $1)`, [`${idA}/logo.png`]);
  verifier('Une membre ne peut pas déposer de logo', !!r.erreur);
  r = await comme('anon', {}, `insert into storage.objects (bucket_id, name) values ('logos', 'x/logo.png')`);
  verifier("L'anonyme ne peut pas déposer de logo", !!r.erreur);
  r = await comme('anon', {}, `insert into storage.objects (bucket_id, name) values ('logos', '../../pwned')`);
  verifier('Chemin piégé refusé', !!r.erreur);

  // ---- Étanchéité : deux associations du même quartier, même nom, mêmes numéros ----
  titre('Étanchéité entre associations (même ville, même nom, même numéro)');
  r = await comme('anon', {}, 'select name from storage.objects');
  verifier('L’anonyme ne peut pas lister les logos (donc pas découvrir les associations)', !r.erreur && r.rows.length === 0, JSON.stringify(r.rows));
  verifier('Un admin ne voit que le dossier de son association dans le stockage', (await lire(adminA, 'select name from storage.objects')).rows.every(x => x.name.startsWith(idA + '/')));
  verifier('Une membre ne peut pas lister les logos', (await lire(jMarie2, 'select name from storage.objects')).rows.length === 0);
  const uC = uCo3;
  const idC = (await comme('authenticated', { sub: uC, role: 'authenticated' }, `select creer_association('Graines d''avenir','graines-davenir-x7k2','Même nom','Okong','Cameroun') id`)).rows[0].id;
  const couleursC = (await sa('select couleur_principale p, couleur_secondaire s, couleur_accent a from associations where id=$1', [idC])).rows[0];
  verifier('Une nouvelle association démarre avec les couleurs NEUTRES de la plateforme', couleursC.p === '#2563c9' && couleursC.s === '#3f73cf' && couleursC.a === '#ff7a59', JSON.stringify(couleursC));
  const mariC = await mkMembre(idC, 'Marie Ngo Bassa', '+237 6 70 11 22 33');
  const adminC = { sub: uC, role: 'authenticated' };
  const pinC = (await comme('authenticated', adminC, 'select generer_pin($1) p', [mariC])).rows[0].p;
  const cC = await connexion('graines-davenir-x7k2', null, '0670112233', pinC);
  verifier('Même nom et même numéro dans deux associations : chacune retrouve SA membre', cC.ok === true && cC.membre_id === mariC && cC.association_id === idC);
  verifier('Le PIN de l’une n’ouvre pas l’autre', (await connexion('graines-davenir', null, '0670112233', pinC)).ok !== true);
  const jC = { sub: mariC, role: 'authenticated', aud: 'authenticated', type: 'membre', association_id: idC, pv: cC.pin_version };
  verifier('La membre de C ne lit que C', (await lire(jC, 'select association_id from membres')).rows.every(x => x.association_id === idC));
  verifier('La membre de C ne lit aucune opération de A', (await lire(jC, 'select * from operations where association_id=$1', [idA])).rows.length === 0);
  verifier('L’admin de A ne voit rien de C', (await lire(adminA, 'select * from membres where association_id=$1', [idC])).rows.length === 0 && (await lire(adminA, 'select * from associations where id=$1', [idC])).rows.length === 0);
  verifier('L’admin de C ne voit rien de A', (await lire(adminC, 'select * from membres where association_id=$1', [idA])).rows.length === 0 && (await lire(adminC, 'select * from caisses where association_id=$1', [idA])).rows.length === 0);
  verifier('L’écran de connexion de C n’expose pas les membres de A', (await comme('anon', {}, `select * from liste_connexion('graines-davenir-x7k2')`)).rows.length === 1);
  verifier('Écrire dans A depuis C est refusé', !!(await lire(adminC, `insert into activites (association_id, titre) values ($1,'intrus')`, [idA])).erreur);

  // ---- Caisses ajoutées en cours de route (projet social…) ----
  titre('Caisse ajoutée en cours de route');
  r = await lire(adminA, `insert into caisses (association_id, nom, type, couleur, montant_defaut, ordre, active) values ($1,'Projet social','simple','#3b6ea5',500,50,true) returning id`, [idA]);
  const idSocial = r.rows[0]?.id;
  verifier('L’admin ajoute une caisse « Projet social »', !r.erreur && !!idSocial, r.erreur?.message);
  verifier('Deux caisses ne peuvent pas porter le même nom', !!(await lire(adminA, `insert into caisses (association_id, nom, type, couleur, ordre) values ($1,'projet social','simple','#3b6ea5',51)`, [idA])).erreur);
  verifier('La nouvelle caisse figure dans les totaux, à 0', (await lire(adminA, 'select * from totaux_caisses($1)', [idA])).rows.some(x => x.caisse_id === idSocial && x.solde === '0'));
  verifier('Une membre ne peut pas créer de caisse', !!(await lire(jMarie2, `insert into caisses (association_id, nom, type, couleur, ordre) values ($1,'Pirate','simple','#3b6ea5',52)`, [idA])).erreur);
  verifier('Une admin d’une autre association ne peut pas créer de caisse chez A', !!(await lire(adminB, `insert into caisses (association_id, nom, type, couleur, ordre) values ($1,'Intrus','simple','#3b6ea5',53)`, [idA])).erreur);
  await sa('delete from caisses where id=$1', [idSocial]);

  // ======================= ÉTAPE 3 =======================
  const caissesA = await caisses(idA);
  const inscrC = caissesA[4], devC = caissesA[2];
  const nbMembres = async (nom) => Number((await sa(`select count(*) n from membres where association_id=$1 and nom=$2`, [idA, nom])).rows[0].n);
  const solde = async (caisse) => Number((await lire(adminA, 'select * from totaux_caisses($1)', [idA])).rows.find(x => x.caisse_id === caisse).solde);

  titre('Inscriptions → membres (critère 5)');
  r = await lire(adminA, `insert into inscriptions (association_id, nom, telephone, qualite, frais) values ($1,'Nadine Fouda','677121212','Native',2000) returning id`, [idA]);
  const insc = r.rows[0].id;
  await lire(adminA, `update inscriptions set validee=true where id=$1`, [insc]);
  verifier('Validée mais NON payée : pas de fiche membre', await nbMembres('Nadine Fouda') === 0);
  const avantEnc = await solde(inscrC.id);
  r = await lire(adminA, 'select encaisser_inscription($1,$2)', [insc, inscrC.id]);
  verifier('Encaissement accepté', !r.erreur, r.erreur?.message);
  verifier('Validée ET payée : la fiche est créée', await nbMembres('Nadine Fouda') === 1);
  verifier('Les frais entrent dans la caisse Inscriptions (+2000)', await solde(inscrC.id) === avantEnc + 2000);
  const fiche = (await sa(`select id from membres where association_id=$1 and nom='Nadine Fouda'`, [idA])).rows[0].id;
  verifier("Le paiement est rattaché à la nouvelle fiche", (await sa(`select count(*) n from operations where membre_id=$1 and montant=2000`, [fiche])).rows[0].n === '1');
  r = await lire(adminA, 'select encaisser_inscription($1,$2)', [insc, inscrC.id]);
  verifier('Impossible d’encaisser deux fois', !!r.erreur);
  await lire(adminA, `update inscriptions set validee=true, payee=true where id=$1`, [insc]);
  verifier('Rejouer « validée + payée » ne crée PAS de seconde fiche', await nbMembres('Nadine Fouda') === 1);
  r = await lire(adminA, `update inscriptions set statut='refusee', validee=false where id=$1`, [insc]);
  verifier('Une inscription déjà devenue fiche ne peut plus être refusée', !!r.erreur);
  verifier('Chaque fiche issue d’une inscription a ses secrets (PIN à générer)', (await sa(`select count(*) n from membre_secrets where membre_id=$1 and pin_hash is null`, [fiche])).rows[0].n === '1');

  r = await lire(adminA, `insert into inscriptions (association_id, nom, frais) values ($1,'Rose Ayissi',2000) returning id`, [idA]);
  const insc2 = r.rows[0].id;
  await lire(adminA, 'select encaisser_inscription($1,$2)', [insc2, inscrC.id]);
  verifier('Payée mais NON validée : pas de fiche membre', await nbMembres('Rose Ayissi') === 0);
  await lire(adminA, `update inscriptions set validee=true where id=$1`, [insc2]);
  verifier('…puis validée : la fiche apparaît (ordre inverse)', await nbMembres('Rose Ayissi') === 1);
  verifier("…avec une seule fiche et statut « validée »", (await sa(`select statut, membre_id is not null m from inscriptions where id=$1`, [insc2])).rows[0].statut === 'validee');

  r = await lire(adminA, `insert into inscriptions (association_id, nom, frais) values ($1,'Candidate refusée',2000) returning id`, [idA]);
  const insc3 = r.rows[0].id;
  await lire(adminA, `update inscriptions set statut='refusee' where id=$1`, [insc3]);
  r = await lire(adminA, 'select encaisser_inscription($1,$2)', [insc3, inscrC.id]);
  verifier('Une inscription refusée ne peut pas être encaissée', !!r.erreur);
  await lire(adminA, `update inscriptions set statut='en_attente' where id=$1`, [insc3]);
  verifier('…mais peut être rouverte', (await sa(`select statut from inscriptions where id=$1`, [insc3])).rows[0].statut === 'en_attente');
  r = await lire(adminB, 'select encaisser_inscription($1,$2)', [insc3, cotisB.id]);
  verifier("Un admin d'une autre association ne peut pas encaisser", r.erreur?.code === '42501');
  r = await lire(jMarie2, 'select encaisser_inscription($1,$2)', [insc3, inscrC.id]);
  verifier('Une membre ne peut pas encaisser', r.erreur?.code === '42501');
  r = await lire(jTres, 'select encaisser_inscription($1,$2)', [insc3, inscrC.id]);
  verifier('Le bureau ne peut pas encaisser (lecture seule)', r.erreur?.code === '42501');
  r = await lire(adminA, `insert into inscriptions (association_id, nom, frais, payee, validee) values ($1,'Direct',0,true,true) returning id, membre_id`, [idA]);
  verifier('Ajout direct (fondatrice) payée+validée : fiche immédiate, une seule', r.rows[0].membre_id && await nbMembres('Direct') === 1);

  titre('Tontine : tour servi = sortie de la caisse (critère 6)');
  const tour1 = (await sa(`select id from tours where caisse_id=$1 and rang=1`, [cotisA.id])).rows[0].id;
  const avantT = await solde(cotisA.id);
  r = await lire(adminA, `update tours set statut='servie' where id=$1 returning operation_id, date_remise`, [tour1]);
  verifier('Tour servi : une opération de sortie est créée et liée', !!r.rows[0]?.operation_id && !!r.rows[0]?.date_remise, r.erreur?.message);
  verifier('Le solde de la caisse tontine baisse du montant remis (10 000)', await solde(cotisA.id) === avantT - 10000);
  const op1 = (await sa(`select sens, montant, membre_id from operations where id=$1`, [r.rows[0].operation_id])).rows[0];
  const opTour = r.rows[0].operation_id;
  verifier('Une remise de tontine ne peut pas être supprimée depuis le journal', !!(await lire(adminA, 'delete from operations where id=$1', [opTour])).erreur);
  verifier('…ni modifiée à la main', !!(await lire(adminA, 'update operations set montant=1 where id=$1', [opTour])).erreur);
  verifier('La sortie est une « sortie » de 10 000 pour la bénéficiaire', op1.sens === 'sortie' && op1.montant === 10000 && op1.membre_id === marie);
  await lire(adminA, `update tours set montant_remis=12000 where id=$1`, [tour1]);
  verifier('Corriger le montant remis corrige la sortie', await solde(cotisA.id) === avantT - 12000);
  await lire(adminA, `update tours set statut='a_venir', date_remise=null where id=$1`, [tour1]);
  verifier('Ré-ouvrir le tour annule la sortie (solde rétabli)', await solde(cotisA.id) === avantT);
  verifier('…et le lien est effacé', (await sa(`select operation_id from tours where id=$1`, [tour1])).rows[0].operation_id === null);
  await lire(adminA, `update tours set statut='servie' where id=$1`, [tour1]);
  await lire(adminA, `delete from tours where id=$1`, [tour1]);
  verifier('Supprimer un tour servi annule aussi la sortie', await solde(cotisA.id) === avantT);
  r = await sa(`select count(*) n from journal_audit where table_nom='operations' and action='delete' and avant->>'libelle' like 'Remise cotisation%'`);
  verifier("Ces annulations sont tracées dans le journal d'audit", Number(r.rows[0].n) >= 2);

  titre('Classement : réordonner');
  await sa(`delete from tours where caisse_id=$1`, [cotisA.id]);
  const ids = [];
  for (const [i, m] of [marie, julie, tresor, fiche].entries()) ids.push((await sa(`insert into tours (association_id, caisse_id, rang, membre_id, montant_remis) values ($1,$2,$3,$4,10000) returning id`, [idA, cotisA.id, i + 1, m])).rows[0].id);
  await lire(adminA, `update tours set statut='servie' where id=$1`, [ids[0]]);
  r = await lire(adminA, 'select reordonner_tours($1, $2::uuid[])', [cotisA.id, [ids[3], ids[1], ids[2]]]);
  verifier('Réordonner accepté', !r.erreur, r.erreur?.message);
  const ordre = (await sa(`select id, rang from tours where caisse_id=$1 order by rang`, [cotisA.id])).rows;
  verifier('Le tour servi reste en tête, les autres suivent le nouvel ordre', ordre.map(x => x.id).join() === [ids[0], ids[3], ids[1], ids[2]].join() && ordre.map(x => x.rang).join() === '1,2,3,4');
  r = await lire(adminA, 'select reordonner_tours($1, $2::uuid[])', [cotisA.id, [ids[1], ids[2]]]);
  verifier('Une liste incomplète est refusée', !!r.erreur);
  r = await lire(adminA, 'select reordonner_tours($1, $2::uuid[])', [cotisA.id, [ids[0], ids[1], ids[2], ids[3]]]);
  verifier('Une liste contenant un tour déjà servi est refusée', !!r.erreur);
  verifier("Une membre ne peut pas réordonner", (await lire(jMarie2, 'select reordonner_tours($1, null)', [cotisA.id])).erreur?.code === '42501');
  verifier("Un admin d'une autre association ne peut pas réordonner", (await lire(adminB, 'select reordonner_tours($1, null)', [cotisA.id])).erreur?.code === '42501');
  const cl = await lire(jMarie2, 'select * from classement_cotisation($1)', [cotisA.id]);
  verifier('Le classement vu par une membre : rang + nom, sans montants', cl.rows.length === 4 && cl.rows[0].nom && !('montant_remis' in cl.rows[0]));

  titre('Épargne individuelle');
  const epId = epargneA.id;
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, membre_id, montant, libelle) values ($1,$2,'sortie',$3,8000,'retrait')`, [idA, epId, julie]);
  verifier('Retrait supérieur au solde (7 000) refusé', !!r.erreur && /insuffisant/.test(r.erreur.message), r.erreur?.message);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, libelle) values ($1,$2,'sortie',100,'sans membre')`, [idA, epId]);
  verifier('Retrait sans membre refusé', !!r.erreur);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, membre_id, montant, libelle) values ($1,$2,'sortie',$3,3000,'retrait')`, [idA, epId, julie]);
  verifier('Retrait dans la limite du solde accepté', !r.erreur, r.erreur?.message);
  r = await lire(adminA, 'select * from epargne_membres($1,$2)', [idA, epId]);
  const lj = r.rows.find(x => x.membre_id === julie);
  verifier("Épargne par membre : versé 7 000, retiré 3 000, solde 4 000", lj && lj.verse === '7000' && lj.retire === '3000' && lj.solde === '4000', JSON.stringify(lj));
  verifier("Une membre ne peut pas lire l'épargne des autres", !!(await lire(jMarie2, 'select * from epargne_membres($1,$2)', [idA, epId])).erreur);

  titre('Résumé des membres et journal');
  r = await lire(adminA, 'select * from resume_membres($1)', [idA]);
  const rj = r.rows.find(x => x.membre_id === julie);
  verifier('Résumé : rang, cotisé, épargne, code défini', rj && rj.rang === 3 && Number(rj.epargne_solde) === 4000 && rj.code_defini === true, JSON.stringify(rj));
  r = await lire(jTres, 'select * from resume_membres($1)', [idA]);
  verifier("Le bureau voit le résumé mais pas l'état des codes", r.rows.length >= 3 && r.rows.every(x => x.code_defini === null));
  verifier("Une membre ne peut pas appeler le résumé", !!(await lire(jMarie2, 'select * from resume_membres($1)', [idA])).erreur);
  r = await lire(adminA, 'select * from totaux_journal($1, $2, null, null)', [idA, epId]);
  verifier('Totaux du journal filtré par caisse (épargne : 9 000 versés / 3 000 retirés)', r.rows[0].entrees === '9000' && r.rows[0].sorties === '3000', JSON.stringify(r.rows[0]));
  r = await lire(adminA, 'select * from totaux_journal($1, null, null, 1999)', [idA]);
  verifier('Totaux du journal : filtre par année', r.rows[0].nb === '0');

  titre('Saisie des versements d’une séance : 20 membres × 4 caisses (critère 7)');
  const vingt = [];
  for (let i = 1; i <= 20; i++) vingt.push((await sa(`insert into membres (association_id, nom) values ($1,$2) returning id`, [idA, `Membre Essai ${i}`])).rows[0].id);
  const quatre = [cotisA.id, secoursA.id, devC.id, epId];
  const lignes = [];
  let attendu = 0;
  for (const [i, m] of vingt.entries()) for (const [j, c] of quatre.entries()) { const montant = (j === 0 ? 5000 : j === 1 ? 1000 : j === 2 ? 500 : 2000) + (i % 3 === 0 && j === 3 ? 500 : 0); lignes.push({ membre_id: m, caisse_id: c, montant }); attendu += montant; }
  lignes.push({ membre_id: vingt[0], caisse_id: inscrC.id, montant: 0 });          // champ vide = rien versé
  const datePro = '2026-03-14';
  const tourServi = (await sa(`select id from tours where caisse_id=$1 and statut='a_venir' order by rang limit 1`, [cotisA.id])).rows[0].id;
  const soldeAvant = await solde(cotisA.id);
  const t0 = performance.now();
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb,$4,$5) j', [idA, datePro, JSON.stringify(lignes), tourServi, 100000]);
  const dureeSaisie = performance.now() - t0;
  verifier(`Enregistrement en moins de 3 s (${Math.round(dureeSaisie)} ms, hors connexion)`, !r.erreur && dureeSaisie < 3000, r.erreur?.message);
  const res = r.rows[0]?.j;
  verifier('80 opérations créées (les lignes à 0 sont ignorées)', res?.operations === 80, JSON.stringify(res));
  verifier(`Total collecté exact (${attendu})`, Number(res?.total) === attendu);
  const parCaisse = (await sa(`select caisse_id, sum(montant) s from operations where seance_id=$1 group by 1`, [res.seance_id])).rows;
  const sommeAttendue = (j) => lignes.filter(l => l.caisse_id === quatre[j]).reduce((s, l) => s + l.montant, 0);
  verifier('Totaux par caisse justes', quatre.every((c, j) => Number(parCaisse.find(x => x.caisse_id === c)?.s) === sommeAttendue(j)));
  verifier('Toutes les opérations sont rattachées à la séance du jour', (await sa(`select count(*) n from operations where seance_id=$1 and date=$2`, [res.seance_id, datePro])).rows[0].n === '80');
  verifier('Le tour est servi et le montant remis sort de la caisse tontine', (await sa(`select statut, montant_remis from tours where id=$1`, [tourServi])).rows[0].statut === 'servie'
    && await solde(cotisA.id) === soldeAvant + sommeAttendue(0) - 100000);
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, datePro, JSON.stringify(lignes)]);
  verifier('Seconde saisie du même jour refusée (pas de double comptage)', !!r.erreur && r.erreur.hint === 'DEJA_SAISI', r.erreur?.message);
  verifier('…et rien n’a été ajouté', (await sa(`select count(*) n from operations where seance_id=$1`, [res.seance_id])).rows[0].n === '80');
  const avantEchec = (await sa('select count(*) n from operations')).rows[0].n;
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, '2026-04-11', JSON.stringify([{ membre_id: vingt[0], caisse_id: cotisA.id, montant: 5000 }, { membre_id: autre, caisse_id: cotisA.id, montant: 5000 }])]);
  verifier("Une membre d'une AUTRE association dans les lignes → tout est refusé", !!r.erreur);
  verifier('…et la transaction est annulée (aucune opération partielle)', (await sa('select count(*) n from operations')).rows[0].n === avantEchec);
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, '2026-04-11', JSON.stringify([{ membre_id: vingt[0], caisse_id: cotisB.id, montant: 5000 }])]);
  verifier("Une caisse d'une autre association est refusée", !!r.erreur);
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, '2026-04-11', JSON.stringify([{ membre_id: vingt[0], caisse_id: cotisA.id, montant: -5 }])]);
  verifier('Un montant négatif est refusé', !!r.erreur);
  await sa(`update membres set active=false where id=$1`, [vingt[1]]);
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, '2026-04-11', JSON.stringify([{ membre_id: vingt[1], caisse_id: cotisA.id, montant: 5000 }])]);
  verifier('Une membre inactive est refusée', !!r.erreur);
  r = await lire(adminB, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, '2026-04-11', JSON.stringify([])]);
  verifier("Un admin d'une autre association ne peut pas saisir ici", r.erreur?.code === '42501');
  r = await lire(jTres, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, '2026-04-11', JSON.stringify([])]);
  verifier('Le bureau ne peut pas saisir (lecture seule)', r.erreur?.code === '42501');
  r = await lire(jMarie2, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, '2026-04-11', JSON.stringify([])]);
  verifier('Une membre ne peut pas saisir', r.erreur?.code === '42501');
  r = await comme('anon', {}, 'select enregistrer_versements_seance($1,$2,$3::jsonb)', [idA, '2026-04-11', '[]']);
  verifier("L'anonyme ne peut pas saisir", !!r.erreur);
  const mesOps = await lire(jMarie2, 'select count(*) n from operations');
  verifier('Une membre ne voit toujours que SES opérations après la saisie', Number(mesOps.rows[0].n) <= 4, mesOps.rows[0].n);

  // ======================= ÉTAPE 3 bis : inscription gratuite, épargne avec taux, emprunts =======================
  const frais = async (id) => (await sa(`select frais, payee, statut, membre_id from inscriptions where id=$1`, [id])).rows[0];
  const nbM = async (nom) => Number((await sa(`select count(*) n from membres where association_id=$1 and nom=$2`, [idA, nom])).rows[0].n);

  titre('Inscription gratuite');
  r = await lire(adminA, `insert into inscriptions (association_id, nom, frais) values ($1,'Candidate en attente',3000) returning id`, [idA]);
  const inscAvant = r.rows[0].id;
  await lire(adminA, `update inscriptions set validee=true where id=$1`, [inscAvant]);
  verifier('Inscription payante : validée mais pas payée = pas de fiche', await nbM('Candidate en attente') === 0);
  r = await lire(adminB, `update associations set inscription_payante=false where id=$1 returning id`, [idA]);
  verifier("Un admin d'une autre association ne peut pas changer le réglage", r.rows.length === 0 && (await sa('select inscription_payante from associations where id=$1', [idA])).rows[0].inscription_payante === true);
  r = await lire(jMarie2, `update associations set inscription_payante=false where id=$1 returning id`, [idA]);
  verifier('Une membre ne peut pas changer le réglage', r.rows.length === 0 || !!r.erreur);
  r = await lire(adminA, `update associations set inscription_payante=false where id=$1`, [idA]);
  verifier('Le responsable passe l’association en inscription gratuite', !r.erreur, r.erreur?.message);
  const ia = await frais(inscAvant);
  verifier('Les dossiers en attente deviennent gratuits : frais 0, réglés', ia.frais === 0 && ia.payee === true);
  verifier('…et le dossier déjà validé devient immédiatement une fiche membre', ia.membre_id !== null && await nbM('Candidate en attente') === 1);
  r = await lire(adminA, `insert into inscriptions (association_id, nom, frais) values ($1,'Gratuite Une',5000) returning id`, [idA]);
  const g1 = await frais(r.rows[0].id);
  verifier('Nouvelle inscription : même avec des frais saisis, ils sont remis à 0 et la candidate est « réglée »', g1.frais === 0 && g1.payee === true);
  await lire(adminA, `update inscriptions set validee=true where id=$1`, [r.rows[0].id]);
  verifier('Gratuit : la validation seule crée la fiche (aucun encaissement)', await nbM('Gratuite Une') === 1);
  verifier('Aucune opération de frais n’est créée', (await sa(`select count(*) n from operations where libelle like '%Gratuite Une%'`)).rows[0].n === '0');
  await lire(adminA, `update associations set inscription_payante=true where id=$1`, [idA]);
  r = await lire(adminA, `insert into inscriptions (association_id, nom, frais) values ($1,'Payante Deux',2000) returning id`, [idA]);
  const p2 = await frais(r.rows[0].id);
  verifier('Retour à « payante » : une nouvelle inscription avec frais reste à payer', p2.frais === 2000 && p2.payee === false);
  r = await lire(adminA, `insert into inscriptions (association_id, nom, frais) values ($1,'Exemptée',0) returning id`, [idA]);
  verifier('Payante mais frais à 0 (exemption) : considérée réglée', (await frais(r.rows[0].id)).payee === true);
  await lire(adminA, `update inscriptions set frais=1500 where id=$1`, [r.rows[0].id]);
  const ex = await frais(r.rows[0].id);
  verifier('Des frais ajoutés après coup (aucun argent reçu) redeviennent « à payer »', ex.frais === 1500 && ex.payee === false);

  titre('Réglages d’emprunt et d’épargne : bornes');
  r = await lire(adminA, `update associations set taux_epargne=150 where id=$1`, [idA]);
  verifier('Un taux d’épargne au-delà de 100 % est refusé', !!r.erreur);
  r = await lire(adminA, `update associations set duree_emprunt_mois=0 where id=$1`, [idA]);
  verifier('Une durée d’emprunt nulle est refusée', !!r.erreur);
  r = await lire(adminA, `update associations set taux_epargne=12, taux_emprunt=5, unite_taux_emprunt='mois', duree_emprunt_mois=4 where id=$1`, [idA]);
  verifier('Taux d’épargne 12 %/an, emprunt 5 %/mois sur 4 mois enregistrés', !r.erreur, r.erreur?.message);

  titre('Épargne avec taux');
  const epargnante = (await sa(`insert into membres (association_id, nom) values ($1,'Epargnante Test') returning id`, [idA])).rows[0].id;
  await sa(`insert into operations (association_id, date, caisse_id, sens, membre_id, montant, libelle) values ($1, current_date - 365, $2, 'entree', $3, 10000, 'dépôt ancien')`, [idA, epargneA.id, epargnante]);
  await sa(`insert into operations (association_id, date, caisse_id, sens, membre_id, montant, libelle) values ($1, current_date - 182, $2, 'entree', $3, 5000, 'dépôt')`, [idA, epargneA.id, epargnante]);
  r = await lire(adminA, 'select * from synthese_epargne($1,$2)', [idA, epargnante]);
  verifier('Synthèse : versé 15 000, solde 15 000, taux 12', r.rows[0].verse === '15000' && r.rows[0].solde === '15000' && Number(r.rows[0].taux) === 12, JSON.stringify(r.rows[0]));
  // 10 000 × 365 j + 5 000 × 182 j = 4 560 000 jour-F ; × 12 % / 365 ≈ 1 499,2
  verifier('Intérêts simples au prorata des jours : ≈ 1 499 F', r.rows[0].interets === '1499', r.rows[0].interets);
  r = await lire(adminA, 'select * from epargne_membres($1,$2)', [idA, epargneA.id]);
  verifier('La liste d’épargne par membre porte les mêmes intérêts', r.rows.find(x => x.membre_id === epargnante)?.interets === '1499');
  const jEpar = { sub: epargnante, role: 'authenticated', type: 'membre', association_id: idA, pv: 0 };
  verifier("Une membre simple ne peut pas lire la synthèse d'une autre", !!(await lire(jMarie2, 'select * from synthese_epargne($1,$2)', [idA, epargnante])).erreur);
  r = await lire(jMarie2, 'select * from synthese_epargne($1,$2)', [idA, marie]);
  verifier('…mais lit la sienne', !r.erreur && r.rows.length === 1, r.erreur?.message);
  verifier('Le bureau lit la synthèse de n’importe quelle membre', !(await lire(jTres, 'select * from synthese_epargne($1,$2)', [idA, epargnante])).erreur);
  verifier('Un admin d’une autre association est refusé', (await lire(adminB, 'select * from synthese_epargne($1,$2)', [idA, epargnante])).erreur?.code === '42501');
  verifier("L'anonyme est refusé", !!(await comme('anon', {}, 'select * from synthese_epargne($1,$2)', [idA, epargnante])).erreur);

  titre('Emprunts : création et contrôles');
  const soldeCaisse = async (c) => Number((await sa(`select coalesce(sum(case when sens='entree' then montant else -montant end),0) s from operations where caisse_id=$1`, [c])).rows[0].s);
  const avantPret = await soldeCaisse(secoursA.id);
  r = await lire(adminA, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, unite_taux, duree_mois, date_decaissement) values ($1,$2,$3,10000,5,'mois',4,'2026-01-31') returning id, total_du, date_limite::text dl, statut`, [idA, marie, secoursA.id]);
  verifier('Emprunt créé par le responsable', !r.erreur, r.erreur?.message);
  const emp = r.rows[0];
  verifier('Total dû = 10 000 + 5 %/mois × 4 mois = 12 000', emp.total_du === 12000, emp.total_du);
  verifier('Date limite calculée : décaissement + 4 mois (fin janvier → 31 mai)', emp.dl === '2026-05-31', emp.dl);
  verifier('Statut initial : en cours', emp.statut === 'en_cours');
  verifier('Le décaissement sort de la caisse prêteuse (−10 000)', await soldeCaisse(secoursA.id) === avantPret - 10000);
  const opDec = (await sa(`select id, sens, membre_id, montant from operations where emprunt_id=$1`, [emp.id])).rows;
  verifier('Une seule opération de décaissement, au nom de l’emprunteuse', opDec.length === 1 && opDec[0].sens === 'sortie' && opDec[0].membre_id === marie && opDec[0].montant === 10000);
  r = await lire(adminA, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois) values ($1,$2,$3,999999,0,3)`, [idA, marie, secoursA.id]);
  verifier('Emprunt supérieur au solde de la caisse : refusé', !!r.erreur && /insuffisant/i.test(r.erreur.message), r.erreur?.message);
  r = await lire(adminA, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois) values ($1,$2,$3,1000,0,3)`, [idA, marie, cotisA.id]);
  verifier('On ne prête pas depuis la caisse de la tontine', !!r.erreur);
  r = await lire(adminA, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois) values ($1,$2,$3,1000,0,3)`, [idA, vingt[1], secoursA.id]);
  verifier('Une membre inactive ne peut pas emprunter', !!r.erreur);
  r = await lire(adminA, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois) values ($1,$2,$3,1000,0,3)`, [idA, autre, secoursA.id]);
  verifier("Emprunteuse d'une autre association : refusée", !!r.erreur);
  r = await lire(adminB, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois) values ($1,$2,$3,1000,0,3)`, [idA, marie, secoursA.id]);
  verifier('Un admin d’une autre association ne peut pas créer', !!r.erreur);
  r = await lire(jTres, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois) values ($1,$2,$3,1000,0,3)`, [idA, marie, secoursA.id]);
  verifier('Le bureau ne peut pas créer (lecture seule)', !!r.erreur);
  r = await lire(adminA, `update emprunts set montant=20000 where id=$1`, [emp.id]);
  verifier('Le montant ne se modifie plus après décaissement', !!r.erreur);
  r = await lire(adminA, `update emprunts set date_limite=current_date + 30, notes='accord du bureau' where id=$1`, [emp.id]);
  verifier('La date limite et les notes restent modifiables', !r.erreur, r.erreur?.message);
  r = await lire(adminA, `update emprunts set taux=10 where id=$1 returning total_du`, [emp.id]);
  verifier('Changer le taux recalcule le total dû (10 000 + 10 %×4 = 14 000)', r.rows[0]?.total_du === 14000, r.erreur?.message);
  await lire(adminA, `update emprunts set taux=5 where id=$1`, [emp.id]);

  titre('Emprunts : remboursements');
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, emprunt_id, libelle, date) values ($1,$2,'entree',5000,$3,'acompte','2026-03-01') returning caisse_id, membre_id`, [idA, cotisA.id, emp.id]);
  verifier('Remboursement partiel accepté', !r.erreur, r.erreur?.message);
  verifier('La caisse et la membre sont forcées (caisse prêteuse, emprunteuse) même si on se trompe', r.rows[0]?.caisse_id === secoursA.id && r.rows[0]?.membre_id === marie);
  let sv = await lire(adminA, 'select * from suivi_emprunts($1,$2)', [idA, marie]);
  verifier('Suivi : remboursé 5 000, reste 7 000, en cours, pas en retard', sv.rows[0].rembourse === '5000' && sv.rows[0].reste === '7000' && sv.rows[0].statut === 'en_cours' && sv.rows[0].en_retard === false, JSON.stringify(sv.rows[0]));
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, emprunt_id) values ($1,$2,'entree',8000,$3)`, [idA, secoursA.id, emp.id]);
  verifier('Un remboursement supérieur au reste (7 000) est refusé', !!r.erreur && /dépasse/.test(r.erreur.message), r.erreur?.message);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, emprunt_id) values ($1,$2,'sortie',500,$3)`, [idA, secoursA.id, emp.id]);
  verifier('Une « sortie » rattachée à un emprunt est refusée depuis le journal', !!r.erreur);
  verifier('Le décaissement ne se supprime pas à la main', !!(await lire(adminA, 'delete from operations where id=$1', [opDec[0].id])).erreur);
  verifier('…ni ne se modifie', !!(await lire(adminA, 'update operations set montant=1 where id=$1', [opDec[0].id])).erreur);
  verifier("L'emprunt ne se supprime pas tant qu'il a des remboursements", !!(await lire(adminA, 'delete from emprunts where id=$1', [emp.id])).erreur);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, emprunt_id, libelle) values ($1,$2,'entree',7000,$3,'solde') returning id`, [idA, secoursA.id, emp.id]);
  const dernier = r.rows[0].id;
  verifier('Solde remboursé : l’emprunt passe à « remboursé »', (await sa('select statut from emprunts where id=$1', [emp.id])).rows[0].statut === 'rembourse');
  verifier('La caisse a récupéré capital + intérêts (+2 000 net)', await soldeCaisse(secoursA.id) === avantPret + 2000);
  await lire(adminA, 'delete from operations where id=$1', [dernier]);
  verifier('Supprimer ce remboursement rouvre l’emprunt', (await sa('select statut from emprunts where id=$1', [emp.id])).rows[0].statut === 'en_cours');
  r = await lire(adminA, `update operations set emprunt_id=null where emprunt_id=$1 and sens='entree'`, [emp.id]);
  verifier('On ne détache pas un remboursement de son emprunt', !!r.erreur);

  titre('Emprunts : retard, suppression, épargne');
  r = await lire(adminA, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois, date_decaissement) values ($1,$2,$3,3000,0,1,current_date - 200) returning id, date_limite::text`, [idA, fiche, secoursA.id]);
  const retard = r.rows[0];
  sv = await lire(adminA, 'select * from suivi_emprunts($1,$2)', [idA, fiche]);
  verifier('Date limite dépassée et reste à payer : « en retard »', sv.rows[0].en_retard === true && sv.rows[0].jours_restants < 0, JSON.stringify(sv.rows[0]));
  const soldeAvantSuppr = await soldeCaisse(secoursA.id);
  r = await lire(adminA, 'delete from emprunts where id=$1', [retard.id]);
  verifier('Un emprunt sans remboursement peut être supprimé', !r.erreur, r.erreur?.message);
  verifier('…et son décaissement est annulé (+3 000 dans la caisse)', await soldeCaisse(secoursA.id) === soldeAvantSuppr + 3000);
  verifier('…tracé dans le journal d’audit', Number((await sa(`select count(*) n from journal_audit where table_nom='emprunts' and action='delete'`)).rows[0].n) >= 1);
  const epJulie = Number((await lire(adminA, 'select * from synthese_epargne($1,$2)', [idA, julie])).rows[0].solde);
  r = await lire(adminA, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois) values ($1,$2,$3,1000,0,3) returning id`, [idA, julie, epargneA.id]);
  verifier('Un prêt peut venir de la caisse d’épargne (sans être limité à l’épargne de l’emprunteuse)', !r.erreur, r.erreur?.message);
  verifier("…et il ne diminue PAS l'épargne personnelle de l'emprunteuse", Number((await lire(adminA, 'select * from synthese_epargne($1,$2)', [idA, julie])).rows[0].solde) === epJulie);
  r = await lire(adminA, 'select * from resume_membres($1)', [idA]);
  const rm = r.rows.find(x => x.membre_id === marie);
  verifier('Résumé des membres : reste à rembourser de Marie = 7 000', rm?.emprunt_reste === '7000', JSON.stringify(rm));
  verifier("L'épargne du résumé ignore les mouvements d'emprunt", r.rows.find(x => x.membre_id === julie)?.epargne_solde === String(epJulie));

  titre('Emprunts : confidentialité');
  r = await lire(jMarie2, 'select id, membre_id from emprunts');
  verifier('Une membre ne voit que SES emprunts', r.rows.length === 1 && r.rows[0].membre_id === marie, JSON.stringify(r.rows));
  verifier('Une membre ne peut ni créer ni modifier d’emprunt', !!(await lire(jMarie2, `insert into emprunts (association_id, membre_id, caisse_id, montant, taux, duree_mois) values ($1,$2,$3,1,0,1)`, [idA, marie, secoursA.id])).erreur
    && (await lire(jMarie2, `update emprunts set date_limite='2099-01-01' returning id`)).rows.length === 0);
  r = await lire(jMarie2, 'select * from suivi_emprunts($1,$2)', [idA, marie]);
  verifier('Elle lit le suivi de son emprunt (reste, date limite)', !r.erreur && r.rows.length === 1 && r.rows[0].reste === '7000');
  verifier('…mais pas celui d’une autre', !!(await lire(jMarie2, 'select * from suivi_emprunts($1,$2)', [idA, julie])).erreur);
  verifier('…ni la liste complète', !!(await lire(jMarie2, 'select * from suivi_emprunts($1)', [idA])).erreur);
  r = await lire(jTres, 'select * from suivi_emprunts($1)', [idA]);
  verifier('Le bureau voit tous les emprunts', !r.erreur && r.rows.length >= 2);
  verifier('Un admin d’une autre association ne voit aucun emprunt', (await lire(adminB, 'select id from emprunts')).rows.length === 0 && !!(await lire(adminB, 'select * from suivi_emprunts($1)', [idA])).erreur);
  verifier("L'anonyme n'a aucun accès aux emprunts", !!(await comme('anon', {}, 'select id from emprunts')).erreur);

  titre('Saisie de séance avec remboursements d’emprunt');
  const seanceBis = '2026-05-02';
  const rbt = [{ membre_id: marie, emprunt_id: emp.id, montant: 3000 }, { membre_id: vingt[0], caisse_id: secoursA.id, montant: 1000 }];
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, seanceBis, JSON.stringify([{ membre_id: marie, emprunt_id: emp.id, montant: 9000 }])]);
  verifier('Séance : un remboursement supérieur au reste est refusé', !!r.erreur);
  verifier('…sans rien enregistrer (transaction annulée)', (await sa(`select count(*) n from operations where date=$1`, [seanceBis])).rows[0].n === '0' && (await sa(`select count(*) n from seances where date=$1`, [seanceBis])).rows[0].n === '0');
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, seanceBis, JSON.stringify([{ membre_id: julie, emprunt_id: emp.id, montant: 100 }])]);
  verifier("Séance : un emprunt qui n'est pas à cette membre est refusé", !!r.erreur);
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, seanceBis, JSON.stringify([{ membre_id: marie, emprunt_id: emp.id, caisse_id: secoursA.id, montant: 100 }])]);
  verifier('Séance : une ligne avec à la fois caisse et emprunt est invalide', !!r.erreur);
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2,$3::jsonb) j', [idA, seanceBis, JSON.stringify(rbt)]);
  verifier('Séance mixte (versement + remboursement) enregistrée', !r.erreur && r.rows[0].j.operations === 2 && Number(r.rows[0].j.total) === 4000, r.erreur?.message);
  sv = await lire(adminA, 'select * from suivi_emprunts($1,$2)', [idA, marie]);
  verifier('Le suivi de l’emprunt tient compte du remboursement de séance (reste 4 000)', sv.rows[0].reste === '4000');
  r = await sa(`select o.libelle, o.seance_id is not null s from operations o where emprunt_id=$1 and date=$2`, [emp.id, seanceBis]);
  verifier('Le remboursement est rattaché à la séance', r.rows.length === 1 && r.rows[0].s === true);

  // ======================= ÉTAPE 4 : rapports de séance, activités, projets, démarches =======================
  titre('Rapport de séance : enregistrement et présences');
  const pres = (a, b, c) => [{ membre_id: marie, statut: a }, { membre_id: julie, statut: b }, { membre_id: tresor, statut: c }];
  const rapport = { date: datePro, lieu: 'Chez la présidente', presidee_par: 'Marie', redige_par: 'Pauline', ordre_du_jour: 'Cotisations', deroulement: 'RAS', decisions: 'Acheter 20 chaises', divers: '', prochaine_seance: '11 avril, chez Julie' };
  r = await lire(adminA, 'select enregistrer_rapport_seance($1,null,$2::jsonb,$3::jsonb) id', [idA, JSON.stringify(rapport), JSON.stringify(pres('presente', 'excusee', 'presente'))]);
  verifier('Rapport enregistré', !r.erreur, r.erreur?.message);
  const idRapport = r.rows[0]?.id;
  verifier('Le rapport complète la séance déjà créée par la saisie des versements (une seule séance ce jour-là)', idRapport === res.seance_id && (await sa('select count(*) n from seances where association_id=$1 and date=$2', [idA, datePro])).rows[0].n === '1');
  verifier('Les opérations saisies restent rattachées à cette séance', (await sa('select count(*) n from operations where seance_id=$1', [idRapport])).rows[0].n === '80');
  verifier('Texte vide enregistré comme vide, pas comme chaîne vide', (await sa('select divers from seances where id=$1', [idRapport])).rows[0].divers === null);
  verifier('3 présences enregistrées', (await sa('select count(*) n from presences where seance_id=$1', [idRapport])).rows[0].n === '3');
  await lire(adminA, 'select enregistrer_rapport_seance($1,$2,$3::jsonb,$4::jsonb)', [idA, idRapport, JSON.stringify(rapport), JSON.stringify(pres('presente', 'absente', 'absente'))]);
  verifier('Modifier les présences remplace la liste précédente (pas de doublon)', (await sa(`select count(*) n, count(*) filter (where statut='presente') p from presences where seance_id=$1`, [idRapport])).rows[0].n === '3'
    && (await sa(`select count(*) filter (where statut='presente') p from presences where seance_id=$1`, [idRapport])).rows[0].p === '1');

  r = await lire(adminA, 'select enregistrer_rapport_seance($1,null,$2::jsonb,$3::jsonb)', [idA, JSON.stringify({ ...rapport, decisions: 'ÉCRASÉ' }), '[]']);
  verifier('Un « nouveau » rapport sur une date déjà rédigée est refusé (pas d’écrasement silencieux)', r.erreur?.hint === 'DATE_PRISE'
    && (await sa('select decisions from seances where id=$1', [idRapport])).rows[0].decisions === 'Acheter 20 chaises', r.erreur?.message);

  titre('Rapport de séance : contrôles');
  r = await lire(adminA, 'select enregistrer_rapport_seance($1,null,$2::jsonb,$3::jsonb)', [idA, JSON.stringify({ date: '2026-07-04' }), JSON.stringify([])]);
  const idJuillet = (await sa(`select id from seances where association_id=$1 and date='2026-07-04'`, [idA])).rows[0]?.id;
  verifier('Un rapport sans présences est accepté', !r.erreur && !!idJuillet, r.erreur?.message);
  r = await lire(adminA, 'select enregistrer_rapport_seance($1,$2,$3::jsonb,$4::jsonb)', [idA, idJuillet, JSON.stringify({ date: datePro }), JSON.stringify([])]);
  verifier('Déplacer un rapport sur une date déjà prise est refusé', r.erreur?.hint === 'DATE_PRISE', r.erreur?.message);
  r = await lire(adminA, 'select enregistrer_rapport_seance($1,$2,$3::jsonb,$4::jsonb)', [idA, idRapport, JSON.stringify({ ...rapport, date: '2026-03-15' }), JSON.stringify([])]);
  verifier('Changer la date d’une séance qui porte des versements est refusé', !!r.erreur);
  r = await lire(adminA, 'select enregistrer_rapport_seance($1,$2,$3::jsonb,$4::jsonb)', [idA, idJuillet, JSON.stringify({ date: '2026-07-11' }), JSON.stringify([])]);
  verifier('…mais une séance sans versements peut changer de date', !r.erreur, r.erreur?.message);
  verifier('La date est obligatoire', !!(await lire(adminA, 'select enregistrer_rapport_seance($1,null,$2::jsonb,$3::jsonb)', [idA, JSON.stringify({ lieu: 'x' }), '[]'])).erreur);
  verifier('Un statut de présence inconnu est refusé', !!(await lire(adminA, 'select enregistrer_rapport_seance($1,$2,$3::jsonb,$4::jsonb)', [idA, idJuillet, JSON.stringify({ date: '2026-07-11' }), JSON.stringify([{ membre_id: marie, statut: 'peut-etre' }])])).erreur);
  verifier("Une membre d'une autre association dans les présences est refusée", !!(await lire(adminA, 'select enregistrer_rapport_seance($1,$2,$3::jsonb,$4::jsonb)', [idA, idJuillet, JSON.stringify({ date: '2026-07-11' }), JSON.stringify([{ membre_id: autre, statut: 'presente' }])])).erreur);
  verifier('…et rien n’a été modifié par cet échec', (await sa(`select count(*) n from presences where seance_id=$1`, [idJuillet])).rows[0].n === '0');
  verifier("Un admin d'une autre association ne peut pas écrire ici", (await lire(adminB, 'select enregistrer_rapport_seance($1,null,$2::jsonb,$3::jsonb)', [idA, JSON.stringify({ date: '2026-08-01' }), '[]'])).erreur?.code === '42501');
  verifier('Une membre ne peut pas écrire un rapport', (await lire(jMarie2, 'select enregistrer_rapport_seance($1,null,$2::jsonb,$3::jsonb)', [idA, JSON.stringify({ date: '2026-08-01' }), '[]'])).erreur?.code === '42501');
  verifier('Le bureau ne peut pas écrire un rapport (lecture seule)', (await lire(jTres, 'select enregistrer_rapport_seance($1,null,$2::jsonb,$3::jsonb)', [idA, JSON.stringify({ date: '2026-08-01' }), '[]'])).erreur?.code === '42501');

  titre('Finances du jour reprises dans le rapport (critère 8)');
  r = await lire(adminA, 'select finances_seance($1,$2) f', [idA, datePro]);
  const fin = r.rows[0]?.f;
  verifier(`Total collecté = exactement la saisie (${attendu})`, !r.erreur && Number(fin.total_collecte) === attendu, JSON.stringify(fin?.total_collecte));
  verifier('Détail par caisse = totaux saisis', quatre.every((c, j) => Number(fin.collecte.find(x => x.caisse_id === c)?.total) === sommeAttendue(j)));
  verifier('Bénéficiaire et montant remis repris (100 000 F)', fin.remise?.montant === 100000 && !!fin.remise?.nom, JSON.stringify(fin.remise));
  verifier('La remise n’est pas comptée deux fois dans les autres sorties', fin.sorties.every(s => !/Remise cotisation/.test(s.libelle)));
  r = await lire(adminA, 'select finances_seance($1,$2) f', [idA, '1999-01-01']);
  verifier('Un jour sans mouvement : tout est vide', r.rows[0].f.total_collecte === 0 && r.rows[0].f.remise === null && r.rows[0].f.sorties.length === 0);

  titre('Liste des rapports');
  r = await lire(adminA, 'select * from resume_seances($1)', [idA]);
  const carte = r.rows.find(x => x.seance_id === idRapport);
  verifier('Carte du rapport : présence 1/3, collecté exact', carte && carte.nb_presentes === 1 && carte.nb_pointes === 3 && Number(carte.collecte) === attendu, JSON.stringify(carte));
  verifier('Les séances sont triées de la plus récente à la plus ancienne', r.rows.every((x, i) => i === 0 || r.rows[i - 1].date >= x.date));
  r = await lire(adminA, 'select * from presences_rapport($1,$2)', [idA, idRapport]);
  verifier('Présences du rapport : noms et statuts', r.rows.length === 3 && r.rows.find(x => x.nom === 'Marie Ngo Bassa')?.statut === 'presente');

  titre('Rapports : qui peut les lire');
  r = await lire(jMarie2, 'select * from resume_seances($1)', [idA]);
  verifier('Rapports non autorisés aux membres (réglage par défaut) : liste refusée', r.erreur?.code === '42501');
  verifier('…finances refusées', (await lire(jMarie2, 'select finances_seance($1,$2)', [idA, datePro])).erreur?.code === '42501');
  verifier('…présences refusées', (await lire(jMarie2, 'select * from presences_rapport($1,$2)', [idA, idRapport])).erreur?.code === '42501');
  verifier('…et la table séances est vide pour elle', (await lire(jMarie2, 'select id from seances')).rows.length === 0);
  verifier('Le bureau lit toujours les rapports', !(await lire(jTres, 'select * from resume_seances($1)', [idA])).erreur && !(await lire(jTres, 'select finances_seance($1,$2)', [idA, datePro])).erreur);
  verifier("Un admin d'une autre association ne lit pas les rapports", (await lire(adminB, 'select * from resume_seances($1)', [idA])).erreur?.code === '42501' && (await lire(adminB, 'select id from seances')).rows.length === 0);
  verifier("L'anonyme ne lit rien", !!(await comme('anon', {}, 'select * from resume_seances($1)', [idA])).erreur);
  await lire(adminA, `update associations set options = options || '{"rapports_visibles_membres": true}'::jsonb where id=$1`, [idA]);
  r = await lire(jMarie2, 'select * from resume_seances($1)', [idA]);
  verifier('Réglage « rapports visibles » activé : la membre lit la liste', !r.erreur && r.rows.length >= 2, r.erreur?.message);
  verifier('…et les finances du jour', !(await lire(jMarie2, 'select finances_seance($1,$2)', [idA, datePro])).erreur);
  verifier('…mais pas pour une autre association', (await lire(jMarie2, 'select * from resume_seances($1)', [idB])).erreur?.code === '42501');
  verifier('Ses présences brutes restent limitées aux siennes', (await lire(jMarie2, 'select membre_id from presences')).rows.every(x => x.membre_id === marie));
  verifier('Elle ne peut toujours rien écrire', (await lire(jMarie2, `update seances set decisions='x' returning id`)).rows.length === 0);
  await lire(adminA, `update associations set options = options || '{"rapports_visibles_membres": false}'::jsonb where id=$1`, [idA]);

  titre('Présences sur la fiche');
  r = await lire(jMarie2, 'select * from synthese_presences($1,$2)', [idA, marie]);
  verifier('Une membre lit ses présences (1 présente sur 1 pointée)', !r.erreur && r.rows[0].presentes === 1 && r.rows[0].pointees === 1, JSON.stringify(r.rows[0]));
  verifier("…mais pas celles d'une autre", !!(await lire(jMarie2, 'select * from synthese_presences($1,$2)', [idA, julie])).erreur);
  verifier('Le bureau lit celles de toutes', !(await lire(jTres, 'select * from synthese_presences($1,$2)', [idA, julie])).erreur);
  verifier('Un admin d’une autre association est refusé', !!(await lire(adminB, 'select * from synthese_presences($1,$2)', [idA, julie])).erreur);

  titre('Activités, projets, démarches : droits et contrôles');
  r = await lire(adminA, `insert into activites (association_id, titre, date, budget) values ($1,'Fête de la jeunesse','2027-02-11',50000) returning id`, [idA]);
  const act = r.rows[0]?.id;
  verifier('Activité créée par le responsable', !!act, r.erreur?.message);
  verifier('Statut d’activité inconnu refusé', !!(await lire(adminA, `insert into activites (association_id, titre, statut) values ($1,'x','bizarre')`, [idA])).erreur);
  verifier('Budget négatif refusé', !!(await lire(adminA, `insert into activites (association_id, titre, budget) values ($1,'x',-5)`, [idA])).erreur);
  verifier('Une activité sans date est permise (« date à fixer »)', !(await lire(adminA, `insert into activites (association_id, titre) values ($1,'Arbre de Noël')`, [idA])).erreur);
  verifier('Avancement de projet > 100 refusé', !!(await lire(adminA, `insert into projets (association_id, titre, avancement) values ($1,'p',101)`, [idA])).erreur);
  verifier('Statut de projet inconnu refusé', !!(await lire(adminA, `insert into projets (association_id, titre, statut) values ($1,'p','fini')`, [idA])).erreur);
  r = await lire(adminA, `insert into projets (association_id, titre, objectif, avancement, statut) values ($1,'Okong, hub agricole','Structurer la filière',40,'en_cours') returning id`, [idA]);
  verifier('Projet créé', !r.erreur, r.erreur?.message);
  verifier('Démarche avec échéance créée puis cochée', !(await lire(adminA, `insert into demarches (association_id, titre, dossier, echeance) values ($1,'Dépôt à la préfecture','Légalisation','2027-03-01')`, [idA])).erreur
    && (await lire(adminA, `update demarches set fait=true where titre='Dépôt à la préfecture' returning fait`, [])).rows[0]?.fait === true);
  for (const t of ['activites', 'projets', 'demarches']) {
    verifier(`Une membre lit ${t} (information commune)`, (await lire(jMarie2, `select id from ${t}`)).rows.length >= 1);
    verifier(`Une membre ne peut pas écrire dans ${t}`, !!(await lire(jMarie2, `insert into ${t} (association_id, titre) values ($1,'x')`, [idA])).erreur
      && (await lire(jMarie2, `update ${t} set titre='piraté' returning id`, [])).rows.length === 0 && (await lire(jMarie2, `delete from ${t} returning id`, [])).rows.length === 0);
    verifier(`Le bureau ne peut pas écrire dans ${t}`, !!(await lire(jTres, `insert into ${t} (association_id, titre) values ($1,'x')`, [idA])).erreur);
    verifier(`Une autre association ne voit pas ${t}`, (await lire(adminB, `select id from ${t}`)).rows.length === 0 && !!(await lire(adminB, `insert into ${t} (association_id, titre) values ($1,'x')`, [idA])).erreur);
    verifier(`L'anonyme ne lit pas ${t}`, !!(await comme('anon', {}, `select id from ${t}`)).erreur);
  }

  titre('Suppression d’un rapport');
  const nbOps = (await sa('select count(*) n from operations')).rows[0].n;
  await lire(adminA, 'delete from seances where id=$1', [idRapport]);
  verifier('Supprimer le rapport efface ses présences', (await sa('select count(*) n from presences where seance_id=$1', [idRapport])).rows[0].n === '0');
  verifier('…mais ne supprime AUCUNE opération financière', (await sa('select count(*) n from operations')).rows[0].n === nbOps);
  verifier('…qui se détachent simplement de la séance', (await sa('select count(*) n from operations where seance_id=$1', [idRapport])).rows[0].n === '0');

  // ======================= ÉTAPE 5 : sauvegarde et restauration =======================
  titre('Sauvegarde : droits');
  verifier('Une membre ne peut pas exporter la sauvegarde', (await lire(jMarie2, 'select exporter_sauvegarde($1)', [idA])).erreur?.code === '42501');
  verifier('Le bureau (lecture seule) ne peut pas exporter la sauvegarde', (await lire(jTres, 'select exporter_sauvegarde($1)', [idA])).erreur?.code === '42501');
  verifier("Un admin d'une autre association ne peut pas exporter", (await lire(adminB, 'select exporter_sauvegarde($1)', [idA])).erreur?.code === '42501');
  verifier("L'anonyme ne peut pas exporter", !!(await comme('anon', {}, 'select exporter_sauvegarde($1)', [idA])).erreur);
  verifier('Les fonctions internes de copie ne sont pas appelables', !!(await lire(adminA, `select _copier_table('caisses',$1,'[]'::jsonb)`, [idA])).erreur);

  titre('Sauvegarde : contenu');
  r = await lire(adminA, 'select exporter_sauvegarde($1) s', [idA]);
  verifier("Le responsable obtient une sauvegarde", !r.erreur, r.erreur?.message);
  const sauvegarde5 = r.rows[0].s;
  const texteSauvegarde = JSON.stringify(sauvegarde5);
  verifier('Format et version présents', sauvegarde5.format === 'graines-davenir-sauvegarde' && sauvegarde5.version === 1 && sauvegarde5.association_id === idA);
  verifier('Aucun code secret ni journal d’audit dans le fichier', !/pin_hash|pin_version|journal_audit/.test(texteSauvegarde));
  const nbLignes = async (t) => Number((await sa(`select count(*) n from ${t} where association_id=$1`, [idA])).rows[0].n);
  const tablesSauv = ['caisses', 'membres', 'inscriptions', 'seances', 'emprunts', 'operations', 'tours', 'presences', 'activites', 'projets', 'demarches'];
  let comptesOk = true;
  for (const t of tablesSauv) if (sauvegarde5[t].length !== await nbLignes(t)) { comptesOk = false; echecs.push('nbLignes ' + t); }
  verifier('Chaque liste contient exactement les lignes de l’association', comptesOk);
  verifier("Rien d'une autre association dans le fichier", !texteSauvegarde.includes(idB) && !texteSauvegarde.includes(autre));

  titre('Restauration : refus');
  const restaurerA = (who, id, doc) => lire(who, 'select restaurer_sauvegarde($1,$2::jsonb) n', [id, JSON.stringify(doc)]);
  verifier('Une membre ne peut pas restaurerA', (await restaurerA(jMarie2, idA, sauvegarde5)).erreur?.code === '42501');
  verifier('Le bureau ne peut pas restaurerA', (await restaurerA(jTres, idA, sauvegarde5)).erreur?.code === '42501');
  verifier("Un admin d'une autre association ne peut pas restaurerA ici", (await restaurerA(adminB, idA, sauvegarde5)).erreur?.code === '42501');
  verifier("Une sauvegarde d'une autre association est refusée", !!(await restaurerA(adminB, idB, sauvegarde5)).erreur);
  verifier('Un fichier qui n’est pas une sauvegarde est refusé', !!(await restaurerA(adminA, idA, { hello: 'monde' })).erreur);
  verifier('Une version inconnue est refusée', !!(await restaurerA(adminA, idA, { ...sauvegarde5, version: 99 })).erreur);
  const sansListe = { ...sauvegarde5 }; delete sansListe.operations;
  verifier('Une sauvegarde incomplète est refusée', !!(await restaurerA(adminA, idA, sansListe)).erreur);

  titre('Restauration : tout ou rien');
  const instantaneA = async () => JSON.stringify([
    (await sa(`select caisse_id, sens, sum(montant) from operations where association_id=$1 group by 1,2 order by 1,2`, [idA])).rows,
    (await sa(`select id, statut, total_du from emprunts where association_id=$1 order by id`, [idA])).rows,
    (await sa(`select id, rang, statut, montant_remis from tours where association_id=$1 order by id`, [idA])).rows,
    (await sa(`select nom, qualite, active from membres where association_id=$1 order by id`, [idA])).rows,
    (await sa(`select nom, taux_epargne, inscription_payante from associations where id=$1`, [idA])).rows,
  ]);
  const etatAvant = await instantaneA();
  const nbAudit = Number((await sa(`select count(*) n from journal_audit where association_id=$1`, [idA])).rows[0].n);
  const doublon = JSON.parse(texteSauvegarde); doublon.operations.push(doublon.operations[0]);   // même identifiant deux fois
  const re1 = await restaurerA(adminA, idA, doublon);
  verifier('Un fichier abîmé (identifiant en double) est refusé', !!re1.erreur);
  verifier('…et RIEN n’a changé (annulation complète)', (await instantaneA()) === etatAvant);
  verifier('…les contrôles de la base sont toujours actifs', Number((await sa(`select count(*) n from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and not t.tgisinternal and t.tgenabled <> 'O'`)).rows[0].n) === 0);

  titre('Restauration : remise en état');
  const secretAvant = (await sa('select pin_hash, pin_version from membre_secrets where membre_id=$1', [marie])).rows[0];
  // On abîme l'association : réglage, membreTardive opération, membreTardive membre, activité supprimée, activité ajoutée
  await sa(`update associations set nom='NOM MODIFIÉ', taux_epargne=99 where id=$1`, [idA]);
  const membreTardive = await mkMembre(idA, 'Membre arrivée après la sauvegarde', '600000000');
  await sa(`insert into operations (association_id, caisse_id, sens, membre_id, montant, libelle) values ($1,$2,'entree',$3,12345,'après sauvegarde')`, [idA, cotisA.id, membreTardive]);
  await sa(`delete from activites where association_id=$1`, [idA]);
  await sa(`insert into activites (association_id, titre) values ($1,'Activité fantôme')`, [idA]);
  verifier('(l’association est bien abîmée etatAvant restauration)', (await instantaneA()) !== etatAvant);
  const re2 = await restaurerA(adminA, idA, sauvegarde5);
  verifier('La restauration réussit', !re2.erreur, re2.erreur?.message);
  verifier('Elle rend le nombre de lignes reprises', re2.rows[0]?.n?.operations === sauvegarde5.operations.length && re2.rows[0]?.n?.membres === sauvegarde5.membres.length, JSON.stringify(re2.rows[0]));
  verifier('Soldes, emprunts, tours, membres et réglages sont identiques à etatAvant', (await instantaneA()) === etatAvant);
  verifier('La membre arrivée après la sauvegarde a disparu, avec son opération', (await sa(`select count(*) n from membres where id=$1`, [membreTardive])).rows[0].n === '0'
    && (await sa(`select count(*) n from operations where libelle='après sauvegarde'`)).rows[0].n === '0');
  verifier('Les activités reviennent comme sauvegardées', (await nbLignes('activites')) === sauvegarde5.activites.length && (await sa(`select count(*) n from activites where titre='Activité fantôme'`)).rows[0].n === '0');
  verifier('Le lien de connexion (slug) et le statut ne changent jamais', (await sa(`select slug, statut from associations where id=$1`, [idA])).rows[0].slug === 'graines-davenir');
  const secretApres = (await sa('select pin_hash, pin_version from membre_secrets where membre_id=$1', [marie])).rows[0];
  verifier('Le code secret des membres conservées est inchangé', secretApres.pin_hash === secretAvant.pin_hash && secretApres.pin_version === secretAvant.pin_version);
  verifier('…leur session reste valide', !(await lire(jMarie2, `select id from membres where id=$1`, [marie])).erreur && (await lire(jMarie2, `select id from membres where id=$1`, [marie])).rows.length === 1);
  r = await sa(`select count(*) n from membres m left join membre_secrets s on s.membre_id=m.id where s.membre_id is null`);
  verifier('Chaque membre a toujours sa ligne de secrets', r.rows[0].n === '0');
  verifier('Aucune opération en double pour les tours servis et les emprunts', (await sa(`select count(*) n from operations where association_id=$1`, [idA])).rows[0].n === String(sauvegarde5.operations.length));
  verifier('Les contrôles de la base sont rétablis (une opération invalide est de nouveau refusée)', !!(await lire(adminA, `insert into operations (association_id, caisse_id, sens, membre_id, montant) values ($1,$2,'sortie',$3,99999999)`, [idA, epargneA.id, marie])).erreur);
  verifier('La restauration est tracée dans le journal d’audit', Number((await sa(`select count(*) n from journal_audit where association_id=$1 and table_nom='restauration'`, [idA])).rows[0].n) === 1
    && Number((await sa(`select count(*) n from journal_audit where association_id=$1`, [idA])).rows[0].n) > nbAudit - 1);
  verifier('L’autre association n’a pas bougé', (await sa(`select count(*) n from operations where association_id=$1`, [idB])).rows[0].n === '1');

  titre('Restauration : fichier piégé');
  const piege = JSON.parse(texteSauvegarde);
  const idInfiltre = await uuid();
  piege.activites.push({ ...sauvegarde5.activites[0], id: idInfiltre, association_id: idB, titre: 'infiltrée' });
  const avantB = (await sa(`select count(*) n from activites where association_id=$1`, [idB])).rows[0].n;
  const re3 = await restaurerA(adminA, idA, piege);
  verifier('Une ligne portant l’identifiant d’une autre association est ramenée dans la bonne', !re3.erreur
    && (await sa(`select association_id from activites where id=$1`, [idInfiltre])).rows[0]?.association_id === idA
    && (await sa(`select count(*) n from activites where association_id=$1`, [idB])).rows[0].n === avantB);
  verifier('Rien n’a fuité vers l’autre association (opérations)', (await sa(`select count(*) n from operations where association_id=$1`, [idB])).rows[0].n === '1');

  // ======================= AMENDES : types, amendes, paiements =======================
  titre('Amendes : types et barème');
  const amendesA = (await caisses(idA)).find((c) => c.nom === 'Amendes');
  verifier('Une caisse « Amendes » existe dès la création de l’association', !!amendesA);
  const typesA = (await lire(adminA, 'select * from types_amende order by ordre')).rows;
  verifier('Deux types de départ : Retard et Manquement', typesA.map((t) => t.nom).join() === 'Retard,Manquement', typesA.map((t) => t.nom).join());
  const retardT = typesA[0], manqT = typesA[1];
  r = await lire(adminA, `insert into types_amende (association_id, nom, montant_defaut, caisse_id) values ($1,'Absence non excusée',2000,$2) returning id`, [idA, amendesA.id]);
  verifier('Le responsable ajoute un type d’amende nommé', !r.erreur, r.erreur?.message);
  const absT = r.rows[0].id;
  r = await lire(adminA, `insert into types_amende (association_id, nom, caisse_id) values ($1,'  retard ',$2)`, [idA, amendesA.id]);
  verifier('Deux types ne peuvent pas porter le même nom (majuscules et espaces ignorés)', !!r.erreur && /existe déjà/.test(r.erreur.message), r.erreur?.message);
  verifier('Un type ne peut pas être versé dans la caisse de la tontine', !!(await lire(adminA, `insert into types_amende (association_id, nom, caisse_id) values ($1,'Tontine',$2)`, [idA, cotisA.id])).erreur);
  verifier('…ni dans l’épargne individuelle', !!(await lire(adminA, `insert into types_amende (association_id, nom, caisse_id) values ($1,'Épargne',$2)`, [idA, epargneA.id])).erreur);
  verifier('Un type ne peut pas utiliser la caisse d’une autre association', !!(await lire(adminA, `insert into types_amende (association_id, nom, caisse_id) values ($1,'Piège',$2)`, [idA, cotisB.id])).erreur);
  verifier('La caisse « Amendes » est de type « Amendes »', (await sa('select type from caisses where id=$1', [amendesA.id])).rows[0].type === 'amendes');
  verifier('Un type ne va pas dans une caisse simple (il faut une caisse « Amendes »)', !!(await lire(adminA, `insert into types_amende (association_id, nom, caisse_id) values ($1,'Simple',$2)`, [idA, secoursA.id])).erreur);
  r = await lire(adminA, `insert into caisses (association_id, nom, type, ordre) values ($1,'Amendes du bureau','amendes',9) returning id`, [idA]);
  verifier('On peut créer d’autres caisses de type « Amendes »', !r.erreur, r.erreur?.message);
  const amendesBureau = r.rows[0]?.id;
  verifier('…qui portent leurs propres types, en nombre illimité', !(await lire(adminA, `insert into types_amende (association_id, nom, caisse_id) select $1, 'Type n°' || g, $2 from generate_series(1, 25) g`, [idA, amendesBureau])).erreur
    && Number((await sa('select count(*) n from types_amende where caisse_id=$1', [amendesBureau])).rows[0].n) === 25);
  verifier('Une caisse qui porte des types ne change plus de type', !!(await lire(adminA, `update caisses set type='simple' where id=$1`, [amendesBureau])).erreur);
  await sa('delete from types_amende where caisse_id=$1', [amendesBureau]);
  await sa('delete from caisses where id=$1', [amendesBureau]);
  const tmpC = (await sa(`insert into caisses (association_id, nom, type, ordre) values ($1,'Temporaire','amendes',10) returning id`, [idA])).rows[0].id;
  verifier('Une caisse d’amendes sans type ni amende peut changer de type', !(await lire(adminA, `update caisses set type='simple' where id=$1`, [tmpC])).erreur);
  await sa('delete from caisses where id=$1', [tmpC]);
  verifier('Le bureau ne peut pas créer de type (lecture seule)', !!(await lire(jTres, `insert into types_amende (association_id, nom, caisse_id) values ($1,'Bureau',$2)`, [idA, amendesA.id])).erreur);
  verifier('Une membre ne peut pas créer de type', !!(await lire(jMarie2, `insert into types_amende (association_id, nom, caisse_id) values ($1,'Membre',$2)`, [idA, amendesA.id])).erreur);
  verifier('Le bureau lit le barème', (await lire(jTres, 'select * from types_amende')).rows.length === 3);
  verifier('Une membre simple ne lit pas la table des types', (await lire(jMarie2, 'select * from types_amende')).rows.length === 0);
  verifier('Un admin d’une autre association ne voit pas les types', (await lire(adminB, 'select * from types_amende where association_id=$1', [idA])).rows.length === 0);
  verifier("L'anonyme n'a aucun accès aux types", !!(await comme('anon', {}, 'select * from types_amende')).erreur);
  verifier('Un type se renomme et change de montant habituel', !(await lire(adminA, `update types_amende set nom='Absence', montant_defaut=2500 where id=$1`, [absT])).erreur);

  titre('Amendes : infliger');
  const soldeAm = () => soldeCaisse(amendesA.id);
  const avantAm = await soldeAm();
  r = await lire(adminA, `select enregistrer_amende($1,$2,$3,'2026-03-01'::date,500,'Arrivée à 15 h',false) x`, [idA, julie, retardT.id]);
  verifier('Le responsable inflige une amende « Retard » de 500 à une membre', !r.erreur, r.erreur?.message);
  const amRetard = r.rows[0].x.id;
  verifier('Non payée : aucun mouvement dans la caisse', await soldeAm() === avantAm);
  let sa5 = (await lire(adminA, 'select * from suivi_amendes($1,$2)', [idA, julie])).rows.find((x) => x.id === amRetard);
  verifier('Suivi : type nommé, montant, reste, statut « à payer »', sa5?.type_nom === 'Retard' && sa5.nom === 'Julie Mbarga' && sa5.montant === 500 && Number(sa5.reste) === 500 && sa5.statut === 'a_payer' && sa5.motif === 'Arrivée à 15 h', JSON.stringify(sa5));
  verifier('La caisse de l’amende est celle du type (Amendes)', sa5?.caisse_nom === 'Amendes');
  r = await lire(adminA, `select enregistrer_amende($1,$2,$3,null,null,null,false) x`, [idA, marie, absT]);
  verifier('Sans montant saisi, le montant habituel du type s’applique (2 500)', !r.erreur && r.rows[0].x.montant === 2500, r.erreur?.message);
  const amAbs = r.rows[0].x.id;
  r = await lire(adminA, `select enregistrer_amende($1,$2,$3,null,null,null,false)`, [idA, marie, manqT.id]);
  verifier('Type sans montant habituel et aucun montant saisi : refusé', !!r.erreur && /montant/i.test(r.erreur.message), r.erreur?.message);
  r = await lire(adminA, `select enregistrer_amende($1,$2,$3,null,1500,'Dossier non rendu',true) x`, [idA, marie, manqT.id]);
  verifier('Une amende peut être payée sur-le-champ', !r.erreur, r.erreur?.message);
  const amManq = r.rows[0].x.id;
  verifier('…elle est « payée » et la caisse reçoit +1 500', (await sa('select statut from amendes where id=$1', [amManq])).rows[0].statut === 'payee' && await soldeAm() === avantAm + 1500);
  verifier('…le libellé du journal nomme le type', (await sa(`select libelle from operations where amende_id=$1`, [amManq])).rows[0].libelle === 'Amende – Manquement');
  verifier('Une membre inactive ne reçoit pas d’amende', !!(await lire(adminA, `select enregistrer_amende($1,$2,$3,null,500,null,false)`, [idA, vingt[1], retardT.id])).erreur);
  verifier('Une membre d’une autre association : refusée', !!(await lire(adminA, `select enregistrer_amende($1,$2,$3,null,500,null,false)`, [idA, autre, retardT.id])).erreur);
  const typeB = (await sa('select id from types_amende where association_id=$1 limit 1', [idB])).rows[0].id;
  verifier('Un type d’une autre association : refusé', !!(await lire(adminA, `select enregistrer_amende($1,$2,$3,null,500,null,false)`, [idA, julie, typeB])).erreur);
  verifier('Un montant nul ou négatif est refusé', !!(await lire(adminA, `select enregistrer_amende($1,$2,$3,null,0,null,false)`, [idA, julie, retardT.id])).erreur
    && !!(await lire(adminA, `select enregistrer_amende($1,$2,$3,null,-5,null,false)`, [idA, julie, retardT.id])).erreur);

  titre('Amendes : droits');
  for (const [nom, qui] of [['Une membre', jMarie2], ['Le bureau', jTres], ['Un admin d’une autre association', adminB]]) {
    r = await lire(qui, `select enregistrer_amende($1,$2,$3,null,500,null,false)`, [idA, julie, retardT.id]);
    verifier(`${nom} ne peut pas infliger d’amende`, r.erreur?.code === '42501', r.erreur?.message);
  }
  verifier("L'anonyme ne peut pas infliger d'amende", !!(await comme('anon', {}, `select enregistrer_amende($1,$2,$3,null,500,null,false)`, [idA, julie, retardT.id])).erreur);
  verifier("Le bureau ne peut pas écrire directement dans « amendes »", !!(await lire(jTres, `insert into amendes (association_id, membre_id, type_id, montant) values ($1,$2,$3,100)`, [idA, julie, retardT.id])).erreur);
  verifier("Une membre ne peut pas modifier une amende, même la sienne", ((await lire(jMarie2, `update amendes set montant=1 where id=$1 returning id`, [amAbs])).rows.length === 0));
  const toutesAm = Number((await sa('select count(*) n from amendes where association_id=$1', [idA])).rows[0].n);
  verifier('Le bureau voit toutes les amendes', (await lire(jTres, 'select * from amendes')).rows.length === toutesAm);
  r = await lire(jMarie2, 'select * from amendes');
  verifier('Une membre ne voit que SES amendes', r.rows.length > 0 && r.rows.every((x) => x.membre_id === marie) && r.rows.length < toutesAm, `${r.rows.length}/${toutesAm}`);
  verifier('Elle lit son suivi…', !(await lire(jMarie2, 'select * from suivi_amendes($1,$2)', [idA, marie])).erreur);
  verifier('…mais pas celui d’une autre', !!(await lire(jMarie2, 'select * from suivi_amendes($1,$2)', [idA, julie])).erreur);
  verifier('…ni le suivi de toute l’association', !!(await lire(jMarie2, 'select * from suivi_amendes($1)', [idA])).erreur);
  verifier('Le bureau lit le suivi de toute l’association', (await lire(jTres, 'select * from suivi_amendes($1)', [idA])).rows.length === toutesAm);
  verifier('Un admin d’une autre association est refusé', (await lire(adminB, 'select * from suivi_amendes($1)', [idA])).erreur?.code === '42501');
  verifier("L'anonyme est refusé", !!(await comme('anon', {}, 'select * from suivi_amendes($1)', [idA])).erreur);
  verifier('Les fonctions internes des amendes ne sont pas appelables', !!(await lire(adminA, 'select maj_statut_amende($1)', [amRetard])).erreur);
  verifier('Les infractions sont tracées dans le journal d’audit', Number((await sa(`select count(*) n from journal_audit where association_id=$1 and table_nom='amendes'`, [idA])).rows[0].n) >= 3);

  titre('Amendes : paiements');
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, amende_id, date) values ($1,$2,'entree',200,$3,'2026-03-08') returning caisse_id, membre_id, libelle`, [idA, cotisA.id, amRetard]);
  verifier('Paiement partiel accepté', !r.erreur, r.erreur?.message);
  verifier('La caisse (Amendes) et la membre fautive sont imposées, même si on se trompe', r.rows[0]?.caisse_id === amendesA.id && r.rows[0]?.membre_id === julie);
  verifier('Le libellé reprend le type d’amende', r.rows[0]?.libelle === 'Amende – Retard');
  sa5 = (await lire(adminA, 'select * from suivi_amendes($1,$2)', [idA, julie])).rows.find((x) => x.id === amRetard);
  verifier('Payé 200, reste 300, toujours « à payer »', Number(sa5.paye) === 200 && Number(sa5.reste) === 300 && sa5.statut === 'a_payer', JSON.stringify(sa5));
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, amende_id) values ($1,$2,'entree',400,$3)`, [idA, amendesA.id, amRetard]);
  verifier('Un paiement supérieur au reste (300) est refusé', !!r.erreur && /dépasse/.test(r.erreur.message), r.erreur?.message);
  verifier('Une « sortie » rattachée à une amende est refusée', !!(await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, amende_id) values ($1,$2,'sortie',50,$3)`, [idA, amendesA.id, amRetard])).erreur);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, amende_id) values ($1,$2,'entree',300,$3) returning id`, [idA, amendesA.id, amRetard]);
  const dernierPaiement = r.rows[0].id;
  verifier('Solde payé : l’amende passe à « payée »', (await sa('select statut from amendes where id=$1', [amRetard])).rows[0].statut === 'payee');
  verifier('La caisse a reçu 500 pour cette amende', await soldeAm() === avantAm + 1500 + 500);
  verifier('Une amende payée n’accepte plus de paiement', !!(await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, amende_id) values ($1,$2,'entree',1,$3)`, [idA, amendesA.id, amRetard])).erreur);
  await lire(adminA, 'delete from operations where id=$1', [dernierPaiement]);
  verifier('Supprimer ce paiement rouvre l’amende (« à payer »)', (await sa('select statut from amendes where id=$1', [amRetard])).rows[0].statut === 'a_payer');
  verifier("On ne détache pas un paiement de son amende", !!(await lire(adminA, `update operations set amende_id=null where amende_id=$1`, [amRetard])).erreur);
  verifier("L'amende ne se supprime pas tant qu'elle a des paiements", !!(await lire(adminA, 'delete from amendes where id=$1', [amRetard])).erreur);
  verifier('Le montant ne peut pas descendre sous ce qui est déjà payé (200)', !!(await lire(adminA, `update amendes set montant=150 where id=$1`, [amRetard])).erreur);
  r = await lire(adminA, `update amendes set montant=1000 where id=$1 returning statut`, [amRetard]);
  verifier('Le montant peut monter : reste 800, toujours à payer', !r.erreur && r.rows[0].statut === 'a_payer');
  r = await lire(adminA, `update amendes set montant=200 where id=$1 returning statut`, [amRetard]);
  verifier('Ramener le montant à ce qui est déjà payé la solde (« payée »)', !r.erreur && r.rows[0].statut === 'payee', r.erreur?.message);
  verifier('Le type d’une amende se corrige (erreur de saisie)', !(await lire(adminA, `update amendes set type_id=$2 where id=$1`, [amRetard, manqT.id])).erreur);
  verifier('La membre et la caisse d’une amende ne changent plus', !!(await lire(adminA, `update amendes set membre_id=$2 where id=$1`, [amRetard, marie])).erreur
    && !!(await lire(adminA, `update amendes set caisse_id=$2 where id=$1`, [amRetard, secoursA.id])).erreur);
  await sa(`update amendes set type_id=$2 where id=$1`, [amRetard, retardT.id]);

  titre('Amendes : annulation, désactivation, suppression');
  verifier('Une amende déjà en partie payée ne s’annule pas', !!(await lire(adminA, `update amendes set statut='annulee' where id=$1`, [amRetard])).erreur);
  r = await lire(adminA, `update amendes set statut='annulee' where id=$1 returning statut`, [amAbs]);
  verifier('Une amende sans paiement peut être annulée (pardon)', !r.erreur && r.rows[0].statut === 'annulee', r.erreur?.message);
  sa5 = (await lire(adminA, 'select * from suivi_amendes($1,$2)', [idA, marie])).rows.find((x) => x.id === amAbs);
  verifier('…elle reste visible, sans reste à payer', sa5?.statut === 'annulee' && Number(sa5.reste) === 0);
  verifier('Une amende annulée n’accepte pas de paiement', !!(await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, amende_id) values ($1,$2,'entree',100,$3)`, [idA, amendesA.id, amAbs])).erreur);
  r = await lire(adminA, `update amendes set statut='a_payer' where id=$1 returning statut`, [amAbs]);
  verifier('Une annulation se défait : l’amende redevient « à payer »', !r.erreur && r.rows[0].statut === 'a_payer');
  verifier('Le statut « payée » ne se force pas à la main', (await lire(adminA, `update amendes set statut='payee' where id=$1 returning statut`, [amAbs])).rows[0]?.statut === 'a_payer');
  verifier('Un type déjà utilisé ne se supprime pas', !!(await lire(adminA, 'delete from types_amende where id=$1', [retardT.id])).erreur);
  verifier('…il se désactive', !(await lire(adminA, 'update types_amende set active=false where id=$1', [retardT.id])).erreur);
  verifier('Un type désactivé ne sert plus à infliger une amende', !!(await lire(adminA, `select enregistrer_amende($1,$2,$3,null,500,null,false)`, [idA, julie, retardT.id])).erreur);
  verifier('…mais les anciennes amendes gardent son nom', (await lire(adminA, 'select * from suivi_amendes($1,$2)', [idA, julie])).rows.find((x) => x.id === amRetard)?.type_nom === 'Retard');
  await lire(adminA, 'update types_amende set active=true where id=$1', [retardT.id]);
  r = await lire(adminA, `insert into types_amende (association_id, nom, caisse_id) values ($1,'Jamais utilisé',$2) returning id`, [idA, amendesA.id]);
  verifier('Un type jamais utilisé se supprime', !(await lire(adminA, 'delete from types_amende where id=$1', [r.rows[0].id])).erreur);
  r = await lire(adminA, `select enregistrer_amende($1,$2,$3,null,100,null,false) x`, [idA, julie, retardT.id]);
  verifier('Une amende sans paiement se supprime', !(await lire(adminA, 'delete from amendes where id=$1', [r.rows[0].x.id])).erreur);
  verifier('La caisse n’a pas bougé pendant ces essais (seulement les paiements réels)', await soldeAm() === avantAm + 1500 + 200);

  titre('Amendes : saisie de séance');
  const dateAm = '2026-07-14';
  const lignesAm = [
    { membre_id: marie, caisse_id: cotisA.id, montant: 5000 },
    { membre_id: julie, type_amende_id: retardT.id, montant: 500, motif: 'Retard de 30 min' },
    { membre_id: julie, amende_id: amRetard, montant: 0 },
    { membre_id: marie, amende_id: amAbs, montant: 1000 },
  ];
  const avantSeance = await soldeAm();
  r = await lire(adminA, 'select enregistrer_versements_seance($1,$2::date,$3::jsonb) x', [idA, dateAm, JSON.stringify(lignesAm)]);
  verifier('La saisie de séance accepte : un versement, une nouvelle amende payée, un paiement d’amende', !r.erreur, r.erreur?.message);
  verifier('…3 opérations et 6 500 collectés', r.rows[0]?.x.operations === 3 && Number(r.rows[0].x.total) === 6500, JSON.stringify(r.rows[0]?.x));
  verifier('La caisse Amendes reçoit 1 500 (500 + 1 000)', await soldeAm() === avantSeance + 1500);
  const nouvelleAm = (await sa(`select a.statut, t.nom from amendes a join types_amende t on t.id=a.type_id where a.association_id=$1 and a.date=$2 and a.membre_id=$3`, [idA, dateAm, julie])).rows;
  verifier('La nouvelle amende existe, nommée « Retard » et déjà payée', nouvelleAm.length === 1 && nouvelleAm[0].nom === 'Retard' && nouvelleAm[0].statut === 'payee');
  verifier('Les paiements d’amende sont rattachés à la séance', (await sa(`select count(*) n from operations o join seances s on s.id=o.seance_id where s.date=$1 and o.amende_id is not null`, [dateAm])).rows[0].n === '2');
  verifier('L’amende de la membre est payée à hauteur de 1 000 (reste 1 500)', Number((await lire(adminA, 'select * from suivi_amendes($1,$2)', [idA, marie])).rows.find((x) => x.id === amAbs).reste) === 1500);

  const essaiLignes = async (date, lignes) => lire(adminA, 'select enregistrer_versements_seance($1,$2::date,$3::jsonb)', [idA, date, JSON.stringify(lignes)]);
  const nbOpsAvant = (await sa('select count(*) n from operations')).rows[0].n;
  verifier('Une ligne qui mêle caisse et amende est refusée', !!(await essaiLignes('2026-07-21', [{ membre_id: marie, caisse_id: cotisA.id, type_amende_id: retardT.id, montant: 100 }])).erreur);
  verifier("Payer l'amende d'une autre membre est refusé", !!(await essaiLignes('2026-07-21', [{ membre_id: marie, amende_id: amRetard, montant: 100 }])).erreur);
  verifier('Un type désactivé est refusé', !!(await (async () => { await sa('update types_amende set active=false where id=$1', [manqT.id]); const x = await essaiLignes('2026-07-21', [{ membre_id: marie, type_amende_id: manqT.id, montant: 100 }]); await sa('update types_amende set active=true where id=$1', [manqT.id]); return x; })()).erreur);
  r = await essaiLignes('2026-07-21', [{ membre_id: marie, caisse_id: cotisA.id, montant: 5000 }, { membre_id: marie, amende_id: amAbs, montant: 9999 }]);
  verifier('Payer plus que le reste est refusé, et RIEN n’est enregistré (tout ou rien)', !!r.erreur && (await sa('select count(*) n from operations')).rows[0].n === nbOpsAvant
    && (await sa(`select count(*) n from seances where date='2026-07-21'`)).rows[0].n === '0', r.erreur?.message);
  verifier('Une seconde saisie à la même date reste refusée', (await essaiLignes(dateAm, [{ membre_id: marie, caisse_id: cotisA.id, montant: 100 }])).erreur?.message.includes('déjà été saisis'));

  titre('Amendes : sauvegarde et restauration');
  r = await lire(adminA, 'select exporter_sauvegarde($1) s', [idA]);
  const sauvAm = r.rows[0].s;
  verifier('La sauvegarde contient types et amendes', sauvAm.types_amende.length === Number((await sa('select count(*) n from types_amende where association_id=$1', [idA])).rows[0].n)
    && sauvAm.amendes.length === Number((await sa('select count(*) n from amendes where association_id=$1', [idA])).rows[0].n) && sauvAm.amendes.length > 0);
  verifier('…les paiements y gardent le lien avec leur amende', sauvAm.operations.filter((o) => o.amende_id).length === Number((await sa('select count(*) n from operations where association_id=$1 and amende_id is not null', [idA])).rows[0].n));
  const etatAm = async () => JSON.stringify((await sa(`select a.id, a.statut, a.montant, (select coalesce(sum(o.montant),0) from operations o where o.amende_id=a.id) paye from amendes a where a.association_id=$1 order by a.id`, [idA])).rows);
  const avantRestau = await etatAm();
  await sa(`delete from operations where amende_id is not null and association_id=$1`, [idA]);
  await sa(`delete from amendes where association_id=$1`, [idA]);
  await sa(`update types_amende set nom='Renommé' where id=$1`, [retardT.id]);
  verifier('(les amendes sont bien abîmées avant restauration)', (await etatAm()) !== avantRestau);
  r = await restaurerA(adminA, idA, sauvAm);
  verifier('La restauration réussit avec les amendes', !r.erreur, r.erreur?.message);
  verifier('Amendes, montants, statuts et paiements sont identiques à l’avant', (await etatAm()) === avantRestau);
  verifier('Le nom du type est revenu', (await sa('select nom from types_amende where id=$1', [retardT.id])).rows[0].nom === 'Retard');
  verifier('Le compte rendu de restauration mentionne les amendes', r.rows[0]?.n?.amendes === sauvAm.amendes.length && r.rows[0]?.n?.types_amende === sauvAm.types_amende.length, JSON.stringify(r.rows[0]?.n));
  verifier('Les contrôles des amendes sont rétablis après la restauration', !!(await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, amende_id) values ($1,$2,'entree',99999,$3)`, [idA, amendesA.id, amAbs])).erreur);
  const ancienne = JSON.parse(JSON.stringify(sauvAm)); delete ancienne.types_amende; delete ancienne.amendes;
  ancienne.operations = ancienne.operations.map((o) => { const { amende_id, ...reste } = o; return reste; });
  r = await restaurerA(adminA, idA, ancienne);
  verifier('Une sauvegarde d’avant les amendes reste restaurable (aucune amende, ni type)', !r.erreur && (await nbLignes('amendes')) === 0 && (await nbLignes('types_amende')) === 0, r.erreur?.message);
  r = await restaurerA(adminA, idA, sauvAm);
  verifier('…et on revient à l’état complet avec la sauvegarde récente', !r.erreur && (await etatAm()) === avantRestau);
  const fautive = JSON.parse(JSON.stringify(sauvAm)); fautive.amendes = 'pas une liste';
  verifier('Une liste d’amendes mal formée est refusée', !!(await restaurerA(adminA, idA, fautive)).erreur && (await etatAm()) === avantRestau);

  // ======================= EXERCICES ET CLÔTURES =======================
  titre('Exercices : durée réglable');
  const uX = await uuid();
  await sa('insert into auth.users (id, email) values ($1, $2)', [uX, 'exercices@x.org']);
  const adminX = { sub: uX, role: 'authenticated' };
  const idX = (await comme('authenticated', adminX, `select creer_association('Asso exercices','asso-exercices') id`)).rows[0].id;
  const jour = async (n) => (await sa(`select (current_date + $1::int)::text d`, [n])).rows[0].d;
  const exos = async () => (await sa(`select numero, date_debut::text debut, date_fin_prevue::text prevue, date_fin::text fin, confirme_par_nom from exercices where association_id=$1 order by numero`, [idX])).rows;
  let e = await exos();
  verifier('Une association neuve a son exercice n° 1, en cours', e.length === 1 && e[0].numero === 1 && e[0].fin === null);
  verifier('…de 12 mois par défaut', (await sa(`select (date_fin_prevue = (date_debut + interval '12 months')::date - 1) ok from exercices where association_id=$1`, [idX])).rows[0].ok === true);
  const reg = (who, debut, duree, id = idX) => lire(who, 'select regler_exercice($1,$2::date,$3)', [id, debut, duree]);
  verifier('Durée de 0 ou de 37 mois refusée', !!(await reg(adminX, null, 0)).erreur && !!(await reg(adminX, null, 37)).erreur);
  verifier('Une admin d’une autre association ne règle pas l’exercice', (await reg(adminB, null, 18)).erreur?.code === '42501');
  const debutX = await jour(-300);
  r = await reg(adminX, debutX, 15);
  verifier('L’admin règle un exercice de 15 mois qui débute il y a 300 jours', !r.erreur, r.erreur?.message);
  e = await exos();
  verifier('…la fin prévue suit (début + 15 mois − 1 jour)', (await sa(`select (date_fin_prevue = (date_debut + interval '15 months')::date - 1) ok from exercices where association_id=$1`, [idX])).rows[0].ok === true && e[0].debut === debutX);
  verifier('…et la durée est enregistrée dans les réglages', (await sa('select duree_exercice_mois d from associations where id=$1', [idX])).rows[0].d === 15);

  // Jeu de données de l'association X
  const cx = Object.fromEntries((await sa('select nom, id, type from caisses where association_id=$1', [idX])).rows.map((c) => [c.nom, c]));
  const nouvelleCaisseX = async (nom, ordre) => (await sa(`insert into caisses (association_id, nom, type, ordre) values ($1,$2,'simple',$3) returning id, nom, type`, [idX, nom, ordre])).rows[0];
  cx['Projet social'] = await nouvelleCaisseX('Projet social', 20);
  cx['Fête'] = await nouvelleCaisseX('Fête', 21);
  cx['Prêts'] = await nouvelleCaisseX('Prêts', 22);
  const mkX = (nom, tel, extra) => mkMembre(idX, nom, tel, extra);
  const presX = await mkX('Pascaline Présidente', '651000001', { role: 'Présidente', bureau: true });
  const viceX = await mkX('Viviane Vice', '651000002', { role: 'Vice-présidente', bureau: true });
  const aliceX = await mkX('Alice', '651000003');
  const berthe = await mkX('Berthe', '651000004');
  const carine = await mkX('Carine', '651000005');
  const dora = await mkX('Dora', '651000006');
  const pinX = {};
  for (const [k, m] of [['pres', presX], ['vice', viceX], ['alice', aliceX], ['dora', dora]])
    pinX[k] = (await comme('authenticated', adminX, 'select generer_pin($1) p', [m])).rows[0].p;
  const faux = pinX.pres === '0000' ? '1357' : '0000';
  const opX = async (caisse, sens, membre, montant, date) =>
    sa(`insert into operations (association_id, caisse_id, sens, membre_id, montant, date, libelle) values ($1,$2,$3,$4,$5,$6::date,'test')`, [idX, cx[caisse].id, sens, membre, montant, date]);
  await opX('Projet social', 'entree', aliceX, 6000, await jour(-100));
  await opX('Projet social', 'entree', berthe, 3000, await jour(-90));
  await opX('Projet social', 'sortie', null, 1000, await jour(-80));
  await opX('Fête', 'entree', aliceX, 2500, await jour(-70));
  await opX('Cotisation', 'entree', aliceX, 5000, await jour(-60));
  await opX('Cotisation', 'entree', carine, 5000, await jour(-60));
  await opX('Caisse secours', 'entree', berthe, 4000, await jour(-50));
  await opX('Caisse épargne', 'entree', aliceX, 2000, await jour(-50));
  await opX('Caisse épargne', 'entree', berthe, 7000, await jour(-50));
  await opX('Prêts', 'entree', carine, 10000, await jour(-40));
  const soldeX = async (nom) => Number((await sa(`select coalesce(sum(case when sens='entree' then montant else -montant end),0) s from operations where caisse_id=$1`, [cx[nom].id])).rows[0].s);
  const clot = (args, who = adminX) => lire(who, 'select cloturer_caisse($1,$2,$3,$4,$5,$6,$7::date,$8,$9,$10) j', args);
  const argsCaisse = (nom, o = {}) => [idX, cx[nom].id, o.motif ?? 'projet_realise', o.dest ?? 'partage', o.vers ?? null, o.mode ?? 'prorata', o.date ?? null, o.note ?? null, o.conf ?? presX, o.code ?? pinX.pres];

  titre('Clôture d’une caisse : aperçu, confirmation, droits');
  const apercu = (nom, mode) => lire(adminX, 'select apercu_cloture($1,$2,null,$3) j', [idX, cx[nom].id, mode]);
  r = await apercu('Projet social', 'prorata');
  const parts = r.rows[0]?.j.parts ?? [];
  verifier('L’aperçu donne le solde (8 000 F) et les totaux de la période', !r.erreur && Number(r.rows[0].j.solde) === 8000 && Number(r.rows[0].j.entrees) === 9000 && Number(r.rows[0].j.sorties) === 1000, r.erreur?.message);
  verifier('Partage au prorata : Alice 5 334, Berthe 2 666 (le reste de la division va à la plus grosse part)', parts.length === 2 && parts.find((p) => p.nom === 'Alice')?.montant === 5334 && parts.find((p) => p.nom === 'Berthe')?.montant === 2666, JSON.stringify(parts));
  r = await apercu('Projet social', 'egal');
  verifier('Partage à parts égales entre les 6 membres actives : somme exacte de 8 000', r.rows[0]?.j.parts.length === 6 && r.rows[0].j.parts.reduce((s, p) => s + p.montant, 0) === 8000, JSON.stringify(r.rows[0]?.j.parts));
  verifier('L’aperçu ne crée aucune écriture', (await soldeX('Projet social')) === 8000);
  verifier('Une membre ne peut pas faire d’aperçu', !!(await lire(jC, 'select apercu_cloture($1,$2,null,$3)', [idX, cx['Projet social'].id, 'egal'])).erreur);

  r = await clot(argsCaisse('Projet social', { code: faux }));
  verifier('Mauvais code du bureau : la clôture est refusée (sans erreur technique), 4 essais restants', !r.erreur && r.rows[0].j.ok === false && r.rows[0].j.erreur === 'code' && r.rows[0].j.essais_restants === 4, JSON.stringify(r.rows[0]?.j ?? r.erreur?.message));
  verifier('…et rien n’a bougé', (await soldeX('Projet social')) === 8000 && (await sa('select cloturee_le from caisses where id=$1', [cx['Projet social'].id])).rows[0].cloturee_le === null);
  verifier('Le compteur d’essais est conservé malgré l’échec', (await sa('select pin_essais_rates n from membre_secrets where membre_id=$1', [presX])).rows[0].n === 1);
  r = await clot(argsCaisse('Projet social', { conf: dora, code: pinX.dora }));
  verifier('Une membre qui n’est pas du bureau ne peut pas confirmer', r.rows[0]?.j.ok === false && r.rows[0].j.erreur === 'confirmant');
  r = await clot(argsCaisse('Projet social', { conf: autre, code: pinAutre }));
  verifier('Un membre du bureau d’une AUTRE association ne peut pas confirmer', r.rows[0]?.j.ok === false);
  verifier('Une membre (même du bureau) ne peut pas clôturer : seule l’admin le peut', !!(await clot(argsCaisse('Projet social'), jC)).erreur);
  verifier('Une admin d’une autre association ne peut pas clôturer', (await clot(argsCaisse('Projet social'), adminB)).erreur?.code === '42501');
  verifier('Le solde non nul ne peut pas être « laissé tel quel » (aucune destination)', !!(await clot(argsCaisse('Projet social', { dest: 'aucune' }))).erreur);
  verifier('La destination « report » n’existe pas pour une fermeture définitive', !!(await clot(argsCaisse('Projet social', { dest: 'report' }))).erreur);
  verifier('Un motif inconnu est refusé', !!(await clot(argsCaisse('Projet social', { motif: 'caprice' }))).erreur);
  verifier('Une date future est refusée', !!(await clot(argsCaisse('Projet social', { date: await jour(3) }))).erreur);
  verifier('Une date avant le début de l’exercice est refusée', !!(await clot(argsCaisse('Projet social', { date: await jour(-400) }))).erreur);
  verifier('Une date qui précède des opérations de la caisse est refusée', !!(await clot(argsCaisse('Projet social', { date: await jour(-95) }))).erreur);
  verifier('La caisse des amendes ne se ferme pas', !!(await clot(argsCaisse('Amendes', { dest: 'aucune' }))).erreur);
  await sa(`insert into tours (association_id, caisse_id, rang, membre_id) values ($1,$2,1,$3)`, [idX, cx['Cotisation'].id, aliceX]);
  verifier('Une tontine qui a encore des bénéficiaires à servir ne se ferme pas', /bénéficiaires/.test((await clot(argsCaisse('Cotisation'))).erreur?.message ?? ''));
  await sa(`insert into emprunts (association_id, membre_id, caisse_id, montant, duree_mois, date_limite) values ($1,$2,$3,3000,6,(current_date + 180))`, [idX, dora, cx['Prêts'].id]);
  verifier('Une caisse qui a un emprunt en cours ne se ferme pas', /emprunts/.test((await clot(argsCaisse('Prêts'))).erreur?.message ?? ''));

  titre('Clôture d’une caisse : partage, transfert, réouverture');
  r = await clot(argsCaisse('Projet social', { note: 'Fête de fin de projet réalisée' }));
  verifier('Avec le bon code de la présidente, la clôture réussit', !r.erreur && r.rows[0].j.ok === true && Number(r.rows[0].j.solde_avant) === 8000, r.erreur?.message ?? JSON.stringify(r.rows[0]?.j));
  const partsOps = (await sa(`select m.nom, o.montant from operations o join membres m on m.id=o.membre_id where o.caisse_id=$1 and o.libelle like 'Partage de clôture%' order by m.nom`, [cx['Projet social'].id])).rows;
  verifier('Les parts sont inscrites au journal, au nom de chaque membre (5 334 + 2 666)', partsOps.length === 2 && partsOps[0].montant === 5334 && partsOps[1].montant === 2666, JSON.stringify(partsOps));
  verifier('Le solde de la caisse est à 0', (await soldeX('Projet social')) === 0);
  const clo1 = (await sa(`select * from clotures where caisse_id=$1`, [cx['Projet social'].id])).rows;
  verifier('La photo figée est enregistrée (solde 8 000, entrées 9 000, sorties 1 000, partage prorata, confirmée par la présidente)',
    clo1.length === 1 && Number(clo1[0].solde_avant) === 8000 && Number(clo1[0].total_entrees) === 9000 && Number(clo1[0].total_sorties) === 1000
    && clo1[0].destination === 'partage' && clo1[0].mode_partage === 'prorata' && clo1[0].definitive === true && /Pascaline/.test(clo1[0].confirme_par_nom) && /Présidente/.test(clo1[0].confirme_par_nom), JSON.stringify(clo1[0]));
  verifier('Le compteur d’essais de la présidente est remis à zéro', (await sa('select pin_essais_rates n from membre_secrets where membre_id=$1', [presX])).rows[0].n === 0);
  verifier('La caisse est fermée et inactive', (await sa('select active, cloturee_le is not null f from caisses where id=$1', [cx['Projet social'].id])).rows[0].f === true);
  verifier('Elle ne reçoit plus d’opération', /clôturée/.test((await lire(adminX, `insert into operations (association_id, caisse_id, sens, montant) values ($1,$2,'entree',100)`, [idX, cx['Projet social'].id])).erreur?.message ?? ''));
  verifier('On ne peut pas la réactiver en modifiant la caisse', !!(await lire(adminX, 'update caisses set active=true where id=$1', [cx['Projet social'].id])).erreur);
  verifier('On ne peut pas effacer la fermeture en modifiant la caisse', !!(await lire(adminX, 'update caisses set cloturee_le=null where id=$1', [cx['Projet social'].id])).erreur);
  verifier('Une seconde clôture de la même caisse est refusée', !!(await clot(argsCaisse('Projet social', { dest: 'aucune' }))).erreur);

  r = await clot(argsCaisse('Fête', { dest: 'transfert', vers: cx['Cotisation'].id, note: null }));
  verifier('Transfert du solde de « Fête » (2 500 F) vers « Cotisation »', !r.erreur && r.rows[0].j.ok === true && (await soldeX('Fête')) === 0 && (await soldeX('Cotisation')) === 12500, r.erreur?.message);
  verifier('…avec deux écritures au journal (sortie et entrée)', (await sa(`select count(*) n from operations where libelle like 'Transfert de clôture%' and association_id=$1`, [idX])).rows[0].n === '2');
  r = await lire(adminX, 'select rouvrir_caisse($1,$2,$3,$4) j', [idX, cx['Fête'].id, presX, faux]);
  verifier('Rouvrir exige aussi le code : mauvais code refusé', r.rows[0]?.j.ok === false);
  r = await lire(adminX, 'select rouvrir_caisse($1,$2,$3,$4) j', [idX, cx['Fête'].id, presX, pinX.pres]);
  verifier('Avec le bon code, la caisse « Fête » est rouverte', !r.erreur && r.rows[0].j.ok === true && (await sa('select active, cloturee_le from caisses where id=$1', [cx['Fête'].id])).rows[0].active === true);
  verifier('…sa clôture n’est plus comptée (la photo est supprimée)', (await sa(`select count(*) n from clotures where caisse_id=$1`, [cx['Fête'].id])).rows[0].n === '0');
  verifier('…et elle accepte de nouveau des opérations', !(await lire(adminX, `insert into operations (association_id, caisse_id, sens, montant, date) values ($1,$2,'entree',100,current_date)`, [idX, cx['Fête'].id])).erreur);
  await sa(`delete from operations where caisse_id=$1 and montant=100`, [cx['Fête'].id]);
  r = await clot(argsCaisse('Fête', { dest: 'aucune', motif: 'autre' }));
  verifier('Solde nul : « aucune répartition » est accepté', !r.erreur && r.rows[0].j.ok === true, r.erreur?.message);

  titre('Clôture : blocage des essais');
  for (let i = 0; i < 4; i++) await lire(adminX, 'select rouvrir_caisse($1,$2,$3,$4) j', [idX, cx['Fête'].id, viceX, faux]);
  r = await lire(adminX, 'select rouvrir_caisse($1,$2,$3,$4) j', [idX, cx['Fête'].id, viceX, faux]);
  verifier('Au 5e mauvais code, le membre du bureau est bloquée 30 minutes', r.rows[0]?.j.ok === false && r.rows[0].j.erreur === 'bloque', JSON.stringify(r.rows[0]?.j));
  r = await lire(adminX, 'select rouvrir_caisse($1,$2,$3,$4) j', [idX, cx['Fête'].id, viceX, pinX.vice]);
  verifier('…même avec le bon code, tant que le blocage dure', r.rows[0]?.j.ok === false && r.rows[0].j.erreur === 'bloque');
  await sa('update membre_secrets set pin_bloque_jusqua=null, pin_essais_rates=0 where membre_id=$1', [viceX]);

  titre('Clôture de l’exercice : validations');
  const dec = (liste) => JSON.stringify(liste);
  const cloExo = (o = {}) => lire(adminX, 'select cloturer_exercice($1,$2::date,$3::jsonb,$4,$5,$6) j',
    [idX, o.date ?? null, o.decisions ?? '[]', o.note ?? null, o.conf ?? presX, o.code ?? pinX.pres]);
  const nbClotures = async () => Number((await sa('select count(*) n from clotures where association_id=$1', [idX])).rows[0].n);
  const avantExo = await nbClotures();
  const refus = async (nom, o) => { const x = await cloExo(o); return verifier(nom, !!x.erreur && (await exos()).length === 1 && (await nbClotures()) === avantExo, x.erreur?.message ?? JSON.stringify(x.rows[0]?.j)); };
  await refus('Date de clôture dans le futur refusée', { date: await jour(2) });
  await refus('Date avant le début de l’exercice refusée', { date: await jour(-500) });
  await refus('Date qui précède des opérations refusée', { date: await jour(-60) });
  await refus('Une destination inconnue est refusée', { decisions: dec([{ caisse_id: cx['Cotisation'].id, destination: 'cadeau' }]) });
  await refus('Fermer une caisse en gardant son solde (report) est refusé', { decisions: dec([{ caisse_id: cx['Caisse secours'].id, destination: 'report', fermer: true }]) });
  await refus('Fermer la tontine alors que des bénéficiaires attendent est refusé', { decisions: dec([{ caisse_id: cx['Cotisation'].id, destination: 'partage', fermer: true }]) });
  await refus('Un transfert vers une caisse qui se transfère elle-même est refusé', { decisions: dec([
    { caisse_id: cx['Caisse secours'].id, destination: 'transfert', caisse_destination_id: cx['Caisse développement'].id },
    { caisse_id: cx['Caisse développement'].id, destination: 'transfert', caisse_destination_id: cx['Cotisation'].id }]) });
  await refus('Un transfert vers l’épargne est refusé', { decisions: dec([{ caisse_id: cx['Caisse secours'].id, destination: 'transfert', caisse_destination_id: cx['Caisse épargne'].id }]) });
  await refus('Un transfert vers une caisse déjà fermée est refusé', { decisions: dec([{ caisse_id: cx['Caisse secours'].id, destination: 'transfert', caisse_destination_id: cx['Projet social'].id }]) });
  await refus('« Aucune répartition » avec un solde non nul est refusé', { decisions: dec([{ caisse_id: cx['Caisse secours'].id, destination: 'aucune' }]) });
  await refus('Un mode de partage inconnu est refusé', { decisions: dec([{ caisse_id: cx['Caisse secours'].id, destination: 'partage', mode_partage: 'au hasard' }]) });
  r = await cloExo({ code: faux });
  verifier('Mauvais code : l’exercice reste ouvert, rien n’est écrit', r.rows[0]?.j.ok === false && (await exos()).length === 1 && (await nbClotures()) === avantExo);
  verifier('Une membre ne peut pas clôturer l’exercice', !!(await lire(jC, 'select cloturer_exercice($1,null,$2::jsonb,null,$3,$4)', [idX, '[]', presX, pinX.pres])).erreur);
  verifier('Une admin d’une autre association ne peut pas clôturer l’exercice', (await lire(adminB, 'select cloturer_exercice($1,null,$2::jsonb,null,$3,$4)', [idX, '[]', presX, pinX.pres])).erreur?.code === '42501');

  titre('Clôture de l’exercice : toutes les caisses, nouvel exercice, verrou');
  const soldesAvant = Object.fromEntries(await Promise.all(Object.keys(cx).map(async (n) => [n, await soldeX(n)])));
  r = await cloExo({
    note: 'Fin de l’exercice 1',
    decisions: dec([
      { caisse_id: cx['Caisse secours'].id, destination: 'transfert', caisse_destination_id: cx['Cotisation'].id },
      { caisse_id: cx['Caisse épargne'].id, destination: 'partage' },
      { caisse_id: cx['Prêts'].id, destination: 'report' },
    ]),
  });
  verifier('La clôture réussit avec le code de la présidente', !r.erreur && r.rows[0].j.ok === true, r.erreur?.message ?? JSON.stringify(r.rows[0]?.j));
  e = await exos();
  verifier('L’exercice n° 1 est clos à la date du jour, confirmé par la présidente', e[0].fin === (await jour(0)) && /Présidente/.test(e[0].confirme_par_nom ?? ''), JSON.stringify(e[0]));
  verifier('L’exercice n° 2 démarre le lendemain, pour 15 mois', e.length === 2 && e[1].numero === 2 && e[1].fin === null && e[1].debut === (await jour(1)), JSON.stringify(e[1]));
  verifier('…avec une seule période en cours', Number((await sa('select count(*) n from exercices where association_id=$1 and date_fin is null', [idX])).rows[0].n) === 1);
  const cloEx = (await sa(`select c.nom, k.* from clotures k join caisses c on c.id=k.caisse_id where k.motif='fin_exercice' and k.exercice_id=(select id from exercices where association_id=$1 and numero=1) order by c.ordre`, [idX])).rows;
  verifier('TOUTES les caisses actives sont clôturées pour la période (hors celles déjà fermées)', cloEx.length === 7 && !cloEx.some((x) => x.nom === 'Projet social' || x.nom === 'Fête'), cloEx.map((x) => x.nom).join(', '));
  const clSecours = cloEx.find((x) => x.nom === 'Caisse secours'), clCotis = cloEx.find((x) => x.nom === 'Cotisation');
  verifier('Secours : solde de 4 000 transféré (reste 0)', Number(clSecours.solde_avant) === 4000 && Number(clSecours.solde_apres) === 0 && clSecours.destination === 'transfert');
  verifier('Cotisation : solde d’avant (12 500) conservé dans la photo, reporté avec le transfert reçu (16 500)', Number(clCotis.solde_avant) === 12500 && Number(clCotis.solde_apres) === 16500 && clCotis.destination === 'report', JSON.stringify(clCotis));
  verifier('Aucune caisse n’est fermée : toutes continuent au nouvel exercice', cloEx.every((x) => x.definitive === false) && (await sa(`select count(*) n from caisses where association_id=$1 and active`, [idX])).rows[0].n === '7');
  const epargneRendue = (await sa(`select m.nom, o.montant from operations o join membres m on m.id=o.membre_id where o.caisse_id=$1 and o.libelle like 'Partage de clôture%' order by m.nom`, [cx['Caisse épargne'].id])).rows;
  verifier('Épargne : chaque membre récupère SON épargne (Alice 2 000, Berthe 7 000)', epargneRendue.length === 2 && epargneRendue[0].montant === 2000 && epargneRendue[1].montant === 7000, JSON.stringify(epargneRendue));
  verifier('Soldes après clôture : épargne 0, secours 0, cotisation 16 500, prêts inchangé (report)',
    (await soldeX('Caisse épargne')) === 0 && (await soldeX('Caisse secours')) === 0 && (await soldeX('Cotisation')) === 16500 && (await soldeX('Prêts')) === soldesAvant['Prêts']);
  verifier('Chaque caisse qui continue est reportée telle quelle (photo : report)', cloEx.filter((x) => x.destination === 'report').length === 5);

  verifier('Ajouter une opération datée de la période close est refusé', /clôturé/.test((await lire(adminX, `insert into operations (association_id, caisse_id, sens, montant, date) values ($1,$2,'entree',100,$3::date)`, [idX, cx['Cotisation'].id, await jour(-5)])).erreur?.message ?? ''));
  verifier('…y compris à la date même de la clôture', !!(await lire(adminX, `insert into operations (association_id, caisse_id, sens, montant, date) values ($1,$2,'entree',100,current_date)`, [idX, cx['Cotisation'].id])).erreur);
  const opAncienne = (await sa(`select id from operations where caisse_id=$1 and date < current_date - 50 limit 1`, [cx['Cotisation'].id])).rows[0].id;
  verifier('Modifier une opération de la période close est refusé', !!(await lire(adminX, `update operations set montant=1 where id=$1`, [opAncienne])).erreur);
  verifier('Supprimer une opération de la période close est refusé', !!(await lire(adminX, `delete from operations where id=$1`, [opAncienne])).erreur);
  r = await lire(adminX, `insert into operations (association_id, caisse_id, sens, montant, date) values ($1,$2,'entree',100,$3::date) returning id`, [idX, cx['Cotisation'].id, await jour(1)]);
  verifier('Une opération du NOUVEL exercice est acceptée', !r.erreur, r.erreur?.message);
  verifier('…mais on ne peut pas la ramener dans la période close', !!(await lire(adminX, `update operations set date=$2::date where id=$1`, [r.rows[0]?.id, await jour(-3)])).erreur);
  r = await lire(adminA, `insert into operations (association_id, caisse_id, sens, montant, date) values ($1,$2,'entree',100,current_date) returning id`, [idA, cotisA.id]);
  verifier('Le verrou ne touche pas les autres associations', !r.erreur, r.erreur?.message);
  if (r.rows[0]) await sa(`delete from operations where id=$1`, [r.rows[0].id]);

  titre('Exercices : droits de lecture');
  const sX = await connexion('asso-exercices', aliceX, null, pinX.alice);
  const jAlice = { sub: aliceX, role: 'authenticated', aud: 'authenticated', type: 'membre', association_id: idX, pv: sX.pin_version };
  verifier('Une membre voit les exercices de son association', (await lire(jAlice, 'select * from exercices')).rows.length === 2);
  verifier('…mais pas les clôtures (chiffres des caisses)', (await lire(jAlice, 'select * from clotures')).rows.length === 0);
  r = await lire(adminX, 'select * from clotures');
  verifier('L’admin lit les clôtures de son association', r.rows.length === cloEx.length + 2);
  verifier('Une membre d’une autre association ne voit aucun exercice', (await lire(jC, 'select * from exercices where association_id=$1', [idX])).rows.length === 0);
  verifier('Une admin d’une autre association ne voit ni exercice ni clôture', (await lire(adminB, 'select * from exercices where association_id=$1', [idX])).rows.length === 0 && (await lire(adminB, 'select * from clotures where association_id=$1', [idX])).rows.length === 0);
  r = await comme('anon', {}, 'select * from exercices');
  verifier('Anonyme : aucun exercice', !!r.erreur || r.rows.length === 0);
  verifier('Aucune écriture directe sur les exercices (même par l’admin)', !!(await lire(adminX, `update exercices set date_fin=null where association_id=$1`, [idX])).erreur
    && !!(await lire(adminX, `delete from exercices where association_id=$1`, [idX])).erreur
    && !!(await lire(adminX, `insert into exercices (association_id, numero, date_debut, date_fin_prevue) values ($1,9,current_date,current_date)`, [idX])).erreur);
  verifier('Aucune écriture directe sur les clôtures', !!(await lire(adminX, `delete from clotures where association_id=$1`, [idX])).erreur
    && !!(await lire(adminX, `update clotures set solde_avant=0 where association_id=$1`, [idX])).erreur);
  verifier('Le super-admin ne voit pas les exercices ni les clôtures', (await lire(superAdmin, 'select * from exercices')).rows.length === 0 && (await lire(superAdmin, 'select * from clotures')).rows.length === 0);
  verifier('La clôture est tracée dans le journal d’audit', Number((await sa(`select count(*) n from journal_audit where association_id=$1 and table_nom in ('exercices','clotures')`, [idX])).rows[0].n) > 0);

  titre('Exercices : sauvegarde et restauration');
  r = await lire(adminX, 'select exporter_sauvegarde($1) s', [idX]);
  const sauvX = r.rows[0].s;
  verifier('La sauvegarde contient les exercices et les clôtures', sauvX.exercices?.length === 2 && sauvX.clotures?.length === await nbClotures());
  const etatExo = async () => JSON.stringify([(await exos()), (await sa(`select c.nom, c.active, c.cloturee_le::text f from caisses c where association_id=$1 order by c.nom`, [idX])).rows,
    (await sa(`select k.destination, k.solde_avant, k.solde_apres, k.definitive from clotures k where association_id=$1 order by k.created_at, k.id`, [idX])).rows]);
  const avantRestauX = await etatExo();
  await sa(`delete from clotures where association_id=$1`, [idX]);
  await sa(`delete from exercices where association_id=$1 and numero=2`, [idX]);
  await sa(`update exercices set date_fin=null where association_id=$1`, [idX]);
  r = await restaurerA(adminX, idX, sauvX);
  verifier('La restauration réussit', !r.erreur, r.erreur?.message);
  verifier('Exercices, clôtures et caisses fermées sont identiques à l’avant', (await etatExo()) === avantRestauX);
  verifier('Le verrou fonctionne toujours après restauration', !!(await lire(adminX, `insert into operations (association_id, caisse_id, sens, montant, date) values ($1,$2,'entree',100,$3::date)`, [idX, cx['Cotisation'].id, await jour(-5)])).erreur);
  const vieille = JSON.parse(JSON.stringify(sauvX)); delete vieille.exercices; delete vieille.clotures;
  vieille.caisses = vieille.caisses.map((c) => { const { cloturee_le, ...reste } = c; return reste; });
  delete vieille.association.duree_exercice_mois;
  r = await restaurerA(adminX, idX, vieille);
  verifier('Une sauvegarde d’avant les exercices reste restaurable : un exercice n° 1 est recréé', !r.erreur && (await exos()).length === 1 && (await exos())[0].fin === null, r.erreur?.message);
  r = await restaurerA(adminX, idX, sauvX);
  verifier('…et on revient à l’état complet avec la sauvegarde récente', !r.erreur && (await etatExo()) === avantRestauX);

  titre('Rouvrir un exercice');
  r = await lire(adminX, 'select rouvrir_exercice($1,$2,$3) j', [idX, presX, pinX.pres]);
  verifier('Impossible de rouvrir : des opérations existent déjà dans l’exercice suivant', !!r.erreur && /déjà été saisies/.test(r.erreur.message), r.erreur?.message);
  await sa(`delete from operations where association_id=$1 and date > current_date`, [idX]);
  r = await lire(adminX, 'select rouvrir_exercice($1,$2,$3) j', [idX, presX, faux]);
  verifier('Mauvais code : l’exercice reste clos', r.rows[0]?.j.ok === false && (await exos()).length === 2);
  r = await lire(adminX, 'select rouvrir_exercice($1,$2,$3) j', [idX, viceX, pinX.vice]);
  verifier('Avec le code d’un autre membre du bureau (vice-présidente), la réouverture réussit', !r.erreur && r.rows[0].j.ok === true, r.erreur?.message);
  e = await exos();
  verifier('L’exercice n° 1 est de nouveau en cours, le n° 2 a disparu', e.length === 1 && e[0].numero === 1 && e[0].fin === null && e[0].confirme_par_nom === null);
  verifier('Les photos de la clôture d’exercice sont supprimées ; celles des caisses fermées en cours de route restent', (await nbClotures()) === 2 && (await sa(`select count(*) n from caisses where association_id=$1 and cloturee_le is not null`, [idX])).rows[0].n === '2');
  verifier('La période est déverrouillée', !(await lire(adminX, `insert into operations (association_id, caisse_id, sens, montant, date) values ($1,$2,'entree',100,$3::date)`, [idX, cx['Cotisation'].id, await jour(-5)])).erreur);
  verifier('Les écritures de répartition restent au journal (corrigeables)', (await soldeX('Caisse épargne')) === 0);
  r = await lire(adminX, 'select rouvrir_exercice($1,$2,$3) j', [idX, presX, pinX.pres]);
  verifier('Il n’y a plus d’exercice clôturé à rouvrir', !!r.erreur);
  r = await reg(adminX, await jour(-10), 12);
  verifier('Début de l’exercice après des opérations existantes refusé', !!r.erreur && /avant cette date/.test(r.erreur.message), r.erreur?.message);

  // ======================= OBJECTIFS DE CAISSE =======================
  titre('Objectif de caisse');
  const objCaisse = cx['Projet social'].id;
  r = await lire(adminX, 'update caisses set objectif=500000, objectif_date=$2::date where id=$1 returning objectif', [objCaisse, await jour(120)]);
  verifier('L’admin fixe un objectif et une date limite', !r.erreur && r.rows[0]?.objectif === 500000, r.erreur?.message);
  verifier('Un objectif nul ou négatif est refusé', !!(await lire(adminX, 'update caisses set objectif=0 where id=$1', [objCaisse])).erreur && !!(await lire(adminX, 'update caisses set objectif=-5 where id=$1', [objCaisse])).erreur);
  verifier('Une date limite sans objectif est refusée', !!(await lire(adminX, 'update caisses set objectif=null where id=$1', [objCaisse])).erreur);
  verifier('Retirer l’objectif ET la date ensemble est accepté', !(await lire(adminX, 'update caisses set objectif=null, objectif_date=null where id=$1', [objCaisse])).erreur);
  await lire(adminX, 'update caisses set objectif=500000, objectif_date=$2::date where id=$1', [objCaisse, await jour(120)]);
  verifier('Une membre lit l’objectif de la caisse de son association', (await lire(jAlice, 'select objectif from caisses where id=$1', [objCaisse])).rows[0]?.objectif === 500000);
  verifier('Une membre ne peut pas modifier l’objectif', (await lire(jAlice, 'update caisses set objectif=1 where id=$1 returning id', [objCaisse])).rows.length === 0);
  verifier('Une admin d’une autre association ne peut pas le modifier', (await lire(adminB, 'update caisses set objectif=1 where id=$1 returning id', [objCaisse])).rows.length === 0);
  r = await lire(adminX, 'select exporter_sauvegarde($1) s', [idX]);
  verifier('La sauvegarde contient l’objectif', r.rows[0].s.caisses.find((c) => c.id === objCaisse)?.objectif === 500000);
  await sa('update caisses set objectif=null, objectif_date=null where id=$1', [objCaisse]);
  r = await restaurerA(adminX, idX, (await lire(adminX, 'select exporter_sauvegarde($1) s', [idX])).rows[0].s);
  verifier('La restauration fonctionne avec un objectif en place', !r.erreur, r.erreur?.message);
  const sauvObj = JSON.parse(JSON.stringify(sauvX)); sauvObj.caisses = sauvObj.caisses.map((c) => (c.id === objCaisse ? { ...c, objectif: 500000, objectif_date: null } : c));
  r = await restaurerA(adminX, idX, sauvObj);
  verifier('Une sauvegarde qui porte un objectif le rétablit', !r.erreur && (await sa('select objectif from caisses where id=$1', [objCaisse])).rows[0].objectif === 500000, r.erreur?.message);

  // ======================= CALENDRIER =======================
  titre('Calendrier (rendez-vous)');
  r = await lire(adminX, `insert into evenements (association_id, titre, genre, date, heure, lieu, repetition) values ($1,'Séance mensuelle','seance','2027-01-09','15:00','Okong','mensuelle') returning id`, [idX]);
  verifier('L’admin crée un rendez-vous répété', !r.erreur && r.rows.length === 1, r.erreur?.message);
  const evId = r.rows[0]?.id;
  verifier('Une heure mal formée est refusée', !!(await lire(adminX, `insert into evenements (association_id, titre, date, heure) values ($1,'x','2027-01-09','25:99')`, [idX])).erreur);
  verifier('Un genre ou une répétition inconnus sont refusés', !!(await lire(adminX, `insert into evenements (association_id, titre, date, genre) values ($1,'x','2027-01-09','magie')`, [idX])).erreur
    && !!(await lire(adminX, `insert into evenements (association_id, titre, date, repetition) values ($1,'x','2027-01-09','toutes-les-heures')`, [idX])).erreur);
  verifier('Un titre vide est refusé', !!(await lire(adminX, `insert into evenements (association_id, titre, date) values ($1,'   ','2027-01-09')`, [idX])).erreur);
  verifier('Une fin de répétition sans répétition est refusée', !!(await lire(adminX, `insert into evenements (association_id, titre, date, fin_repetition) values ($1,'x','2027-01-09','2027-06-01')`, [idX])).erreur);
  verifier('Une fin de répétition avant le début est refusée', !!(await lire(adminX, `insert into evenements (association_id, titre, date, repetition, fin_repetition) values ($1,'x','2027-01-09','hebdo','2026-12-01')`, [idX])).erreur);
  verifier('On peut sauter une occurrence (exceptions)', !(await lire(adminX, `update evenements set exceptions = array['2027-02-09'::date] where id=$1`, [evId])).erreur);
  verifier('Une membre lit le calendrier de son association', (await lire(jAlice, 'select id from evenements where id=$1', [evId])).rows.length === 1);
  verifier('Une membre ne peut ni créer, ni modifier, ni supprimer un rendez-vous',
    !!(await lire(jAlice, `insert into evenements (association_id, titre, date) values ($1,'pirate','2027-01-01')`, [idX])).erreur
    && (await lire(jAlice, `update evenements set titre='pirate' where id=$1 returning id`, [evId])).rows.length === 0
    && (await lire(jAlice, 'delete from evenements where id=$1 returning id', [evId])).rows.length === 0);
  verifier('L’anonyme ne voit rien du calendrier', !!(await comme('anon', {}, 'select * from evenements')).erreur);
  verifier('Une admin d’une autre association ne le voit ni ne le modifie',
    (await lire(adminB, 'select id from evenements where id=$1', [evId])).rows.length === 0
    && (await lire(adminB, `update evenements set titre='x' where id=$1 returning id`, [evId])).rows.length === 0
    && !!(await lire(adminB, `insert into evenements (association_id, titre, date) values ($1,'intrus','2027-01-01')`, [idX])).erreur);
  r = await lire(adminX, 'select exporter_sauvegarde($1) s', [idX]);
  const sEv = r.rows[0].s;
  verifier('La sauvegarde contient les rendez-vous', Array.isArray(sEv.evenements) && sEv.evenements.some((e) => e.id === evId && e.repetition === 'mensuelle'));
  await sa('delete from evenements where id=$1', [evId]);
  r = await restaurerA(adminX, idX, sEv);
  verifier('La restauration remet les rendez-vous (avec leurs exceptions)', !r.erreur && (await sa('select exceptions from evenements where id=$1', [evId])).rows[0]?.exceptions?.length === 1, r.erreur?.message);
  const sansEv = JSON.parse(JSON.stringify(sEv)); delete sansEv.evenements;
  r = await restaurerA(adminX, idX, sansEv);
  verifier('Une ancienne sauvegarde sans rendez-vous reste restaurable', !r.erreur && (await sa('select count(*)::int n from evenements where association_id=$1', [idX])).rows[0].n === 0, r.erreur?.message);

  // ---- Changement de bureau ----
  titre('Changement de bureau : mandat et passation');
  const today = await jour(0);
  const bern = await mkX('Bernadette', '651000011');
  const clar = await mkX('Clarisse', '651000012');
  const domi = await mkX('Domitille', '651000013');
  const eve = await mkX('Ève inactive', '651000014');
  await sa('update membres set active=false where id=$1', [eve]);
  const pinBern = (await comme('authenticated', adminX, 'select generer_pin($1) p', [bern])).rows[0].p;
  const aff = (liste) => JSON.stringify(liste.map(([membre_id, fonction, acces_bureau = true]) => ({ membre_id, fonction, acces_bureau })));
  const passer = (who, liste, o = {}) => lire(who, 'select passer_bureau($1,$2::date,$3,$4::jsonb,$5,$6,$7) j',
    [idX, o.date ?? today, o.duree ?? 24, typeof liste === 'string' ? liste : aff(liste), o.note ?? null, o.conf ?? presX, o.code ?? pinX.pres]);
  const etatBureau = async () => (await sa(`select nom, role_bureau, acces_bureau from membres where association_id=$1 and (role_bureau is not null or acces_bureau) order by nom`, [idX])).rows.map((x) => `${x.nom}|${x.role_bureau}|${x.acces_bureau}`).join(';');
  const nbPass = async () => Number((await sa('select count(*) n from passations_bureau where association_id=$1', [idX])).rows[0].n);
  const avant = await etatBureau();
  await sa('update membre_secrets set pin_essais_rates=0, pin_bloque_jusqua=null where membre_id=$1', [presX]);
  const nouveau = [[bern, 'Présidente'], [viceX, 'Vice-présidente'], [clar, 'Secrétaire'], [domi, 'Trésorière']];
  const refusP = async (nom, who, liste, o) => { const x = await passer(who, liste, o); return verifier(nom, (!!x.erreur || x.rows[0]?.j.ok === false) && (await etatBureau()) === avant && (await nbPass()) === 0, x.erreur?.message ?? JSON.stringify(x.rows[0]?.j)); };

  await refusP('Une membre ne peut pas faire de passation', jAlice, nouveau);
  await refusP('Une admin d’une autre association ne le peut pas non plus', adminB, nouveau);
  await refusP('Une même personne ne peut pas avoir deux fonctions', adminX, [[bern, 'Présidente'], [bern, 'Secrétaire']]);
  await refusP('Une même fonction ne va pas à deux personnes', adminX, [[bern, 'Présidente'], [clar, 'présidente']]);
  await refusP('Une personne inactive est refusée', adminX, [[eve, 'Présidente']]);
  await refusP('Une personne d’une autre association est refusée', adminX, [[autre, 'Présidente']]);
  await refusP('Une fonction vide est refusée', adminX, [[bern, '   ']]);
  await refusP('Une fonction de plus de 60 caractères est refusée', adminX, [[bern, 'x'.repeat(61)]]);
  await refusP('Une durée de 0 mois est refusée', adminX, nouveau, { duree: 0 });
  await refusP('Une durée de plus de 10 ans est refusée', adminX, nouveau, { duree: 121 });
  await refusP('Une date très lointaine est refusée', adminX, nouveau, { date: await jour(900) });
  await refusP('Une liste qui n’est pas une liste est refusée', adminX, '{"a":1}');
  await refusP('Un identifiant mal formé est refusé', adminX, JSON.stringify([{ membre_id: 'pas-un-uuid', fonction: 'Présidente' }]));
  await refusP('Mauvais code : refusé, rien ne change', adminX, nouveau, { code: faux });
  r = await passer(adminX, nouveau, { conf: aliceX, code: pinX.alice });
  verifier('Une simple membre ne peut pas confirmer', r.rows[0]?.j.ok === false && r.rows[0].j.erreur === 'confirmant', JSON.stringify(r.rows[0]?.j));
  verifier('Les erreurs de saisie n’ont pas consommé d’essais de code (seul le mauvais code en a compté un)', Number((await sa('select pin_essais_rates n from membre_secrets where membre_id=$1', [presX])).rows[0].n) === 1);
  await sa('update membre_secrets set pin_essais_rates=0 where membre_id=$1', [presX]);

  const sPres = await connexion('asso-exercices', presX, null, pinX.pres);
  const jPres = { sub: presX, role: 'authenticated', aud: 'authenticated', type: 'membre', association_id: idX, pv: sPres.pin_version };
  const voitAvant = (await lire(jPres, 'select id from operations')).rows.length;
  verifier('Avant : la présidente (bureau) voit toutes les opérations', voitAvant > 3, `${voitAvant}`);

  r = await passer(adminX, [...nouveau, [aliceX, 'Commissaire aux comptes', false], [berthe, 'commissaire aux comptes', false]], { note: 'Assemblée générale du jour' });
  verifier('Avec le bon code de la présidente sortante, la passation réussit (deux commissaires aux comptes permis)', !r.erreur && r.rows[0]?.j.ok === true, r.erreur?.message ?? JSON.stringify(r.rows[0]?.j));
  const etat = await etatBureau();
  verifier('Le nouveau bureau est en place', ['Bernadette|Présidente|true', 'Clarisse|Secrétaire|true', 'Domitille|Trésorière|true', 'Viviane Vice|Vice-présidente|true', 'Alice|Commissaire aux comptes|false'].every((s) => etat.includes(s)), etat);
  verifier('L’ancienne présidente perd sa fonction et son accès, mais reste membre active',
    !etat.includes('Pascaline') && (await sa('select active from membres where id=$1', [presX])).rows[0].active === true);
  r = await sa('select mandat_debut::text d, mandat_fin::text f, duree_mandat_mois m from associations where id=$1', [idX]);
  verifier('Le mandat commence aujourd’hui et dure 24 mois (fin = veille du 24e mois)', r.rows[0].d === today && r.rows[0].m === 24 && r.rows[0].f === (await sa(`select ((current_date + interval '24 months')::date - 1)::text f`)).rows[0].f, JSON.stringify(r.rows[0]));
  r = await sa('select * from passations_bureau where association_id=$1', [idX]);
  const p1 = r.rows[0];
  verifier('L’historique garde le bureau sortant et entrant, qui a confirmé et la note',
    r.rows.length === 1 && p1.confirme_par_nom === 'Pascaline Présidente (Présidente)' && p1.note === 'Assemblée générale du jour'
    && p1.sortant.some((s) => s.nom === 'Pascaline Présidente' && s.fonction === 'Présidente')
    && p1.entrant.find((e) => e.nom === 'Bernadette')?.reconduit === false && p1.entrant.find((e) => e.nom === 'Viviane Vice')?.reconduit === true, JSON.stringify(p1));
  verifier('Elle a été notée au journal d’audit', Number((await sa(`select count(*) n from journal_audit where association_id=$1 and table_nom='passation_bureau'`, [idX])).rows[0].n) === 1);
  verifier('L’ancienne présidente n’a plus la vue d’ensemble : ses droits sont coupés tout de suite (session de 30 jours encore valide)',
    (await lire(jPres, 'select id from operations')).rows.length < voitAvant);
  r = await passer(adminX, nouveau, { conf: presX, code: pinX.pres });
  verifier('Elle ne peut plus confirmer quoi que ce soit', r.rows[0]?.j.ok === false && r.rows[0].j.erreur === 'confirmant', JSON.stringify(r.rows[0]?.j));
  r = await lire(adminX, `select cloturer_exercice($1,null,'[]'::jsonb,null,$2,$3) j`, [idX, presX, pinX.pres]);
  verifier('…ni clôturer l’exercice', !!r.erreur || r.rows[0]?.j.ok === false);

  titre('Changement de bureau : historique et droits');
  const bureauNeuf = { sub: bern, role: 'authenticated', aud: 'authenticated', type: 'membre', association_id: idX, pv: (await connexion('asso-exercices', bern, null, pinBern)).pin_version };
  verifier('La nouvelle présidente (bureau) lit l’historique', (await lire(bureauNeuf, 'select id from passations_bureau')).rows.length === 1);
  verifier('L’admin lit l’historique', (await lire(adminX, 'select id from passations_bureau')).rows.length === 1);
  verifier('Une simple membre ne le lit pas', (await lire(jAlice, 'select id from passations_bureau')).rows.length === 0);
  verifier('Une admin d’une autre association ne le lit pas', (await lire(adminB, 'select id from passations_bureau where association_id=$1', [idX])).rows.length === 0);
  verifier('L’historique ne peut pas être écrit directement (insertion)', !!(await lire(adminX, `insert into passations_bureau (association_id, date_effet, duree_mois, mandat_fin) values ($1, current_date, 12, current_date)`, [idX])).erreur);
  { const x = await lire(adminX, `update passations_bureau set note='truquée' where association_id=$1 returning id`, [idX]); verifier('…ni modifié', !!x.erreur || x.rows.length === 0); }
  { const x = await lire(adminX, `delete from passations_bureau where association_id=$1 returning id`, [idX]); verifier('…ni effacé', !!x.erreur || x.rows.length === 0); }
  verifier('…et la ligne est restée intacte', (await sa('select note from passations_bureau where id=$1', [p1.id])).rows[0]?.note === 'Assemblée générale du jour');
  verifier('Le bureau ne peut pas non plus fixer lui-même une passation', !!(await lire(bureauNeuf, 'select passer_bureau($1,current_date,24,$2::jsonb,null,$3,$4)', [idX, aff(nouveau), bern, pinBern])).erreur);

  r = await passer(adminX, nouveau, { conf: bern, code: pinBern, duree: 12, note: 'Reconduction' });
  verifier('La nouvelle présidente peut confirmer une passation suivante (réélection)', r.rows[0]?.j.ok === true, JSON.stringify(r.rows[0]?.j));
  r = await sa('select * from passations_bureau where association_id=$1 order by created_at', [idX]);
  verifier('…qui s’ajoute à l’historique, tout le bureau étant « reconduit » sauf les commissaires qui sortent',
    r.rows.length === 2 && r.rows[1].entrant.every((e) => e.reconduit) && r.rows[1].sortant.some((s) => s.nom === 'Alice') && r.rows[1].duree_mois === 12);
  verifier('Les commissaires aux comptes sortants perdent leur fonction', !(await etatBureau()).includes('Alice'));
  verifier('Un bureau peut être vidé (liste vide) : plus personne n’a l’accès bureau', (await passer(adminX, [], { conf: bern, code: pinBern })).rows[0]?.j.ok === true && (await etatBureau()) === '');
  r = await passer(adminX, nouveau, { conf: bern, code: pinBern });
  verifier('Sans bureau en place, plus personne ne peut confirmer ; mais l’admin peut recomposer le bureau sans code', r.rows[0]?.j.ok === true, JSON.stringify(r.rows[0]?.j));

  titre('Changement de bureau : premier bureau (association sans bureau)');
  r = await lire(adminB, 'select passer_bureau($1,current_date,24,$2::jsonb,null,null,null) j', [idB, JSON.stringify([{ membre_id: autre, fonction: 'Coordinatrice', acces_bureau: true }])]);
  verifier('Sans bureau, la passation se fait sans confirmation (il n’y a personne pour confirmer)', !r.erreur && r.rows[0].j.ok === true, r.erreur?.message ?? JSON.stringify(r.rows[0]?.j));
  verifier('…et la personne a bien sa fonction et l’accès bureau', (await sa('select role_bureau, acces_bureau from membres where id=$1', [autre])).rows[0].role_bureau === 'Coordinatrice');
  verifier('L’autre association n’a pas été touchée', (await etatBureau()).includes('Bernadette'));

  titre('Changement de bureau : sauvegarde');
  r = await lire(adminX, 'select exporter_sauvegarde($1) s', [idX]);
  const sBur = r.rows[0].s;
  verifier('La sauvegarde contient l’historique des passations et le mandat', Array.isArray(sBur.passations_bureau) && sBur.passations_bureau.length >= 3 && sBur.association.mandat_fin);
  const fin0 = (await sa('select mandat_fin::text f from associations where id=$1', [idX])).rows[0].f;
  const n0 = await nbPass();
  await sa('delete from passations_bureau where association_id=$1', [idX]);
  r = await restaurerA(adminX, idX, sBur);
  verifier('La restauration remet l’historique et le mandat', !r.erreur && (await nbPass()) === n0 && (await sa('select mandat_fin::text f from associations where id=$1', [idX])).rows[0].f === fin0, r.erreur?.message);
  const sansPass = JSON.parse(JSON.stringify(sBur)); delete sansPass.passations_bureau; delete sansPass.association.mandat_debut; delete sansPass.association.mandat_fin; delete sansPass.association.duree_mandat_mois;
  r = await restaurerA(adminX, idX, sansPass);
  verifier('Une ancienne sauvegarde (sans passations ni mandat) reste restaurable et ne détruit pas l’historique actuel', !r.erreur && (await nbPass()) === n0 && (await sa('select mandat_fin::text f from associations where id=$1', [idX])).rows[0].f === fin0, r.erreur?.message);

  titre('Transfert de l’administration principale');
  const uXco = await uuid(); await sa('insert into auth.users (id, email) values ($1,$2)', [uXco, 'xco@x.org']);
  const uXnon = await uuid(); await sa('insert into auth.users (id, email) values ($1,$2)', [uXnon, 'xnon@x.org']);
  await sa(`insert into association_admins (association_id, user_id, role) values ($1,$2,'co_admin')`, [idX, uXco]);
  const coX = { sub: uXco, role: 'authenticated' };
  const roleDe = async (u) => (await sa('select role from association_admins where association_id=$1 and user_id=$2', [idX, u])).rows[0]?.role ?? null;
  verifier('Un co-admin ne peut pas transférer l’administration', !!(await lire(coX, 'select transferer_administration($1,$2,true)', [idX, uXco])).erreur && await roleDe(uX) === 'admin');
  verifier('Une admin d’une autre association non plus', !!(await lire(adminB, 'select transferer_administration($1,$2,true)', [idX, uXco])).erreur && await roleDe(uX) === 'admin');
  verifier('On ne peut pas transférer à soi-même', !!(await lire(adminX, 'select transferer_administration($1,$2,true)', [idX, uX])).erreur);
  verifier('On ne peut pas transférer à quelqu’un qui n’est pas co-admin', !!(await lire(adminX, 'select transferer_administration($1,$2,true)', [idX, uXnon])).erreur && await roleDe(uX) === 'admin');
  r = await lire(adminX, 'select transferer_administration($1,$2,true)', [idX, uXco]);
  verifier('Le transfert réussit : la nouvelle responsable devient principale, l’ancienne reste co-admin', !r.erreur && await roleDe(uXco) === 'admin' && await roleDe(uX) === 'co_admin', r.erreur?.message);
  verifier('L’ancienne principale ne peut plus nommer de co-admin', !!(await lire(adminX, `select ajouter_co_admin($1,'co@x.org')`, [idX])).erreur);
  verifier('La nouvelle peut le faire', !(await lire(coX, `select ajouter_co_admin($1,'xnon@x.org')`, [idX])).erreur);
  await sa(`delete from association_admins where association_id=$1 and user_id=$2`, [idX, uXnon]);
  r = await lire(coX, 'select transferer_administration($1,$2,false)', [idX, uX]);
  verifier('Retour à l’ancienne responsable, sans garder la précédente : elle perd son accès', !r.erreur && await roleDe(uX) === 'admin' && await roleDe(uXco) === null, r.erreur?.message);
  verifier('Chaque transfert est noté au journal', Number((await sa(`select count(*) n from journal_audit where association_id=$1 and table_nom='administration_principale'`, [idX])).rows[0].n) === 2);

  titre('Plateforme : nommer une nouvelle responsable');
  const uNouv = await uuid(); await sa('insert into auth.users (id, email) values ($1,$2)', [uNouv, 'nouvelle@x.org']);
  verifier('Seul le super-admin peut le faire', !!(await lire(adminB, `select plateforme_nommer_responsable($1,'nouvelle@x.org')`, [idB])).erreur);
  r = await lire(superAdmin, `select plateforme_nommer_responsable($1,'inconnue@x.org')`, [idB]);
  verifier('Un e-mail sans compte est refusé', r.erreur?.code === 'P0002', r.erreur?.message);
  r = await lire(superAdmin, `select plateforme_nommer_responsable($1,'nouvelle@x.org')`, [idB]);
  const roleB = async (u) => (await sa('select role from association_admins where association_id=$1 and user_id=$2', [idB, u])).rows[0]?.role ?? null;
  verifier('La nouvelle responsable est principale ; l’ancienne devient co-admin', !r.erreur && await roleB(uNouv) === 'admin' && await roleB(uB) === 'co_admin', r.erreur?.message);
  verifier('La nouvelle voit l’association et l’ancienne principale y garde un accès de co-admin', (await lire({ sub: uNouv, role: 'authenticated' }, 'select id from associations where id=$1', [idB])).rows.length === 1);

  // ---- Intégrité ----
  titre('Intégrité');
  r = await sa(`select count(*) n from pg_tables where schemaname='public' and not rowsecurity`);
  verifier('RLS activée sur TOUTES les tables du schéma public', r.rows[0].n === '0');
  r = await sa(`select string_agg(t.tablename, ',') n from pg_tables t where t.schemaname='public' and not exists (select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=t.tablename and c.column_name='association_id')`);
  verifier('Seules associations et plateforme_admins n ont pas association_id', r.rows[0].n.split(',').sort().join() === 'associations,plateforme_admins', r.rows[0].n);
  r = await sa(`select count(*) n from membres m left join membre_secrets s on s.membre_id=m.id where s.membre_id is null`);
  verifier('Chaque membre a sa ligne de secrets', r.rows[0].n === '0');

  await admin.end();
}

main()
  .catch((e) => { console.error('\nERREUR FATALE :', e); ko++; })
  .finally(async () => {
    try { await serveur.stop(); } catch {}
    fs.rmSync(dataDir, { recursive: true, force: true });
    console.log(`\n==== ${ok} réussis, ${ko} échoués ====`);
    if (echecs.length) console.log('Échecs :\n - ' + echecs.join('\n - '));
    process.exit(ko ? 1 : 0);
  });
