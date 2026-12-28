-- ============================================================
-- 0017 — Calendrier : rendez-vous de l'association (séances, réunions, sorties…)
-- Un rendez-vous a une date, une heure et un lieu facultatifs, et peut se répéter (chaque semaine, tous les 15 jours, chaque mois).
-- « exceptions » = dates d'une série qui n'ont pas lieu (on supprime UNE occurrence sans toucher aux autres).
-- Lecture : toute l'association (membres comprises) ; écriture : l'admin / co-admin. Le reste du calendrier (tours de tontine,
-- échéances d'emprunt, projets, exercice, objectifs) est calculé par l'application à partir des tables existantes.
-- ============================================================
create table public.evenements (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  titre text not null check (length(trim(titre)) between 1 and 120),
  genre text not null default 'seance' check (genre in ('seance','reunion','activite','autre')),
  date date not null,
  heure text check (heure is null or heure ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  lieu text check (lieu is null or length(lieu) <= 120),
  note text check (note is null or length(note) <= 500),
  repetition text not null default 'aucune' check (repetition in ('aucune','hebdo','quinzaine','mensuelle')),
  fin_repetition date,
  exceptions date[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id),
  check (fin_repetition is null or (repetition <> 'aucune' and fin_repetition >= date)),
  check (cardinality(exceptions) <= 400)
);
create index on public.evenements (association_id, date);
create trigger trg_touch before update on public.evenements for each row execute function public.touch_updated_at();

alter table public.evenements enable row level security;
create policy evenements_select on public.evenements for select to authenticated
  using (public.peut_tout_lire(association_id) or public.est_membre_de(association_id));
create policy evenements_insert on public.evenements for insert to authenticated with check (public.est_admin_de(association_id));
create policy evenements_update on public.evenements for update to authenticated
  using (public.est_admin_de(association_id)) with check (public.est_admin_de(association_id));
create policy evenements_delete on public.evenements for delete to authenticated using (public.est_admin_de(association_id));
revoke all on public.evenements from anon;

-- ============================================================
-- Sauvegarde / restauration : on y ajoute les rendez-vous (une ancienne sauvegarde sans rendez-vous reste restaurable)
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
  foreach t in array array['caisses','membres','inscriptions','seances','emprunts','types_amende','amendes','operations','tours','presences','activites','evenements','projets','demarches','exercices','clotures'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), ''[]''::jsonb) from public.%I x where x.association_id = $1', t)
      into lignes using p_assoc;
    v := v || jsonb_build_object(t, lignes);
  end loop;
  return v;
end $$;

create or replace function public.restaurer_sauvegarde(p_assoc uuid, p_sauvegarde jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text; n jsonb := '{}'::jsonb; c integer; a public.associations;
  tables_pilotees text[] := array['associations','caisses','membres','inscriptions','seances','emprunts','types_amende','amendes','operations','tours','presences','activites','evenements','projets','demarches','exercices','clotures','membre_secrets'];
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
  foreach t in array array['types_amende','amendes','exercices','clotures','evenements'] loop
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
    qualites = coalesce(a.qualites, qualites), roles_bureau = coalesce(a.roles_bureau, roles_bureau), options = coalesce(a.options, options)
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


revoke execute on function public.exporter_sauvegarde(uuid), public.restaurer_sauvegarde(uuid, jsonb) from public, anon;
grant execute on function public.exporter_sauvegarde(uuid), public.restaurer_sauvegarde(uuid, jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
