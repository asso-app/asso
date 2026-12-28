-- ============================================================
-- 0007 — Inscription payante ou non, taux d'épargne, emprunts et suivi des remboursements
-- ============================================================

-- ============================================================
-- 1. Réglages de l'association
-- ============================================================
alter table public.associations
  add column inscription_payante boolean not null default true,
  -- Taux annuel (en %) servi sur l'épargne. 0 = pas d'intérêts.
  add column taux_epargne numeric(5,2) not null default 0 check (taux_epargne between 0 and 100),
  -- Valeurs proposées par défaut à chaque nouvel emprunt (modifiables emprunt par emprunt)
  add column taux_emprunt numeric(5,2) not null default 0 check (taux_emprunt between 0 and 100),
  add column unite_taux_emprunt text not null default 'mois' check (unite_taux_emprunt in ('mois', 'an')),
  add column duree_emprunt_mois integer not null default 6 check (duree_emprunt_mois between 1 and 120);

-- Inscription gratuite : les frais valent 0 et « rien à payer » = déjà réglé,
-- donc la validation suffit à créer la fiche membre.
create or replace function public.traiter_inscription() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_membre uuid; v_payante boolean;
begin
  -- Une fois la fiche créée, le dossier est figé (pas de retour en arrière silencieux)
  if tg_op = 'UPDATE' and old.membre_id is not null then
    if new.payee is distinct from old.payee or new.validee is distinct from old.validee or new.statut is distinct from old.statut then
      raise exception 'Cette inscription est déjà devenue une fiche membre : elle ne peut plus être modifiée.' using errcode = '23514';
    end if;
    new.membre_id := old.membre_id;
    return new;
  end if;

  select inscription_payante into v_payante from public.associations where id = new.association_id;
  if not coalesce(v_payante, true) and new.operation_id is null then new.frais := 0; end if;
  if new.frais = 0 and new.operation_id is null then
    -- rien à encaisser : considérée réglée
    new.payee := true;
  elsif tg_op = 'UPDATE' and old.frais = 0 and old.operation_id is null and old.payee and new.frais > 0 and new.operation_id is null then
    -- des frais apparaissent alors qu'aucun argent n'a été reçu : il faut les encaisser
    new.payee := false; new.date_paiement := null;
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
    if new.operation_id is not null then
      update public.operations set membre_id = v_membre where id = new.operation_id;
    end if;
  elsif new.statut <> 'refusee' then
    new.statut := case when new.validee then 'validee' else 'en_attente' end;
  end if;
  return new;
end $$;

-- Passer l'association en « inscription gratuite » : les dossiers en attente deviennent gratuits
create or replace function public.inscriptions_devenues_gratuites() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.inscription_payante and not new.inscription_payante then
    update public.inscriptions set frais = 0
     where association_id = new.id and membre_id is null and not payee and statut <> 'refusee';
  end if;
  return null;
end $$;
create trigger trg_inscription_gratuite after update on public.associations
  for each row execute function public.inscriptions_devenues_gratuites();

-- ============================================================
-- 2. Emprunts
-- ============================================================
create table public.emprunts (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  membre_id uuid not null,
  caisse_id uuid not null,                       -- caisse qui prête (et qui reçoit les remboursements)
  montant integer not null check (montant > 0),
  taux numeric(5,2) not null default 0 check (taux between 0 and 100),
  unite_taux text not null default 'mois' check (unite_taux in ('mois', 'an')),
  duree_mois integer not null check (duree_mois between 1 and 120),
  date_decaissement date not null default current_date,
  date_limite date not null,
  -- Intérêts simples, calculés une fois sur le capital : montant × taux × durée (en mois ou en années)
  total_du integer generated always as (
    montant + round(montant * taux / 100 * case unite_taux when 'mois' then duree_mois::numeric else duree_mois / 12.0 end)::integer
  ) stored,
  statut text not null default 'en_cours' check (statut in ('en_cours', 'rembourse')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id),
  foreign key (membre_id, association_id) references public.membres(id, association_id),
  foreign key (caisse_id, association_id) references public.caisses(id, association_id)
);
create index on public.emprunts (association_id, membre_id);
create trigger trg_touch before update on public.emprunts for each row execute function public.touch_updated_at();

