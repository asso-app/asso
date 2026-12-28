-- ============================================================
-- 0019 — Changement de bureau : mandat, passation, historique, transfert de l'administration principale
--
--  • associations : durée du mandat (24 mois par défaut), début et fin prévue du mandat en cours.
--  • passations_bureau : historique NON modifiable des changements de bureau (qui sort, qui entre, avec quelle fonction,
--    qui a confirmé). On ne l'écrit que par passer_bureau() ; aucun client ne peut modifier ni effacer une ligne.
--  • passer_bureau() : change d'un coup les fonctions et les accès « bureau » (membres.role_bureau / acces_bureau),
--    avec la confirmation d'un membre du bureau SORTANT (son code personnel) dès qu'il existe un bureau.
--  • transferer_administration() : l'administratrice principale passe la main à un co-admin.
--  • plateforme_nommer_responsable() : le super-admin désigne une nouvelle responsable si l'ancienne est injoignable.
-- ============================================================
alter table public.associations
  add column duree_mandat_mois integer not null default 24 check (duree_mandat_mois between 1 and 120),
  add column mandat_debut date,
  add column mandat_fin date,
  add constraint associations_mandat_coherent check (mandat_debut is null or mandat_fin is null or mandat_fin >= mandat_debut);

create table public.passations_bureau (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  date_effet date not null,
  duree_mois integer not null check (duree_mois between 1 and 120),
  mandat_fin date not null,
  confirme_par uuid,
  confirme_par_nom text,
  note text check (note is null or length(note) <= 500),
  sortant jsonb not null default '[]'::jsonb,
  entrant jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (id, association_id)
);
create index on public.passations_bureau (association_id, date_effet desc, created_at desc);

alter table public.passations_bureau enable row level security;
-- Lecture : la responsable et le bureau. Aucune politique d'écriture : seule passer_bureau() (définie ci-dessous) écrit ici.
create policy passations_select on public.passations_bureau for select to authenticated using (public.peut_tout_lire(association_id));
revoke all on public.passations_bureau from anon;
revoke insert, update, delete, truncate on public.passations_bureau from authenticated;

