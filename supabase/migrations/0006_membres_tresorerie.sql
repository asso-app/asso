-- ============================================================
-- 0006 — Étape 3 : inscriptions → membres, tontine, saisie de séance, agrégats
-- Toute la logique qui touche à l'argent est ici, en transactions atomiques :
-- l'interface ne fait qu'appeler ces fonctions.
-- ============================================================

-- ---------- Liens supplémentaires ----------
-- Une remise de tontine produit une opération « sortie » : on garde le lien pour la
-- retrouver si le tour est ré-ouvert, corrigé ou supprimé.
alter table public.tours add column operation_id uuid;
alter table public.tours
  add foreign key (operation_id, association_id) references public.operations(id, association_id)
  on delete set null (operation_id);

-- Une inscription ne peut donner naissance qu'à UNE fiche membre (garde-fou en base)
create unique index membres_inscription_unique on public.membres (inscription_id) where inscription_id is not null;

-- Une inscription créée déjà « validée + payée » (ajout direct d'une fondatrice) fabrique la fiche
-- membre pendant l'insertion : le contrôle du lien membre → inscription doit donc attendre la fin de l'instruction.
alter table public.membres drop constraint membres_inscription_id_association_id_fkey;
alter table public.membres
  add constraint membres_inscription_id_association_id_fkey
  foreign key (inscription_id, association_id) references public.inscriptions(id, association_id)
  on delete set null (inscription_id) deferrable initially deferred;

-- ============================================================
-- 1. Inscriptions : candidate → membre quand « validée ET payée »
-- ============================================================
create or replace function public.traiter_inscription() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_membre uuid;
begin
  -- Une fois la fiche créée, le dossier est figé (pas de retour en arrière silencieux)
  if tg_op = 'UPDATE' and old.membre_id is not null then
    if new.payee is distinct from old.payee or new.validee is distinct from old.validee or new.statut is distinct from old.statut then
      raise exception 'Cette inscription est déjà devenue une fiche membre : elle ne peut plus être modifiée.' using errcode = '23514';
    end if;
    new.membre_id := old.membre_id;
    return new;
  end if;

  if new.statut = 'refusee' then new.validee := false; end if;
  if new.payee and new.date_paiement is null then new.date_paiement := current_date; end if;
  if new.validee and new.date_validation is null then new.date_validation := current_date; end if;

  if new.payee and new.validee and new.membre_id is null then
    insert into public.membres (association_id, nom, telephone, qualite, date_adhesion, inscription_id)
    values (new.association_id, new.nom, new.telephone, new.qualite, current_date, new.id)
    returning id into v_membre;
    new.membre_id := v_membre;
    new.statut := 'validee';
    -- le paiement des frais est rattaché à la nouvelle fiche
    if new.operation_id is not null then
      update public.operations set membre_id = v_membre where id = new.operation_id;
    end if;
  elsif new.statut <> 'refusee' then
    new.statut := case when new.validee then 'validee' else 'en_attente' end;
  end if;
  return new;
end $$;
create trigger trg_traiter_inscription before insert or update on public.inscriptions
  for each row execute function public.traiter_inscription();

-- Encaisse les frais : opération d'entrée dans la caisse choisie + inscription marquée payée.
create or replace function public.encaisser_inscription(p_id uuid, p_caisse uuid, p_date date default current_date) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.inscriptions; v_op uuid;
begin
  select * into v from public.inscriptions where id = p_id for update;
  if not found or not public.est_admin_de(v.association_id) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if v.payee then raise exception 'Les frais de cette inscription sont déjà encaissés.' using errcode = '23514'; end if;
  if v.statut = 'refusee' then raise exception 'Cette inscription est refusée : rouvrez-la avant d''encaisser.' using errcode = '23514'; end if;

  if v.frais > 0 then
    insert into public.operations (association_id, date, caisse_id, sens, libelle, montant)
    values (v.association_id, p_date, p_caisse, 'entree', 'Frais d''inscription – ' || v.nom, v.frais)
    returning id into v_op;
  end if;
  update public.inscriptions set payee = true, date_paiement = p_date, operation_id = v_op where id = p_id;
end $$;

-- ============================================================
-- 2. Tontine : un tour « servi » = une sortie de la caisse (et inversement)
-- ============================================================
create or replace function public.tour_avant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_op uuid; v_nom text;
begin
  if new.statut = 'servie' and coalesce(new.montant_remis, 0) > 0 and new.operation_id is null then
    select nom into v_nom from public.membres where id = new.membre_id;
    insert into public.operations (association_id, date, caisse_id, sens, membre_id, libelle, montant)
    values (new.association_id, coalesce(new.date_remise, current_date), new.caisse_id, 'sortie', new.membre_id,
            'Remise cotisation – rang ' || new.rang || ' – ' || coalesce(v_nom, ''), new.montant_remis)
    returning id into v_op;
    new.operation_id := v_op;
    new.date_remise := coalesce(new.date_remise, current_date);
  end if;
  return new;
end $$;
create trigger trg_tour_avant before insert or update on public.tours
  for each row execute function public.tour_avant();

create or replace function public.tour_apres() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.operation_id is not null then delete from public.operations where id = old.operation_id; end if;
    return old;
  end if;
  if new.operation_id is not null then
    if new.statut = 'servie' and coalesce(new.montant_remis, 0) > 0 then
      -- le tour a été corrigé (montant, date) : la sortie suit
      update public.operations
         set montant = new.montant_remis, date = coalesce(new.date_remise, date), membre_id = new.membre_id
       where id = new.operation_id;
    else
      -- tour ré-ouvert ou montant annulé : la sortie disparaît (tracée dans le journal d'audit)
      delete from public.operations where id = new.operation_id;
    end if;
  end if;
  return new;
end $$;
create trigger trg_tour_apres after update or delete on public.tours
  for each row execute function public.tour_apres();

-- Réordonne les tours « à venir » (les tours déjà servis ne bougent pas) puis renumérote 1..n.
create or replace function public.reordonner_tours(p_caisse uuid, p_ordre uuid[] default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_assoc uuid; v_slots int[]; v_attendus uuid[]; i int;
begin
  select association_id into v_assoc from public.caisses where id = p_caisse;
  if v_assoc is null or not public.est_admin_de(v_assoc) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if p_ordre is not null then
    select array_agg(id order by id) into v_attendus from public.tours where caisse_id = p_caisse and statut = 'a_venir';
    if coalesce((select array_agg(x order by x) from unnest(p_ordre) x), '{}') is distinct from coalesce(v_attendus, '{}') then
      raise exception 'La liste ne correspond pas aux tours à venir.' using errcode = '22023';
    end if;
  end if;

  -- Déplacements en deux temps pour ne jamais violer l'unicité (caisse, rang)
  update public.tours set rang = rang + 1000000 where caisse_id = p_caisse;
  if p_ordre is not null and array_length(p_ordre, 1) > 0 then
    select array_agg(rang order by rang) into v_slots from public.tours where caisse_id = p_caisse and statut = 'a_venir';
    update public.tours set rang = rang + 1000000 where caisse_id = p_caisse and statut = 'a_venir';
    for i in 1 .. array_length(p_ordre, 1) loop
      update public.tours set rang = v_slots[i] where id = p_ordre[i];
    end loop;
  end if;
  with ordonne as (
    select id, row_number() over (order by rang) as pos from public.tours where caisse_id = p_caisse
  )
  update public.tours t set rang = o.pos from ordonne o where t.id = o.id;
end $$;

-- ============================================================
-- 3. Épargne : un retrait ne peut pas dépasser le solde de la membre
-- ============================================================
create or replace function public.controler_epargne() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_solde bigint;
begin
  if new.sens = 'sortie' and exists (select 1 from public.caisses c where c.id = new.caisse_id and c.type = 'epargne') then
    if new.membre_id is null then
      raise exception 'Un retrait d''épargne doit être rattaché à une membre.' using errcode = '23514';
    end if;
    select coalesce(sum(case when sens = 'entree' then montant else -montant end), 0) into v_solde
      from public.operations
     where caisse_id = new.caisse_id and membre_id = new.membre_id and id is distinct from new.id;
    if new.montant > v_solde then
      raise exception 'Solde d''épargne insuffisant (disponible : %).', v_solde using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger trg_controler_epargne before insert or update on public.operations
  for each row execute function public.controler_epargne();

-- Une opération produite par le classement (remise) ou par une inscription (frais) ne se
-- modifie pas à la main depuis le journal : on corrige à la source (le tour, l'inscription).
-- pg_trigger_depth() > 1 = changement fait par nos propres déclencheurs : autorisé.
create or replace function public.proteger_operations_liees() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() = 1 then
    if exists (select 1 from public.tours where operation_id = old.id) then
      raise exception 'Cette opération vient du classement de la tontine : modifiez le tour correspondant.' using errcode = '23514';
    end if;
    if tg_op = 'DELETE' and exists (select 1 from public.inscriptions where operation_id = old.id) then
      raise exception 'Cette opération correspond aux frais d''une inscription : modifiez l''inscription.' using errcode = '23514';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger trg_proteger_liees before update or delete on public.operations
  for each row execute function public.proteger_operations_liees();

-- ============================================================
-- 4. Saisie des versements d'une séance : UNE transaction
-- ============================================================
-- p_lignes : [{"membre_id": "...", "caisse_id": "...", "montant": 5000}, …] (les montants nuls sont ignorés)
-- p_tour   : tour de la tontine à servir ce jour-là (facultatif), avec p_montant_remis.
-- Refuse une seconde saisie pour la même séance : pas de double comptage.
create or replace function public.enregistrer_versements_seance(
  p_assoc uuid, p_date date, p_lignes jsonb, p_tour uuid default null, p_montant_remis integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_seance uuid; v_nb int; v_total bigint;
begin
  if not public.est_admin_de(p_assoc) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if p_date is null then raise exception 'La date est obligatoire.' using errcode = '22023'; end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' then raise exception 'Lignes invalides.' using errcode = '22023'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, montant integer)
    where l.montant is null or l.montant < 0 or l.membre_id is null or l.caisse_id is null
  ) then raise exception 'Une ligne de versement est invalide.' using errcode = '22023'; end if;

  -- Membres et caisses doivent être actives et appartenir à cette association
  if exists (
    select 1 from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, montant integer)
    left join public.membres m on m.id = l.membre_id and m.association_id = p_assoc and m.active
    left join public.caisses c on c.id = l.caisse_id and c.association_id = p_assoc and c.active
    where l.montant > 0 and (m.id is null or c.id is null)
  ) then raise exception 'Une membre ou une caisse est introuvable ou inactive.' using errcode = '22023'; end if;

  select id into v_seance from public.seances where association_id = p_assoc and date = p_date order by created_at limit 1;
  if v_seance is null then
    insert into public.seances (association_id, date, lieu)
    values (p_assoc, p_date, (select lieu_habituel from public.associations where id = p_assoc))
    returning id into v_seance;
  elsif exists (select 1 from public.operations where seance_id = v_seance and sens = 'entree' and membre_id is not null) then
    raise exception 'Des versements ont déjà été saisis pour la séance du %. Corrigez-les dans le journal.', to_char(p_date, 'DD/MM/YYYY')
      using errcode = 'P0001', hint = 'DEJA_SAISI';
  end if;

  insert into public.operations (association_id, date, caisse_id, sens, membre_id, libelle, montant, seance_id)
  select p_assoc, p_date, l.caisse_id, 'entree', l.membre_id, 'Versement séance', l.montant, v_seance
  from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, montant integer)
  where l.montant > 0;
  get diagnostics v_nb = row_count;
  select coalesce(sum(montant), 0) into v_total from public.operations where seance_id = v_seance and sens = 'entree';

  if p_tour is not null then
    update public.tours
       set statut = 'servie', date_remise = p_date, montant_remis = coalesce(p_montant_remis, 0)
     where id = p_tour and association_id = p_assoc and statut = 'a_venir';
    if not found then raise exception 'Ce tour a déjà été servi ou n''existe pas.' using errcode = '23514'; end if;
  end if;

  return jsonb_build_object('seance_id', v_seance, 'operations', v_nb, 'total', v_total);
end $$;

-- ============================================================
-- 5. Agrégats pour les écrans (évitent de rapatrier tout l'historique)
-- ============================================================
create or replace function public.resume_membres(p_assoc uuid)
returns table (membre_id uuid, rang integer, cotise_annee bigint, epargne_solde bigint, code_defini boolean, code_bloque boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_admin boolean;
begin
  if not public.peut_tout_lire(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  v_admin := public.est_admin_de(p_assoc);
  return query
  select m.id,
    (select min(t.rang) from public.tours t join public.caisses c on c.id = t.caisse_id and c.type = 'tontine' and c.active
      where t.membre_id = m.id),
    (select coalesce(sum(o.montant), 0) from public.operations o join public.caisses c on c.id = o.caisse_id and c.type = 'tontine'
      where o.membre_id = m.id and o.sens = 'entree' and extract(year from o.date) = extract(year from current_date))::bigint,
    (select coalesce(sum(case when o.sens = 'entree' then o.montant else -o.montant end), 0) from public.operations o
      join public.caisses c on c.id = o.caisse_id and c.type = 'epargne' where o.membre_id = m.id)::bigint,
    case when v_admin then s.pin_hash is not null end,
    case when v_admin then (s.pin_bloque_jusqua is not null and s.pin_bloque_jusqua > now()) end
  from public.membres m
  left join public.membre_secrets s on s.membre_id = m.id
  where m.association_id = p_assoc;
end $$;

create or replace function public.epargne_membres(p_assoc uuid, p_caisse uuid)
returns table (membre_id uuid, nom text, verse bigint, retire bigint, solde bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.peut_tout_lire(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  return query
  select m.id, m.nom,
    coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0)::bigint,
    coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0)::bigint,
    (coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0) - coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0))::bigint
  from public.membres m
  left join public.operations o on o.membre_id = m.id and o.caisse_id = p_caisse
  where m.association_id = p_assoc and (m.active or o.id is not null)
  group by m.id, m.nom
  order by m.nom;
end $$;

create or replace function public.totaux_journal(p_assoc uuid, p_caisse uuid default null, p_membre uuid default null, p_annee integer default null)
returns table (nb bigint, entrees bigint, sorties bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.peut_tout_lire(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  return query
  select count(*)::bigint,
    coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0)::bigint,
    coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0)::bigint
  from public.operations o
  where o.association_id = p_assoc
    and (p_caisse is null or o.caisse_id = p_caisse)
    and (p_membre is null or o.membre_id = p_membre)
    and (p_annee is null or extract(year from o.date) = p_annee);
end $$;

-- ============================================================
-- Privilèges des nouvelles fonctions (voir 0005 : tout est fermé par défaut)
-- ============================================================
revoke execute on function
  public.traiter_inscription(), public.tour_avant(), public.tour_apres(), public.controler_epargne(),
  public.encaisser_inscription(uuid, uuid, date), public.reordonner_tours(uuid, uuid[]),
  public.enregistrer_versements_seance(uuid, date, jsonb, uuid, integer),
  public.resume_membres(uuid), public.epargne_membres(uuid, uuid), public.totaux_journal(uuid, uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function
  public.encaisser_inscription(uuid, uuid, date), public.reordonner_tours(uuid, uuid[]),
  public.enregistrer_versements_seance(uuid, date, jsonb, uuid, integer),
  public.resume_membres(uuid), public.epargne_membres(uuid, uuid), public.totaux_journal(uuid, uuid, uuid, integer)
  to authenticated;