-- Les remboursements (et le décaissement) sont des opérations rattachées à l'emprunt
alter table public.operations add column emprunt_id uuid;
alter table public.operations
  add foreign key (emprunt_id, association_id) references public.emprunts(id, association_id);
create index on public.operations (emprunt_id) where emprunt_id is not null;

alter table public.emprunts enable row level security;
create policy emprunts_select on public.emprunts for select to authenticated
  using (public.peut_tout_lire(association_id) or membre_id = public.mon_membre_id());
create policy emprunts_insert on public.emprunts for insert to authenticated with check (public.est_admin_de(association_id));
create policy emprunts_update on public.emprunts for update to authenticated
  using (public.est_admin_de(association_id)) with check (public.est_admin_de(association_id));
create policy emprunts_delete on public.emprunts for delete to authenticated using (public.est_admin_de(association_id));

create trigger trg_audit after insert or update or delete on public.emprunts
  for each row execute function public.journal_audit_trigger();

-- Recalcule « en cours / remboursé » d'un emprunt
create or replace function public.maj_statut_emprunt(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.emprunts e
     set statut = case when coalesce((select sum(o.montant) from public.operations o where o.emprunt_id = e.id and o.sens = 'entree'), 0) >= e.total_du
                       then 'rembourse' else 'en_cours' end
   where e.id = p_id
     and e.statut is distinct from case when coalesce((select sum(o.montant) from public.operations o where o.emprunt_id = e.id and o.sens = 'entree'), 0) >= e.total_du
                                        then 'rembourse' else 'en_cours' end;
end $$;

-- Création : contrôles
create or replace function public.emprunt_avant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_type text; v_actif boolean; v_solde bigint;
begin
  if tg_op = 'INSERT' then
    select type into v_type from public.caisses where id = new.caisse_id and association_id = new.association_id;
    if v_type = 'tontine' then
      raise exception 'On ne prête pas depuis la caisse de la tontine : choisissez une autre caisse.' using errcode = '23514';
    end if;
    select active into v_actif from public.membres where id = new.membre_id and association_id = new.association_id;
    if not coalesce(v_actif, false) then
      raise exception 'Cette membre est inactive : elle ne peut pas emprunter.' using errcode = '23514';
    end if;
    select coalesce(sum(case when sens = 'entree' then montant else -montant end), 0) into v_solde
      from public.operations where caisse_id = new.caisse_id;
    if new.montant > v_solde then
      raise exception 'Solde insuffisant dans cette caisse (disponible : % F).', v_solde using errcode = '23514';
    end if;
    if new.date_limite is null then
      new.date_limite := (new.date_decaissement + make_interval(months => new.duree_mois))::date;
    end if;
    new.statut := 'en_cours';
  else
    -- Après décaissement, on ne change plus qui, combien, d'où ni quand (on supprime et on recrée si besoin)
    if pg_trigger_depth() = 1 and (new.montant is distinct from old.montant or new.membre_id is distinct from old.membre_id
       or new.caisse_id is distinct from old.caisse_id or new.date_decaissement is distinct from old.date_decaissement) then
      raise exception 'Le montant, la membre, la caisse et la date de décaissement ne se modifient plus : supprimez l''emprunt (s''il n''a aucun remboursement) et recréez-le.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger trg_emprunt_avant before insert or update on public.emprunts
  for each row execute function public.emprunt_avant();

create or replace function public.emprunt_apres() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_nom text;
begin
  if tg_op = 'INSERT' then
    select nom into v_nom from public.membres where id = new.membre_id;
    insert into public.operations (association_id, date, caisse_id, sens, membre_id, libelle, montant, emprunt_id)
    values (new.association_id, new.date_decaissement, new.caisse_id, 'sortie', new.membre_id,
            'Emprunt – ' || coalesce(v_nom, ''), new.montant, new.id);
  elsif new.total_du is distinct from old.total_du then
    perform public.maj_statut_emprunt(new.id);
  end if;
  return null;
end $$;
create trigger trg_emprunt_apres after insert or update on public.emprunts
  for each row execute function public.emprunt_apres();

create or replace function public.emprunt_suppression() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.operations where emprunt_id = old.id and sens = 'entree') then
    raise exception 'Cet emprunt a déjà des remboursements : supprimez-les d''abord dans le journal.' using errcode = '23514';
  end if;
  delete from public.operations where emprunt_id = old.id and sens = 'sortie';  -- annule le décaissement (tracé dans l'audit)
  return old;
end $$;
create trigger trg_emprunt_suppression before delete on public.emprunts
  for each row execute function public.emprunt_suppression();

-- ---------- Contrôles sur les opérations liées à un emprunt ----------
create or replace function public.controler_remboursement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.emprunts; v_deja bigint;
begin
  if tg_op = 'UPDATE' and old.emprunt_id is distinct from new.emprunt_id and pg_trigger_depth() = 1 then
    raise exception 'Le rattachement à un emprunt ne se modifie pas.' using errcode = '23514';
  end if;
  if new.emprunt_id is null then return new; end if;

  if new.sens = 'sortie' then
    if pg_trigger_depth() = 1 then
      raise exception 'Un décaissement se crée depuis l''emprunt, pas depuis le journal.' using errcode = '23514';
    end if;
    return new;
  end if;

  select * into e from public.emprunts where id = new.emprunt_id and association_id = new.association_id;
  if not found then raise exception 'Emprunt introuvable.' using errcode = '23514'; end if;
  new.caisse_id := e.caisse_id;      -- les remboursements retournent toujours dans la caisse qui a prêté
  new.membre_id := e.membre_id;
  select coalesce(sum(montant), 0) into v_deja
    from public.operations where emprunt_id = e.id and sens = 'entree' and id is distinct from new.id;
  if new.montant > e.total_du - v_deja then
    raise exception 'Ce remboursement dépasse le reste à payer (% F).', e.total_du - v_deja using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_controler_remboursement before insert or update on public.operations
  for each row execute function public.controler_remboursement();

create or replace function public.operation_emprunt_apres() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.emprunt_id is not null and old.sens = 'entree' then
    perform public.maj_statut_emprunt(old.emprunt_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.emprunt_id is not null and new.sens = 'entree' then
    perform public.maj_statut_emprunt(new.emprunt_id);
  end if;
  return null;
end $$;
create trigger trg_operation_emprunt after insert or update or delete on public.operations
  for each row execute function public.operation_emprunt_apres();

-- Le décaissement ne se modifie pas à la main ; les opérations d'emprunt ne comptent pas comme épargne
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
    if old.emprunt_id is not null and old.sens = 'sortie' then
      raise exception 'Cette opération est le décaissement d''un emprunt : modifiez ou supprimez l''emprunt.' using errcode = '23514';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function public.controler_epargne() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_solde bigint;
begin
  if new.emprunt_id is null and new.sens = 'sortie'
     and exists (select 1 from public.caisses c where c.id = new.caisse_id and c.type = 'epargne') then
    if new.membre_id is null then
      raise exception 'Un retrait d''épargne doit être rattaché à une membre.' using errcode = '23514';
    end if;
    select coalesce(sum(case when sens = 'entree' then montant else -montant end), 0) into v_solde
      from public.operations
     where caisse_id = new.caisse_id and membre_id = new.membre_id and emprunt_id is null and id is distinct from new.id;
    if new.montant > v_solde then
      raise exception 'Solde d''épargne insuffisant (disponible : %).', v_solde using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- ============================================================
-- 3. Saisie de séance : lignes « caisse » OU « remboursement d'emprunt »
-- ============================================================
create or replace function public.enregistrer_versements_seance(
  p_assoc uuid, p_date date, p_lignes jsonb, p_tour uuid default null, p_montant_remis integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_seance uuid; v_nb int; v_nb2 int; v_total bigint;
begin
  if not public.est_admin_de(p_assoc) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if p_date is null then raise exception 'La date est obligatoire.' using errcode = '22023'; end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' then raise exception 'Lignes invalides.' using errcode = '22023'; end if;

  -- une ligne = une membre + soit une caisse, soit un emprunt à rembourser
  if exists (
    select 1 from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, montant integer)
    where l.montant is null or l.montant < 0 or l.membre_id is null or ((l.caisse_id is null) = (l.emprunt_id is null))
  ) then raise exception 'Une ligne de versement est invalide.' using errcode = '22023'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, montant integer)
    left join public.membres m on m.id = l.membre_id and m.association_id = p_assoc and m.active
    left join public.caisses c on c.id = l.caisse_id and c.association_id = p_assoc and c.active
    left join public.emprunts e on e.id = l.emprunt_id and e.association_id = p_assoc and e.membre_id = l.membre_id and e.statut = 'en_cours'
    where l.montant > 0 and (m.id is null or (l.caisse_id is not null and c.id is null) or (l.emprunt_id is not null and e.id is null))
  ) then raise exception 'Une membre, une caisse ou un emprunt est introuvable, inactif ou déjà remboursé.' using errcode = '22023'; end if;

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
  from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, montant integer)
  where l.montant > 0 and l.caisse_id is not null;
  get diagnostics v_nb = row_count;

  -- remboursements : le déclencheur impose la caisse prêteuse et refuse de dépasser le reste dû
  insert into public.operations (association_id, date, caisse_id, sens, membre_id, libelle, montant, seance_id, emprunt_id)
  select p_assoc, p_date, e.caisse_id, 'entree', l.membre_id, 'Remboursement emprunt', l.montant, v_seance, e.id
  from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, montant integer)
  join public.emprunts e on e.id = l.emprunt_id
  where l.montant > 0;
  get diagnostics v_nb2 = row_count;

  select coalesce(sum(montant), 0) into v_total from public.operations where seance_id = v_seance and sens = 'entree';

  if p_tour is not null then
    update public.tours
       set statut = 'servie', date_remise = p_date, montant_remis = coalesce(p_montant_remis, 0)
     where id = p_tour and association_id = p_assoc and statut = 'a_venir';
    if not found then raise exception 'Ce tour a déjà été servi ou n''existe pas.' using errcode = '23514'; end if;
  end if;

  return jsonb_build_object('seance_id', v_seance, 'operations', v_nb + v_nb2, 'total', v_total);