-- ============================================================
-- Passation de bureau
-- p_affectations : [{ "membre_id": "…", "fonction": "Présidente", "acces_bureau": true }, …]
-- Toute membre qui avait une fonction ou l'accès bureau et n'est PAS dans la liste perd les deux (elle reste membre).
-- Retourne { ok: true, id } ; ou { ok: false, erreur, … } si la confirmation est refusée (comme les clôtures).
-- ============================================================
create or replace function public.passer_bureau(
  p_assoc uuid, p_date date, p_duree integer, p_affectations jsonb, p_note text, p_confirmant uuid, p_code text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  conf jsonb; x jsonb; m public.membres; e jsonb;
  v_membre uuid; v_fonction text; v_acces boolean; v_fin date; v_id uuid;
  v_sortant jsonb; v_entrant jsonb := '[]'::jsonb;
  vus uuid[] := '{}'; fonctions text[] := '{}';
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  if p_date is null or p_date < date '2000-01-01' or p_date > current_date + 366 then
    raise exception 'La date de la passation est invalide.' using errcode = '22023';
  end if;
  if p_duree is null or p_duree not between 1 and 120 then
    raise exception 'La durée du mandat doit être de 1 à 120 mois.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_affectations) is distinct from 'array' or jsonb_array_length(p_affectations) > 30 then
    raise exception 'La liste du bureau est invalide (30 personnes au plus).' using errcode = '22023';
  end if;
  if p_note is not null and length(p_note) > 500 then raise exception 'La note est trop longue (500 caractères).' using errcode = '22023'; end if;

  -- 1. Validation (avant toute confirmation : une erreur de saisie ne doit pas consommer d'essais de code)
  for x in select jsonb_array_elements(p_affectations) loop
    if coalesce(x ->> 'membre_id', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Une personne du bureau est mal indiquée.' using errcode = '22023';
    end if;
    v_membre := (x ->> 'membre_id')::uuid;
    v_fonction := trim(coalesce(x ->> 'fonction', ''));
    v_acces := coalesce(x ->> 'acces_bureau', 'true') = 'true';
    if v_fonction = '' or length(v_fonction) > 60 then
      raise exception 'Chaque personne du bureau a besoin d''une fonction (60 caractères au plus).' using errcode = '22023';
    end if;
    select * into m from public.membres where id = v_membre and association_id = p_assoc and active;
    if not found then raise exception 'Une des personnes choisies n''est pas une membre active de l''association.' using errcode = '22023'; end if;
    if v_membre = any(vus) then raise exception '% apparaît deux fois : une personne n''a qu''une fonction.', m.nom using errcode = '22023'; end if;
    -- Une même fonction ne va qu'à une personne, sauf les fonctions qui se partagent (commissaires aux comptes, conseillères, membres du bureau…)
    if lower(v_fonction) = any(fonctions) and lower(v_fonction) !~ '^(commissaire|conseill|membre|assesseur|charg)' then
      raise exception 'La fonction « % » est donnée à deux personnes.', v_fonction using errcode = '22023';
    end if;
    vus := vus || v_membre; fonctions := fonctions || lower(v_fonction);
    v_entrant := v_entrant || jsonb_build_object('membre_id', m.id, 'nom', m.nom, 'fonction', v_fonction, 'acces_bureau', v_acces);
  end loop;

  -- 2. Confirmation par un membre du bureau sortant (s'il n'y a encore aucun bureau, il n'y a personne pour confirmer)
  if exists (select 1 from public.membres where association_id = p_assoc and active and acces_bureau) then
    conf := public._confirmation(p_assoc, p_confirmant, p_code);
    if not (conf ->> 'ok')::boolean then return conf; end if;
  else
    conf := jsonb_build_object('ok', true, 'membre_id', null, 'nom', null);
  end if;

  -- 3. Photo du bureau sortant, puis changement
  select coalesce(jsonb_agg(jsonb_build_object('membre_id', id, 'nom', nom, 'fonction', role_bureau, 'acces_bureau', acces_bureau) order by nom), '[]'::jsonb)
    into v_sortant from public.membres where association_id = p_assoc and (role_bureau is not null or acces_bureau);
  select coalesce(jsonb_agg(en || jsonb_build_object('reconduit', exists (
           select 1 from jsonb_array_elements(v_sortant) s
            where s ->> 'membre_id' = en ->> 'membre_id' and lower(coalesce(s ->> 'fonction', '')) = lower(en ->> 'fonction'))) order by en ->> 'nom'), '[]'::jsonb)
    into v_entrant from jsonb_array_elements(v_entrant) en;

  update public.membres set role_bureau = null, acces_bureau = false
   where association_id = p_assoc and (role_bureau is not null or acces_bureau) and not (id = any(vus));
  for e in select jsonb_array_elements(v_entrant) loop
    update public.membres set role_bureau = e ->> 'fonction', acces_bureau = (e ->> 'acces_bureau')::boolean
     where id = (e ->> 'membre_id')::uuid and association_id = p_assoc;
  end loop;

  v_fin := (p_date + make_interval(months => p_duree))::date - 1;
  update public.associations set mandat_debut = p_date, mandat_fin = v_fin, duree_mandat_mois = p_duree where id = p_assoc;
  insert into public.passations_bureau (association_id, date_effet, duree_mois, mandat_fin, confirme_par, confirme_par_nom, note, sortant, entrant)
  values (p_assoc, p_date, p_duree, v_fin, nullif(conf ->> 'membre_id', '')::uuid, conf ->> 'nom', nullif(trim(p_note), ''), v_sortant, v_entrant)
  returning id into v_id;
  insert into public.journal_audit (association_id, table_nom, ligne_id, action, acteur_user_id, apres)
  values (p_assoc, 'passation_bureau', v_id, 'insert', auth.uid(), jsonb_build_object('date', p_date, 'entrant', v_entrant, 'sortant', v_sortant, 'confirme_par', conf ->> 'nom'));
  return jsonb_build_object('ok', true, 'id', v_id, 'mandat_fin', v_fin);
end $$;

-- ============================================================
-- Transfert de l'administration principale (au profit d'un co-admin de la même association)
-- p_garder = true : l'ancienne responsable reste co-admin ; false : elle perd son accès (son compte n'est pas supprimé).
-- ============================================================
create or replace function public.transferer_administration(p_assoc uuid, p_user uuid, p_garder boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.est_admin_principal_de(p_assoc), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'Choisissez un autre co-admin.' using errcode = '22023'; end if;
  if not exists (select 1 from public.association_admins where association_id = p_assoc and user_id = p_user and role = 'co_admin') then
    raise exception 'Cette personne doit d''abord être nommée co-admin.' using errcode = '22023';
  end if;
  update public.association_admins set role = 'admin' where association_id = p_assoc and user_id = p_user;
  if coalesce(p_garder, true) then
    update public.association_admins set role = 'co_admin' where association_id = p_assoc and user_id = auth.uid();
  else
    delete from public.association_admins where association_id = p_assoc and user_id = auth.uid();
  end if;
  insert into public.journal_audit (association_id, table_nom, ligne_id, action, acteur_user_id, apres)
  values (p_assoc, 'administration_principale', null, 'update', auth.uid(), jsonb_build_object('nouvelle_responsable', p_user, 'ancienne_gardee', coalesce(p_garder, true)));
end $$;

-- ============================================================
-- Super-admin de la plateforme : désigne la responsable principale quand l'ancienne n'est plus joignable.
-- La personne doit déjà avoir un compte. L'ancienne responsable devient co-admin s'il reste de la place (2 au plus), sinon elle est retirée.
-- ============================================================
create or replace function public.plateforme_nommer_responsable(p_assoc uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_ancien uuid;
begin
  if not coalesce(public.est_super_admin(), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  if not exists (select 1 from public.associations where id = p_assoc) then raise exception 'Association introuvable' using errcode = '22023'; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(trim(p_email));
  if v_user is null then raise exception 'Aucun compte avec cet e-mail' using errcode = 'P0002'; end if;
  select user_id into v_ancien from public.association_admins where association_id = p_assoc and role = 'admin' limit 1;
  if v_ancien = v_user then return; end if;
  if v_ancien is not null then
    if (select count(*) from public.association_admins where association_id = p_assoc and role = 'co_admin' and user_id <> v_user) < 2 then
      update public.association_admins set role = 'co_admin' where association_id = p_assoc and user_id = v_ancien;
    else
      delete from public.association_admins where association_id = p_assoc and user_id = v_ancien;
    end if;
  end if;
  if exists (select 1 from public.association_admins where association_id = p_assoc and user_id = v_user) then
    update public.association_admins set role = 'admin' where association_id = p_assoc and user_id = v_user;
  else
    insert into public.association_admins (association_id, user_id, role) values (p_assoc, v_user, 'admin');
  end if;
  insert into public.journal_audit (association_id, table_nom, ligne_id, action, acteur_user_id, apres)
  values (p_assoc, 'administration_principale', null, 'update', auth.uid(), jsonb_build_object('par_la_plateforme', true, 'nouvelle_responsable', v_user));
end $$;

-- ============================================================
-- Sauvegarde / restauration : on y ajoute l'historique des passations (une ancienne sauvegarde reste restaurable)
-- ============================================================
create or replace function public.exporter_sauvegarde(p_assoc uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; lignes jsonb; t text;
begin
  if not public.est_admin_de(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  v := jsonb_build_object(
    'format', 'graines-davenir-sauvegarde', 'version', 1, 'date', now(), 'association_id', p_assoc,
    'association', (select to_jsonb(a) from public.associations a where a.id = p_assoc)
  );
  foreach t in array array['caisses','membres','inscriptions','seances','emprunts','types_amende','amendes','operations','tours','presences','activites','evenements','projets','demarches','exercices','clotures','passations_bureau'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), ''[]''::jsonb) from public.%I x where x.association_id = $1', t)
      into lignes using p_assoc;
    v := v || jsonb_build_object(t, lignes);
  end loop;
  return v;
end $$;

create or replace function public.restaurer_sauvegarde(p_assoc uuid, p_sauvegarde jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text; n jsonb := '{}'::jsonb; c integer; a public.associations;
  tables_pilotees text[] := array['associations','caisses','membres','inscriptions','seances','emprunts','types_amende','amendes','operations','tours','presences','activites','evenements','projets','demarches','exercices','clotures','passations_bureau','membre_secrets'];
begin
  if not public.est_admin_de(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  if jsonb_typeof(p_sauvegarde) is distinct from 'object' or p_sauvegarde ->> 'format' is distinct from 'graines-davenir-sauvegarde' then
    raise exception 'Ce fichier n''est pas une sauvegarde de cette application.' using errcode = '22023';
  end if;
  if (p_sauvegarde ->> 'version') is distinct from '1' then
    raise exception 'Version de sauvegarde non prise en charge.' using errcode = '22023';
  end if;
  if (p_sauvegarde ->> 'association_id') is distinct from p_assoc::text then
    raise exception 'Cette sauvegarde appartient à une autre association : elle ne peut pas être restaurée ici.' using errcode = '22023';
  end if;
  foreach t in array array['caisses','membres','inscriptions','seances','emprunts','operations','tours','presences','activites','projets','demarches'] loop
    if jsonb_typeof(p_sauvegarde -> t) is distinct from 'array' then
      raise exception 'Sauvegarde incomplète : la liste « % » est absente.', t using errcode = '22023';
    end if;
  end loop;
  foreach t in array array['types_amende','amendes','exercices','clotures','evenements','passations_bureau'] loop
    if p_sauvegarde ? t and jsonb_typeof(p_sauvegarde -> t) is distinct from 'array' then
      raise exception 'Sauvegarde invalide : la liste « % » est mal formée.', t using errcode = '22023';
    end if;
  end loop;

  foreach t in array tables_pilotees loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;

  create temporary table _secrets_gardes on commit drop as select * from public.membre_secrets where association_id = p_assoc;

  delete from public.presences where association_id = p_assoc;
  delete from public.tours where association_id = p_assoc;
  delete from public.clotures where association_id = p_assoc;
  delete from public.exercices where association_id = p_assoc;
  delete from public.operations where association_id = p_assoc;
  delete from public.emprunts where association_id = p_assoc;
  delete from public.amendes where association_id = p_assoc;
  delete from public.types_amende where association_id = p_assoc;
  delete from public.inscriptions where association_id = p_assoc;
  delete from public.seances where association_id = p_assoc;
  if p_sauvegarde ? 'passations_bureau' then delete from public.passations_bureau where association_id = p_assoc; end if;
  delete from public.membres where association_id = p_assoc;
  delete from public.caisses where association_id = p_assoc;
  delete from public.activites where association_id = p_assoc;
  delete from public.evenements where association_id = p_assoc;
  delete from public.projets where association_id = p_assoc;
  delete from public.demarches where association_id = p_assoc;

  select * into a from jsonb_populate_record(null::public.associations, p_sauvegarde -> 'association');
  if a.nom is null or length(trim(a.nom)) = 0 then raise exception 'Sauvegarde invalide : nom de l''association absent.' using errcode = '22023'; end if;
  update public.associations set
    nom = a.nom, sous_titre = a.sous_titre, ville = a.ville, pays = a.pays, devise = coalesce(a.devise, devise), logo_url = a.logo_url,
    couleur_principale = coalesce(a.couleur_principale, couleur_principale), couleur_secondaire = coalesce(a.couleur_secondaire, couleur_secondaire),
    couleur_accent = coalesce(a.couleur_accent, couleur_accent), frais_inscription = coalesce(a.frais_inscription, frais_inscription),
    inscription_payante = coalesce(a.inscription_payante, inscription_payante), taux_epargne = a.taux_epargne, taux_emprunt = a.taux_emprunt,
    unite_taux_emprunt = coalesce(a.unite_taux_emprunt, unite_taux_emprunt), duree_emprunt_mois = coalesce(a.duree_emprunt_mois, duree_emprunt_mois),
    duree_exercice_mois = coalesce(a.duree_exercice_mois, duree_exercice_mois), frequence_seances = coalesce(a.frequence_seances, frequence_seances), lieu_habituel = a.lieu_habituel,
    qualites = coalesce(a.qualites, qualites), roles_bureau = coalesce(a.roles_bureau, roles_bureau), options = coalesce(a.options, options),
    duree_mandat_mois = coalesce(a.duree_mandat_mois, duree_mandat_mois),
    mandat_debut = case when p_sauvegarde -> 'association' ? 'mandat_debut' then a.mandat_debut else mandat_debut end,
    mandat_fin = case when p_sauvegarde -> 'association' ? 'mandat_fin' then a.mandat_fin else mandat_fin end
  where id = p_assoc;

  c := public._copier_table('caisses', p_assoc, p_sauvegarde -> 'caisses');       n := n || jsonb_build_object('caisses', c);
  c := public._copier_table('membres', p_assoc, p_sauvegarde -> 'membres');       n := n || jsonb_build_object('membres', c);
  c := public._copier_table('exercices', p_assoc, p_sauvegarde -> 'exercices');   n := n || jsonb_build_object('exercices', c);
  c := public._copier_table('inscriptions', p_assoc, p_sauvegarde -> 'inscriptions', 'operation_id'); n := n || jsonb_build_object('inscriptions', c);
  c := public._copier_table('seances', p_assoc, p_sauvegarde -> 'seances');       n := n || jsonb_build_object('seances', c);
  c := public._copier_table('emprunts', p_assoc, p_sauvegarde -> 'emprunts');     n := n || jsonb_build_object('emprunts', c);
  c := public._copier_table('types_amende', p_assoc, p_sauvegarde -> 'types_amende'); n := n || jsonb_build_object('types_amende', c);
  c := public._copier_table('amendes', p_assoc, p_sauvegarde -> 'amendes');       n := n || jsonb_build_object('amendes', c);
  c := public._copier_table('operations', p_assoc, p_sauvegarde -> 'operations'); n := n || jsonb_build_object('operations', c);
  c := public._copier_table('clotures', p_assoc, p_sauvegarde -> 'clotures');     n := n || jsonb_build_object('clotures', c);
  c := public._copier_table('tours', p_assoc, p_sauvegarde -> 'tours');           n := n || jsonb_build_object('tours', c);
  c := public._copier_table('presences', p_assoc, p_sauvegarde -> 'presences');   n := n || jsonb_build_object('presences', c);
  c := public._copier_table('activites', p_assoc, p_sauvegarde -> 'activites');   n := n || jsonb_build_object('activites', c);
  c := public._copier_table('evenements', p_assoc, p_sauvegarde -> 'evenements'); n := n || jsonb_build_object('evenements', c);
  c := public._copier_table('projets', p_assoc, p_sauvegarde -> 'projets');       n := n || jsonb_build_object('projets', c);
  c := public._copier_table('demarches', p_assoc, p_sauvegarde -> 'demarches');   n := n || jsonb_build_object('demarches', c);
  if p_sauvegarde ? 'passations_bureau' then
    c := public._copier_table('passations_bureau', p_assoc, p_sauvegarde -> 'passations_bureau'); n := n || jsonb_build_object('passations_bureau', c);
  end if;

  -- Sauvegarde d'avant les exercices : on recrée l'exercice n° 1
  if not exists (select 1 from public.exercices where association_id = p_assoc) then
    insert into public.exercices (association_id, numero, date_debut, date_fin_prevue)
    select p_assoc, 1, d.debut, (d.debut + make_interval(months => aa.duree_exercice_mois))::date - 1
    from public.associations aa cross join lateral (select least(aa.created_at::date, coalesce((select min(o.date) from public.operations o where o.association_id = p_assoc), aa.created_at::date)) as debut) d
    where aa.id = p_assoc;
  end if;

  update public.inscriptions i set operation_id = (x ->> 'operation_id')::uuid
  from jsonb_array_elements(p_sauvegarde -> 'inscriptions') x
  where i.association_id = p_assoc and i.id = (x ->> 'id')::uuid and nullif(x ->> 'operation_id', '') is not null;

  insert into public.membre_secrets
  select s.* from _secrets_gardes s join public.membres m on m.id = s.membre_id and m.association_id = p_assoc;
  insert into public.membre_secrets (membre_id, association_id)
  select m.id, m.association_id from public.membres m where m.association_id = p_assoc
  on conflict (membre_id) do nothing;

  insert into public.journal_audit (association_id, table_nom, ligne_id, action, acteur_user_id, apres)
  values (p_assoc, 'restauration', null, 'update', auth.uid(), jsonb_build_object('lignes', n, 'sauvegarde_du', p_sauvegarde ->> 'date'));

  set constraints all immediate;
  foreach t in array tables_pilotees loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
  return n;
end $$;



revoke execute on function public.passer_bureau(uuid, date, integer, jsonb, text, uuid, text),
  public.transferer_administration(uuid, uuid, boolean), public.plateforme_nommer_responsable(uuid, text) from public, anon;
grant execute on function public.passer_bureau(uuid, date, integer, jsonb, text, uuid, text),
  public.transferer_administration(uuid, uuid, boolean), public.plateforme_nommer_responsable(uuid, text) to authenticated;
revoke execute on function public.exporter_sauvegarde(uuid), public.restaurer_sauvegarde(uuid, jsonb) from public, anon;
grant execute on function public.exporter_sauvegarde(uuid), public.restaurer_sauvegarde(uuid, jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
