-- ============================================================
-- 0009 — Étape 5 : sauvegarde complète et restauration d'une association
--
-- Sauvegarde : un document JSON contenant TOUTES les données de l'association (réglages, caisses, membres,
--   inscriptions, séances, opérations, tours, présences, emprunts, activités, projets, démarches).
--   Elle ne contient JAMAIS de code secret (PIN) ni de journal d'audit.
-- Restauration : réservée au responsable ; ne s'applique qu'à l'association d'où vient la sauvegarde ;
--   remplace les données actuelles, en UNE transaction (tout passe ou rien).
--   Les déclencheurs de contrôle (qui recalculent ou refusent des écritures) sont suspendus pendant la
--   restauration : les données sont reprises telles quelles. ALTER TABLE les suspend le temps de la
--   transaction ET verrouille les tables : aucune autre écriture ne passe entre-temps.
-- ============================================================

-- Colonnes recopiables d'une table (hors colonnes calculées par la base)
create or replace function public._colonnes_copiables(p_table text) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_agg(a.attname::text order by a.attnum)
  from pg_attribute a
  where a.attrelid = ('public.' || quote_ident(p_table))::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
$$;

create or replace function public.exporter_sauvegarde(p_assoc uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; lignes jsonb; t text;
begin
  if not public.est_admin_de(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  v := jsonb_build_object(
    'format', 'graines-davenir-sauvegarde', 'version', 1, 'date', now(), 'association_id', p_assoc,
    'association', (select to_jsonb(a) from public.associations a where a.id = p_assoc)
  );
  foreach t in array array['caisses','membres','inscriptions','seances','emprunts','operations','tours','presences','activites','projets','demarches'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), ''[]''::jsonb) from public.%I x where x.association_id = $1', t)
      into lignes using p_assoc;
    v := v || jsonb_build_object(t, lignes);
  end loop;
  return v;
end $$;

create or replace function public._copier_table(p_table text, p_assoc uuid, p_donnees jsonb, p_forcer_null text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare cols text[]; liste text; expr text; n integer;
begin
  cols := public._colonnes_copiables(p_table);
  select string_agg(quote_ident(c), ', '), string_agg(
    case when c = 'association_id' then format('%L::uuid', p_assoc)         -- jamais l'identifiant venu du fichier
         when c = p_forcer_null then 'null'
         else format('r.%I', c) end, ', ')
    into liste, expr from unnest(cols) c;
  execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1) r', p_table, liste, expr, p_table)
    using coalesce(p_donnees, '[]'::jsonb);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.restaurer_sauvegarde(p_assoc uuid, p_sauvegarde jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text; n jsonb := '{}'::jsonb; c integer; a public.associations;
  tables_pilotees text[] := array['associations','caisses','membres','inscriptions','seances','emprunts','operations','tours','presences','activites','projets','demarches','membre_secrets'];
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

  -- Verrouille et suspend les contrôles le temps de la transaction (rétablis automatiquement au COMMIT / ROLLBACK)
  foreach t in array tables_pilotees loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;

  -- Les codes secrets ne sont pas dans la sauvegarde : on garde ceux des membres qui existent encore
  create temporary table _secrets_gardes on commit drop as select * from public.membre_secrets where association_id = p_assoc;

  delete from public.presences where association_id = p_assoc;
  delete from public.tours where association_id = p_assoc;
  delete from public.operations where association_id = p_assoc;
  delete from public.emprunts where association_id = p_assoc;
  delete from public.inscriptions where association_id = p_assoc;
  delete from public.seances where association_id = p_assoc;
  delete from public.membres where association_id = p_assoc;
  delete from public.caisses where association_id = p_assoc;
  delete from public.activites where association_id = p_assoc;
  delete from public.projets where association_id = p_assoc;
  delete from public.demarches where association_id = p_assoc;

  -- Réglages : seuls les champs de configuration reviennent (jamais l'adresse du lien, le statut ni les dates)
  select * into a from jsonb_populate_record(null::public.associations, p_sauvegarde -> 'association');
  if a.nom is null or length(trim(a.nom)) = 0 then raise exception 'Sauvegarde invalide : nom de l''association absent.' using errcode = '22023'; end if;
  update public.associations set
    nom = a.nom, sous_titre = a.sous_titre, ville = a.ville, pays = a.pays, devise = coalesce(a.devise, devise), logo_url = a.logo_url,
    couleur_principale = coalesce(a.couleur_principale, couleur_principale), couleur_secondaire = coalesce(a.couleur_secondaire, couleur_secondaire),
    couleur_accent = coalesce(a.couleur_accent, couleur_accent), frais_inscription = coalesce(a.frais_inscription, frais_inscription),
    inscription_payante = coalesce(a.inscription_payante, inscription_payante), taux_epargne = a.taux_epargne, taux_emprunt = a.taux_emprunt,
    unite_taux_emprunt = coalesce(a.unite_taux_emprunt, unite_taux_emprunt), duree_emprunt_mois = coalesce(a.duree_emprunt_mois, duree_emprunt_mois),
    frequence_seances = coalesce(a.frequence_seances, frequence_seances), lieu_habituel = a.lieu_habituel,
    qualites = coalesce(a.qualites, qualites), roles_bureau = coalesce(a.roles_bureau, roles_bureau), options = coalesce(a.options, options)
  where id = p_assoc;

  c := public._copier_table('caisses', p_assoc, p_sauvegarde -> 'caisses');       n := n || jsonb_build_object('caisses', c);
  c := public._copier_table('membres', p_assoc, p_sauvegarde -> 'membres');       n := n || jsonb_build_object('membres', c);
  c := public._copier_table('inscriptions', p_assoc, p_sauvegarde -> 'inscriptions', 'operation_id'); n := n || jsonb_build_object('inscriptions', c);
  c := public._copier_table('seances', p_assoc, p_sauvegarde -> 'seances');       n := n || jsonb_build_object('seances', c);
  c := public._copier_table('emprunts', p_assoc, p_sauvegarde -> 'emprunts');     n := n || jsonb_build_object('emprunts', c);
  c := public._copier_table('operations', p_assoc, p_sauvegarde -> 'operations'); n := n || jsonb_build_object('operations', c);
  c := public._copier_table('tours', p_assoc, p_sauvegarde -> 'tours');           n := n || jsonb_build_object('tours', c);
  c := public._copier_table('presences', p_assoc, p_sauvegarde -> 'presences');   n := n || jsonb_build_object('presences', c);
  c := public._copier_table('activites', p_assoc, p_sauvegarde -> 'activites');   n := n || jsonb_build_object('activites', c);
  c := public._copier_table('projets', p_assoc, p_sauvegarde -> 'projets');       n := n || jsonb_build_object('projets', c);
  c := public._copier_table('demarches', p_assoc, p_sauvegarde -> 'demarches');   n := n || jsonb_build_object('demarches', c);

  -- Le lien inscription → opération est reposé une fois les opérations en place
  update public.inscriptions i set operation_id = (x ->> 'operation_id')::uuid
  from jsonb_array_elements(p_sauvegarde -> 'inscriptions') x
  where i.association_id = p_assoc and i.id = (x ->> 'id')::uuid and nullif(x ->> 'operation_id', '') is not null;

  -- Codes secrets : conservés pour les membres encore présents, vides (à générer) pour les autres
  insert into public.membre_secrets
  select s.* from _secrets_gardes s join public.membres m on m.id = s.membre_id and m.association_id = p_assoc;
  insert into public.membre_secrets (membre_id, association_id)
  select m.id, m.association_id from public.membres m where m.association_id = p_assoc
  on conflict (membre_id) do nothing;

  insert into public.journal_audit (association_id, table_nom, ligne_id, action, acteur_user_id, apres)
  values (p_assoc, 'restauration', null, 'update', auth.uid(), jsonb_build_object('lignes', n, 'sauvegarde_du', p_sauvegarde ->> 'date'));

  set constraints all immediate;   -- vérifie dès maintenant les liens différés (sinon ALTER TABLE refuse : événements en attente)
  foreach t in array tables_pilotees loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
  return n;
end $$;

-- Privilèges : seules les deux fonctions publiques sont appelables, et seulement par un utilisateur connecté
revoke execute on function public._colonnes_copiables(text), public._copier_table(text, uuid, jsonb, text),
  public.exporter_sauvegarde(uuid), public.restaurer_sauvegarde(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.exporter_sauvegarde(uuid), public.restaurer_sauvegarde(uuid, jsonb) to authenticated;