end $$;

-- ============================================================
-- 4. Agrégats : épargne avec intérêts, suivi des emprunts
-- ============================================================
-- Intérêts d'épargne estimés à ce jour : intérêts simples, au prorata des jours, sur le solde de chaque dépôt
-- (taux annuel de l'association). Ils ne sont PAS versés automatiquement : c'est une information.
create or replace function public.interets_epargne(p_assoc uuid, p_membre uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select round(coalesce(sum(case when o.sens = 'entree' then o.montant else -o.montant end
                            * greatest(current_date - o.date, 0)), 0)::numeric * a.taux_epargne / 100 / 365)::bigint
  from public.associations a
  left join public.operations o on o.association_id = a.id and o.membre_id = p_membre and o.emprunt_id is null
       and exists (select 1 from public.caisses c where c.id = o.caisse_id and c.type = 'epargne')
  where a.id = p_assoc
  group by a.taux_epargne
$$;

drop function public.epargne_membres(uuid, uuid);
create function public.epargne_membres(p_assoc uuid, p_caisse uuid)
returns table (membre_id uuid, nom text, verse bigint, retire bigint, solde bigint, interets bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.peut_tout_lire(p_assoc) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  return query
  select m.id, m.nom,
    coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0)::bigint,
    coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0)::bigint,
    (coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0) - coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0))::bigint,
    round(coalesce(sum(case when o.sens = 'entree' then o.montant else -o.montant end * greatest(current_date - o.date, 0)), 0)::numeric
          * (select a.taux_epargne from public.associations a where a.id = p_assoc) / 100 / 365)::bigint
  from public.membres m
  left join public.operations o on o.membre_id = m.id and o.caisse_id = p_caisse and o.emprunt_id is null
  where m.association_id = p_assoc and (m.active or o.id is not null)
  group by m.id, m.nom
  order by m.nom;
