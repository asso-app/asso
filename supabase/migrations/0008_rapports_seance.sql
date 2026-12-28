-- ============================================================
-- 0008 — Étape 4 : rapports de séance (avec présences et finances du jour)
-- Les tables seances / presences / activites / projets / demarches existent déjà (0001),
-- leurs politiques RLS aussi (0002) : lecture commune pour activités, projets, démarches ;
-- rapports visibles des membres seulement si l'admin l'autorise ; écriture réservée à l'admin.
-- Ici : une séance par date, enregistrement atomique rapport + présences, agrégats.
-- ============================================================

-- Une seule séance par date et par association (la saisie des versements et le rapport partagent la même ligne)
create unique index seances_une_par_date on public.seances (association_id, date);

-- Qui peut lire les rapports : responsable, bureau, et les membres si l'admin l'a décidé
create or replace function public.peut_voir_rapports(p_assoc uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.peut_tout_lire(p_assoc)
      or (public.est_membre_de(p_assoc)
          and coalesce((select a.options ->> 'rapports_visibles_membres' = 'true' from public.associations a where a.id = p_assoc), false))
$$;

-- ============================================================
-- Enregistrement d'un rapport : séance + présences, UNE transaction
-- p_donnees : {"date","lieu","presidee_par","redige_par","ordre_du_jour","deroulement","decisions","divers","prochaine_seance"}
-- p_presences : [{"membre_id": "...", "statut": "presente|excusee|absente"}, …]  (remplace la liste précédente)
-- ============================================================
create or replace function public.enregistrer_rapport_seance(p_assoc uuid, p_seance uuid, p_donnees jsonb, p_presences jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_date date; v_ancienne date; v_autre uuid;
begin
  if not public.est_admin_de(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  if jsonb_typeof(p_donnees) is distinct from 'object' then raise exception 'Rapport invalide.' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_presences, '[]'::jsonb)) is distinct from 'array' then raise exception 'Présences invalides.' using errcode = '22023'; end if;
  v_date := nullif(p_donnees ->> 'date', '')::date;
  if v_date is null then raise exception 'La date de la séance est obligatoire.' using errcode = '22023'; end if;

  if exists (
    select 1 from jsonb_to_recordset(coalesce(p_presences, '[]'::jsonb)) as l(membre_id uuid, statut text)
    left join public.membres m on m.id = l.membre_id and m.association_id = p_assoc
    where l.statut not in ('presente', 'excusee', 'absente') or l.statut is null or m.id is null
  ) then raise exception 'Une ligne de présence est invalide.' using errcode = '22023'; end if;

  select id into v_autre from public.seances where association_id = p_assoc and date = v_date and id is distinct from p_seance;
  if p_seance is null then
    v_id := v_autre;                                   -- une séance existe déjà ce jour-là (versements saisis) : on la complète…
    if v_id is not null and (
      exists (select 1 from public.presences where seance_id = v_id)
      or exists (select 1 from public.seances s where s.id = v_id and coalesce(s.presidee_par, s.redige_par, s.ordre_du_jour, s.deroulement, s.decisions, s.divers, s.prochaine_seance) is not null)
    ) then   -- …mais jamais en écrasant un rapport déjà rédigé
      raise exception 'Un rapport existe déjà pour le % : modifiez-le plutôt.', to_char(v_date, 'DD/MM/YYYY') using errcode = 'P0001', hint = 'DATE_PRISE';
    end if;
  else
    select date into v_ancienne from public.seances where id = p_seance and association_id = p_assoc;
    if not found then raise exception 'Séance introuvable.' using errcode = '22023'; end if;
    if v_autre is not null then
      raise exception 'Un rapport existe déjà pour le % : modifiez-le plutôt.', to_char(v_date, 'DD/MM/YYYY') using errcode = 'P0001', hint = 'DATE_PRISE';
    end if;
    if v_ancienne <> v_date and exists (select 1 from public.operations where seance_id = p_seance) then
      raise exception 'Des versements sont rattachés à cette séance : sa date ne peut plus changer.' using errcode = '23514';
    end if;
    v_id := p_seance;
  end if;

  if v_id is null then
    insert into public.seances (association_id, date) values (p_assoc, v_date) returning id into v_id;
  end if;
  update public.seances set
    date = v_date,
    lieu = nullif(btrim(p_donnees ->> 'lieu'), ''),
    presidee_par = nullif(btrim(p_donnees ->> 'presidee_par'), ''),
    redige_par = nullif(btrim(p_donnees ->> 'redige_par'), ''),
    ordre_du_jour = nullif(btrim(p_donnees ->> 'ordre_du_jour'), ''),
    deroulement = nullif(btrim(p_donnees ->> 'deroulement'), ''),
    decisions = nullif(btrim(p_donnees ->> 'decisions'), ''),
    divers = nullif(btrim(p_donnees ->> 'divers'), ''),
    prochaine_seance = nullif(btrim(p_donnees ->> 'prochaine_seance'), '')
  where id = v_id;

  delete from public.presences where seance_id = v_id;
  insert into public.presences (association_id, seance_id, membre_id, statut)
  select p_assoc, v_id, l.membre_id, l.statut
  from jsonb_to_recordset(coalesce(p_presences, '[]'::jsonb)) as l(membre_id uuid, statut text);
  return v_id;
end $$;

-- ============================================================
-- Finances d'une date : exactement ce qui a été saisi ce jour-là (critère 8)
-- ============================================================
create or replace function public.finances_seance(p_assoc uuid, p_date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_collecte jsonb; v_sorties jsonb; v_remise jsonb; v_total_c bigint; v_total_s bigint;
begin
  if not public.peut_voir_rapports(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('caisse_id', x.id, 'nom', x.nom, 'couleur', x.couleur, 'total', x.total) order by x.ordre), '[]'::jsonb),
         coalesce(sum(x.total), 0)
    into v_collecte, v_total_c
  from (
    select c.id, c.nom, c.couleur, c.ordre, sum(o.montant)::bigint total
    from public.operations o join public.caisses c on c.id = o.caisse_id
    where o.association_id = p_assoc and o.date = p_date and o.sens = 'entree'
    group by c.id, c.nom, c.couleur, c.ordre
  ) x;

  -- Remise de la tontine : le tour servi ce jour-là
  select jsonb_build_object('rang', t.rang, 'nom', m.nom, 'montant', coalesce(t.montant_remis, 0), 'caisse', c.nom)
    into v_remise
  from public.tours t join public.membres m on m.id = t.membre_id join public.caisses c on c.id = t.caisse_id
  where t.association_id = p_assoc and t.statut = 'servie' and t.date_remise = p_date
  order by t.rang limit 1;

  -- Autres sorties du jour (hors remise déjà détaillée ci-dessus)
  select coalesce(jsonb_agg(jsonb_build_object('libelle', coalesce(o.libelle, 'Sortie'), 'caisse', c.nom, 'montant', o.montant) order by o.created_at), '[]'::jsonb),
         coalesce(sum(o.montant), 0)
    into v_sorties, v_total_s
  from public.operations o join public.caisses c on c.id = o.caisse_id
  where o.association_id = p_assoc and o.date = p_date and o.sens = 'sortie'
    and not exists (select 1 from public.tours t where t.operation_id = o.id);

  return jsonb_build_object('collecte', v_collecte, 'total_collecte', v_total_c, 'remise', v_remise, 'sorties', v_sorties, 'total_sorties', v_total_s);
end $$;

-- Liste des rapports en cartes : date, présence, collecté
create or replace function public.resume_seances(p_assoc uuid)
returns table (seance_id uuid, date date, lieu text, decisions text, prochaine_seance text, nb_presentes integer, nb_pointes integer, collecte bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.peut_voir_rapports(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  return query
  select s.id, s.date, s.lieu, s.decisions, s.prochaine_seance,
    (select count(*) from public.presences p where p.seance_id = s.id and p.statut = 'presente')::integer,
    (select count(*) from public.presences p where p.seance_id = s.id)::integer,
    (select coalesce(sum(o.montant), 0) from public.operations o where o.association_id = s.association_id and o.date = s.date and o.sens = 'entree')::bigint
  from public.seances s
  where s.association_id = p_assoc
  order by s.date desc;
end $$;

-- Présences d'un rapport (noms + statut)
create or replace function public.presences_rapport(p_assoc uuid, p_seance uuid)
returns table (membre_id uuid, nom text, statut text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.peut_voir_rapports(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  return query
  select m.id, m.nom, p.statut
  from public.presences p join public.membres m on m.id = p.membre_id
  where p.association_id = p_assoc and p.seance_id = p_seance
  order by m.nom;
end $$;

-- Présences d'une membre sur sa fiche : les siennes, ou celles de tout le monde pour le bureau / l'admin
create or replace function public.synthese_presences(p_assoc uuid, p_membre uuid)
returns table (presentes integer, excusees integer, absentes integer, pointees integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.peut_tout_lire(p_assoc) or coalesce(p_membre = public.mon_membre_id() and public.est_membre_de(p_assoc), false)) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
  select count(*) filter (where p.statut = 'presente')::integer,
         count(*) filter (where p.statut = 'excusee')::integer,
         count(*) filter (where p.statut = 'absente')::integer,
         count(*)::integer
  from public.presences p
  where p.association_id = p_assoc and p.membre_id = p_membre;
end $$;

-- ============================================================
-- Privilèges (voir 0005 : tout est fermé par défaut)
-- ============================================================
revoke execute on function
  public.peut_voir_rapports(uuid), public.enregistrer_rapport_seance(uuid, uuid, jsonb, jsonb),
  public.finances_seance(uuid, date), public.resume_seances(uuid), public.presences_rapport(uuid, uuid),
  public.synthese_presences(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.enregistrer_rapport_seance(uuid, uuid, jsonb, jsonb), public.finances_seance(uuid, date),
  public.resume_seances(uuid), public.presences_rapport(uuid, uuid), public.synthese_presences(uuid, uuid)
  to authenticated;
grant execute on function public.peut_voir_rapports(uuid) to service_role;