end $$;

-- Synthèse d'épargne d'une membre (toutes caisses d'épargne) : pour sa fiche
create or replace function public.synthese_epargne(p_assoc uuid, p_membre uuid)
returns table (taux numeric, verse bigint, retire bigint, solde bigint, interets bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.peut_tout_lire(p_assoc) or coalesce(p_membre = public.mon_membre_id() and public.est_membre_de(p_assoc), false)) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
  select a.taux_epargne,
    coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0)::bigint,
    coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0)::bigint,
    (coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0) - coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0))::bigint,
    public.interets_epargne(p_assoc, p_membre)
  from public.associations a
  left join public.operations o on o.association_id = a.id and o.membre_id = p_membre and o.emprunt_id is null
       and exists (select 1 from public.caisses c where c.id = o.caisse_id and c.type = 'epargne')
  where a.id = p_assoc
  group by a.taux_epargne;
end $$;

create or replace function public.suivi_emprunts(p_assoc uuid, p_membre uuid default null)
returns table (
  id uuid, membre_id uuid, nom text, caisse_id uuid, caisse_nom text, montant integer, taux numeric, unite_taux text,
  duree_mois integer, date_decaissement date, date_limite date, total_du integer, rembourse bigint, reste bigint,
  statut text, en_retard boolean, jours_restants integer, notes text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.peut_tout_lire(p_assoc) or coalesce(p_membre = public.mon_membre_id() and public.est_membre_de(p_assoc), false)) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
  select e.id, e.membre_id, m.nom, e.caisse_id, c.nom, e.montant, e.taux, e.unite_taux, e.duree_mois, e.date_decaissement,
         e.date_limite, e.total_du,
         coalesce(r.s, 0)::bigint,
         greatest(e.total_du - coalesce(r.s, 0), 0)::bigint,
         e.statut,
         (e.statut = 'en_cours' and e.date_limite < current_date),
         (e.date_limite - current_date),
         e.notes
  from public.emprunts e
  join public.membres m on m.id = e.membre_id
  join public.caisses c on c.id = e.caisse_id
  left join lateral (select sum(o.montant) s from public.operations o where o.emprunt_id = e.id and o.sens = 'entree') r on true
  where e.association_id = p_assoc and (p_membre is null or e.membre_id = p_membre)
  order by (e.statut = 'en_cours') desc, e.date_limite;
end $$;

-- Résumé des membres : l'épargne exclut les mouvements d'emprunt ; on ajoute le reste à rembourser
drop function public.resume_membres(uuid);
create function public.resume_membres(p_assoc uuid)
returns table (membre_id uuid, rang integer, cotise_annee bigint, epargne_solde bigint, emprunt_reste bigint, code_defini boolean, code_bloque boolean)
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
      join public.caisses c on c.id = o.caisse_id and c.type = 'epargne' where o.membre_id = m.id and o.emprunt_id is null)::bigint,
    (select coalesce(sum(greatest(e.total_du - coalesce((select sum(o.montant) from public.operations o where o.emprunt_id = e.id and o.sens = 'entree'), 0), 0)), 0)
       from public.emprunts e where e.membre_id = m.id and e.statut = 'en_cours')::bigint,
    case when v_admin then s.pin_hash is not null end,
    case when v_admin then (s.pin_bloque_jusqua is not null and s.pin_bloque_jusqua > now()) end
  from public.membres m
  left join public.membre_secrets s on s.membre_id = m.id
  where m.association_id = p_assoc;
end $$;

-- ============================================================
-- Privilèges (voir 0005 : tout est fermé par défaut)
-- ============================================================
revoke all on public.emprunts from anon;
revoke truncate, references, trigger on public.emprunts from authenticated;

revoke execute on function
  public.inscriptions_devenues_gratuites(), public.maj_statut_emprunt(uuid), public.emprunt_avant(), public.emprunt_apres(),
  public.emprunt_suppression(), public.controler_remboursement(), public.operation_emprunt_apres(),
  public.interets_epargne(uuid, uuid), public.epargne_membres(uuid, uuid), public.synthese_epargne(uuid, uuid),
  public.suivi_emprunts(uuid, uuid), public.resume_membres(uuid),
  public.enregistrer_versements_seance(uuid, date, jsonb, uuid, integer),
  public.traiter_inscription(), public.proteger_operations_liees(), public.controler_epargne()
  from public, anon, authenticated;
grant execute on function
  public.epargne_membres(uuid, uuid), public.synthese_epargne(uuid, uuid), public.suivi_emprunts(uuid, uuid),
  public.resume_membres(uuid), public.enregistrer_versements_seance(uuid, date, jsonb, uuid, integer)
  to authenticated;
grant execute on function
  public.inscriptions_devenues_gratuites(), public.maj_statut_emprunt(uuid), public.emprunt_avant(), public.emprunt_apres(),
  public.emprunt_suppression(), public.controler_remboursement(), public.operation_emprunt_apres(),
  public.interets_epargne(uuid, uuid), public.traiter_inscription(), public.proteger_operations_liees(), public.controler_epargne()
  to service_role;
