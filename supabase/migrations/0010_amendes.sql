-- ============================================================
-- 0010 — Amendes : types d'amende nommés (retard, manquement…), amendes infligées, paiements
--
-- • types_amende : le barème de l'association. Chaque type a un nom, un montant habituel (0 = libre)
--   et la caisse où l'argent est versé. Un type déjà utilisé se désactive, il ne se supprime pas.
-- • amendes      : une amende = une membre + un type + un montant + une date (+ un motif libre).
--   Elle peut être payée tout de suite, plus tard, ou en plusieurs fois.
-- • Les paiements sont des ENTRÉES du journal rattachées à l'amende (operations.amende_id), comme les
--   remboursements d'emprunt : la caisse et la membre sont imposées, on ne peut pas payer plus que le
--   reste dû, et l'état (à payer / payée) se recalcule tout seul.
-- • Une amende peut être annulée (pardon) tant qu'aucun paiement n'a été reçu ; elle reste visible.
-- ============================================================

-- ---------- Types d'amende ----------
create table public.types_amende (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  nom text not null check (length(trim(nom)) > 0),
  montant_defaut integer not null default 0 check (montant_defaut >= 0),   -- 0 = montant libre, saisi à chaque amende
  caisse_id uuid not null,                                                 -- caisse qui reçoit les paiements
  ordre integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id),
  foreign key (caisse_id, association_id) references public.caisses(id, association_id)
);
create unique index types_amende_nom_unique on public.types_amende (association_id, lower(trim(nom)));
create index on public.types_amende (association_id);
create trigger trg_touch before update on public.types_amende for each row execute function public.touch_updated_at();

-- ---------- Amendes ----------
create table public.amendes (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  membre_id uuid not null,
  type_id uuid not null,
  caisse_id uuid not null,                          -- copiée du type à la création : elle ne bouge plus
  date date not null default current_date,
  montant integer not null check (montant > 0),
  motif text,
  statut text not null default 'a_payer' check (statut in ('a_payer', 'payee', 'annulee')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id),
  foreign key (membre_id, association_id) references public.membres(id, association_id),
  foreign key (type_id, association_id) references public.types_amende(id, association_id),
  foreign key (caisse_id, association_id) references public.caisses(id, association_id)
);
create index on public.amendes (association_id, membre_id);
create index on public.amendes (association_id, statut);
create trigger trg_touch before update on public.amendes for each row execute function public.touch_updated_at();

-- Les paiements sont des opérations rattachées à l'amende
alter table public.operations add column amende_id uuid;
alter table public.operations
  add foreign key (amende_id, association_id) references public.amendes(id, association_id);
create index on public.operations (amende_id) where amende_id is not null;

-- ---------- RLS ----------
alter table public.types_amende enable row level security;
create policy types_amende_select on public.types_amende for select to authenticated
  using (coalesce(public.peut_tout_lire(association_id), false));
create policy types_amende_insert on public.types_amende for insert to authenticated
  with check (coalesce(public.est_admin_de(association_id), false));
create policy types_amende_update on public.types_amende for update to authenticated
  using (coalesce(public.est_admin_de(association_id), false)) with check (coalesce(public.est_admin_de(association_id), false));
create policy types_amende_delete on public.types_amende for delete to authenticated
  using (coalesce(public.est_admin_de(association_id), false));

alter table public.amendes enable row level security;
-- Le responsable et le bureau voient tout ; une membre ne voit que ses propres amendes.
create policy amendes_select on public.amendes for select to authenticated
  using (coalesce(public.peut_tout_lire(association_id), false) or coalesce(membre_id = public.mon_membre_id(), false));
create policy amendes_insert on public.amendes for insert to authenticated
  with check (coalesce(public.est_admin_de(association_id), false));
create policy amendes_update on public.amendes for update to authenticated
  using (coalesce(public.est_admin_de(association_id), false)) with check (coalesce(public.est_admin_de(association_id), false));
create policy amendes_delete on public.amendes for delete to authenticated
  using (coalesce(public.est_admin_de(association_id), false));

create trigger trg_audit after insert or update or delete on public.types_amende
  for each row execute function public.journal_audit_trigger();
create trigger trg_audit after insert or update or delete on public.amendes
  for each row execute function public.journal_audit_trigger();

-- ---------- Contrôles : types ----------
create or replace function public.type_amende_avant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_type text;
begin
  new.nom := trim(new.nom);
  if new.nom = '' then raise exception 'Donnez un nom à ce type d''amende.' using errcode = '23514'; end if;
  if exists (select 1 from public.types_amende
              where association_id = new.association_id and lower(trim(nom)) = lower(new.nom) and id is distinct from new.id) then
    raise exception 'Un type d''amende « % » existe déjà.', new.nom using errcode = '23514';
  end if;
  if tg_op = 'INSERT' or new.caisse_id is distinct from old.caisse_id then
    select type into v_type from public.caisses where id = new.caisse_id and association_id = new.association_id;
    if v_type is distinct from 'simple' then
      raise exception 'Les amendes sont versées dans une caisse simple (ni la tontine, ni l''épargne individuelle).' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger trg_type_amende_avant before insert or update on public.types_amende
  for each row execute function public.type_amende_avant();

create or replace function public.type_amende_suppression() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.amendes where type_id = old.id) then
    raise exception 'Ce type d''amende a déjà servi : désactivez-le plutôt, il reste visible dans l''historique.' using errcode = '23514';
  end if;
  return old;
end $$;
create trigger trg_type_amende_suppression before delete on public.types_amende
  for each row execute function public.type_amende_suppression();

-- ---------- Contrôles : amendes ----------
create or replace function public.amende_avant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.types_amende; v_actif boolean; v_type_caisse text; v_actif_caisse boolean; v_paye bigint;
begin
  if tg_op = 'INSERT' then
    select * into t from public.types_amende where id = new.type_id and association_id = new.association_id;
    if not found then raise exception 'Type d''amende introuvable.' using errcode = '23514'; end if;
    if not t.active then raise exception 'Le type « % » est désactivé : choisissez-en un autre.', t.nom using errcode = '23514'; end if;
    select active into v_actif from public.membres where id = new.membre_id and association_id = new.association_id;
    if not coalesce(v_actif, false) then
      raise exception 'Cette membre est introuvable ou inactive : on ne peut pas lui infliger d''amende.' using errcode = '23514';
    end if;
    new.caisse_id := coalesce(new.caisse_id, t.caisse_id);
    select type, active into v_type_caisse, v_actif_caisse from public.caisses where id = new.caisse_id and association_id = new.association_id;
    if v_type_caisse is distinct from 'simple' then
      raise exception 'Les amendes sont versées dans une caisse simple (ni la tontine, ni l''épargne individuelle).' using errcode = '23514';
    end if;
    if not coalesce(v_actif_caisse, false) then
      raise exception 'La caisse de ce type d''amende est désactivée : choisissez une autre caisse dans le type.' using errcode = '23514';
    end if;
    new.montant := coalesce(new.montant, nullif(t.montant_defaut, 0));
    if new.montant is null or new.montant <= 0 then
      raise exception 'Indiquez le montant de l''amende.' using errcode = '23514';
    end if;
    new.statut := 'a_payer';
  else
    if pg_trigger_depth() = 1 and (new.membre_id is distinct from old.membre_id or new.caisse_id is distinct from old.caisse_id) then
      raise exception 'La membre et la caisse d''une amende ne se modifient plus : supprimez l''amende (si elle n''a aucun paiement) et recréez-la.' using errcode = '23514';
    end if;
    select coalesce(sum(montant), 0) into v_paye from public.operations where amende_id = new.id and sens = 'entree';
    if new.statut = 'annulee' then
      if v_paye > 0 then
        raise exception 'Cette amende a déjà reçu des paiements : supprimez-les d''abord dans le journal pour pouvoir l''annuler.' using errcode = '23514';
      end if;
    else
      if new.montant < v_paye then
        raise exception 'Le montant ne peut pas être inférieur à ce qui est déjà payé (% F).', v_paye using errcode = '23514';
      end if;
      new.statut := case when v_paye >= new.montant then 'payee' else 'a_payer' end;
    end if;
  end if;
  return new;
end $$;
create trigger trg_amende_avant before insert or update on public.amendes
  for each row execute function public.amende_avant();

create or replace function public.amende_suppression() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.operations where amende_id = old.id) then
    raise exception 'Cette amende a déjà des paiements : supprimez-les d''abord dans le journal.' using errcode = '23514';
  end if;
  return old;
end $$;
create trigger trg_amende_suppression before delete on public.amendes
  for each row execute function public.amende_suppression();

-- Recalcule « à payer / payée » d'une amende (une amende annulée reste annulée)
create or replace function public.maj_statut_amende(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.amendes a
     set statut = case when coalesce((select sum(o.montant) from public.operations o where o.amende_id = a.id and o.sens = 'entree'), 0) >= a.montant
                       then 'payee' else 'a_payer' end
   where a.id = p_id and a.statut <> 'annulee'
     and a.statut is distinct from case when coalesce((select sum(o.montant) from public.operations o where o.amende_id = a.id and o.sens = 'entree'), 0) >= a.montant
                                        then 'payee' else 'a_payer' end;
end $$;

-- ---------- Contrôles : paiements (opérations rattachées à une amende) ----------
create or replace function public.controler_paiement_amende() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a public.amendes; v_deja bigint; v_nom text;
begin
  if tg_op = 'UPDATE' and old.amende_id is distinct from new.amende_id and pg_trigger_depth() = 1 then
    raise exception 'Le rattachement à une amende ne se modifie pas.' using errcode = '23514';
  end if;
  if new.amende_id is null then return new; end if;
  if new.sens = 'sortie' then
    raise exception 'Une amende ne se rembourse pas par une sortie : supprimez le paiement concerné.' using errcode = '23514';
  end if;
  select * into a from public.amendes where id = new.amende_id and association_id = new.association_id;
  if not found then raise exception 'Amende introuvable.' using errcode = '23514'; end if;
  if a.statut = 'annulee' then raise exception 'Cette amende est annulée : elle n''accepte plus de paiement.' using errcode = '23514'; end if;
  new.caisse_id := a.caisse_id;      -- le paiement va toujours dans la caisse de l'amende, au nom de la membre fautive
  new.membre_id := a.membre_id;
  if tg_op = 'INSERT' and coalesce(trim(new.libelle), '') = '' then
    select nom into v_nom from public.types_amende where id = a.type_id;
    new.libelle := 'Amende – ' || coalesce(v_nom, '');
  end if;
  select coalesce(sum(montant), 0) into v_deja
    from public.operations where amende_id = a.id and sens = 'entree' and id is distinct from new.id;
  if new.montant > a.montant - v_deja then
    raise exception 'Ce paiement dépasse le reste à payer (% F).', a.montant - v_deja using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_controler_paiement_amende before insert or update on public.operations
  for each row execute function public.controler_paiement_amende();

create or replace function public.operation_amende_apres() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.amende_id is not null then perform public.maj_statut_amende(old.amende_id); end if;
  if tg_op in ('INSERT', 'UPDATE') and new.amende_id is not null then perform public.maj_statut_amende(new.amende_id); end if;
  return null;
end $$;
create trigger trg_operation_amende after insert or update or delete on public.operations
  for each row execute function public.operation_amende_apres();

-- ---------- Infliger une amende (éventuellement payée sur-le-champ), en une seule transaction ----------
create or replace function public.enregistrer_amende(
  p_assoc uuid, p_membre uuid, p_type uuid, p_date date default null, p_montant integer default null,
  p_motif text default null, p_payee boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.amendes;
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if p_membre is null or p_type is null then
    raise exception 'Choisissez la membre et le type d''amende.' using errcode = '22023';
  end if;
  insert into public.amendes (association_id, membre_id, type_id, date, montant, motif)
  values (p_assoc, p_membre, p_type, coalesce(p_date, current_date), p_montant, nullif(trim(p_motif), ''))
  returning * into a;
  if coalesce(p_payee, false) then
    insert into public.operations (association_id, date, caisse_id, sens, membre_id, montant, amende_id)
    values (p_assoc, a.date, a.caisse_id, 'entree', a.membre_id, a.montant, a.id);
  end if;
  return jsonb_build_object('id', a.id, 'montant', a.montant, 'payee', coalesce(p_payee, false));
end $$;

-- ---------- Suivi des amendes (responsable et bureau : toutes ; une membre : les siennes) ----------
create or replace function public.suivi_amendes(p_assoc uuid, p_membre uuid default null)
returns table (
  id uuid, membre_id uuid, nom text, type_id uuid, type_nom text, caisse_id uuid, caisse_nom text,
  date date, montant integer, motif text, paye bigint, reste bigint, statut text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(public.peut_tout_lire(p_assoc), false)
          or coalesce(p_membre = public.mon_membre_id() and public.est_membre_de(p_assoc), false)) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
  select a.id, a.membre_id, m.nom, a.type_id, t.nom, a.caisse_id, c.nom, a.date, a.montant, a.motif,
         coalesce(r.s, 0)::bigint,
         case when a.statut = 'annulee' then 0::bigint else greatest(a.montant - coalesce(r.s, 0), 0)::bigint end,
         a.statut
  from public.amendes a
  join public.membres m on m.id = a.membre_id
  join public.types_amende t on t.id = a.type_id
  join public.caisses c on c.id = a.caisse_id
  left join lateral (select sum(o.montant) s from public.operations o where o.amende_id = a.id and o.sens = 'entree') r on true
  where a.association_id = p_assoc and (p_membre is null or a.membre_id = p_membre)
  order by (a.statut = 'a_payer') desc, a.date desc, a.created_at desc;
end $$;

-- ============================================================
-- Saisie de séance : lignes « caisse », « remboursement d'emprunt », « paiement d'une amende »
-- ou « nouvelle amende payée sur-le-champ » (une et une seule des quatre clés par ligne)
-- ============================================================
create or replace function public.enregistrer_versements_seance(
  p_assoc uuid, p_date date, p_lignes jsonb, p_tour uuid default null, p_montant_remis integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_seance uuid; v_nb int; v_nb2 int; v_nb3 int; v_nb4 int := 0; v_total bigint; rec record; a public.amendes;
begin
  if not public.est_admin_de(p_assoc) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if p_date is null then raise exception 'La date est obligatoire.' using errcode = '22023'; end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' then raise exception 'Lignes invalides.' using errcode = '22023'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, amende_id uuid, type_amende_id uuid, montant integer, motif text)
    where l.montant is null or l.montant < 0 or l.membre_id is null
       or ((l.caisse_id is not null)::int + (l.emprunt_id is not null)::int + (l.amende_id is not null)::int + (l.type_amende_id is not null)::int) <> 1
  ) then raise exception 'Une ligne de versement est invalide.' using errcode = '22023'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, amende_id uuid, type_amende_id uuid, montant integer, motif text)
    left join public.membres m on m.id = l.membre_id and m.association_id = p_assoc and m.active
    left join public.caisses c on c.id = l.caisse_id and c.association_id = p_assoc and c.active
    left join public.emprunts e on e.id = l.emprunt_id and e.association_id = p_assoc and e.membre_id = l.membre_id and e.statut = 'en_cours'
    left join public.amendes am on am.id = l.amende_id and am.association_id = p_assoc and am.membre_id = l.membre_id and am.statut = 'a_payer'
    left join public.types_amende ta on ta.id = l.type_amende_id and ta.association_id = p_assoc and ta.active
    where l.montant > 0 and (m.id is null
      or (l.caisse_id is not null and c.id is null)
      or (l.emprunt_id is not null and e.id is null)
      or (l.amende_id is not null and am.id is null)
      or (l.type_amende_id is not null and ta.id is null))
  ) then raise exception 'Une membre, une caisse, un emprunt, une amende ou un type d''amende est introuvable, inactif ou déjà réglé.' using errcode = '22023'; end if;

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
  from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, amende_id uuid, type_amende_id uuid, montant integer, motif text)
  where l.montant > 0 and l.caisse_id is not null;
  get diagnostics v_nb = row_count;

  insert into public.operations (association_id, date, caisse_id, sens, membre_id, libelle, montant, seance_id, emprunt_id)
  select p_assoc, p_date, e.caisse_id, 'entree', l.membre_id, 'Remboursement emprunt', l.montant, v_seance, e.id
  from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, amende_id uuid, type_amende_id uuid, montant integer, motif text)
  join public.emprunts e on e.id = l.emprunt_id
  where l.montant > 0;
  get diagnostics v_nb2 = row_count;

  -- paiements d'amendes déjà infligées : le déclencheur impose la caisse et refuse de dépasser le reste dû
  insert into public.operations (association_id, date, caisse_id, sens, membre_id, montant, seance_id, amende_id)
  select p_assoc, p_date, am.caisse_id, 'entree', l.membre_id, l.montant, v_seance, am.id
  from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, amende_id uuid, type_amende_id uuid, montant integer, motif text)
  join public.amendes am on am.id = l.amende_id
  where l.montant > 0;
  get diagnostics v_nb3 = row_count;

  -- nouvelles amendes, payées sur-le-champ
  for rec in
    select l.membre_id, l.type_amende_id, l.montant, l.motif
    from jsonb_to_recordset(p_lignes) as l(membre_id uuid, caisse_id uuid, emprunt_id uuid, amende_id uuid, type_amende_id uuid, montant integer, motif text)
    where l.montant > 0 and l.type_amende_id is not null
  loop
    insert into public.amendes (association_id, membre_id, type_id, date, montant, motif)
    values (p_assoc, rec.membre_id, rec.type_amende_id, p_date, rec.montant, nullif(trim(rec.motif), ''))
    returning * into a;
    insert into public.operations (association_id, date, caisse_id, sens, membre_id, montant, seance_id, amende_id)
    values (p_assoc, p_date, a.caisse_id, 'entree', a.membre_id, a.montant, v_seance, a.id);
    v_nb4 := v_nb4 + 1;
  end loop;

  select coalesce(sum(montant), 0) into v_total from public.operations where seance_id = v_seance and sens = 'entree';

  if p_tour is not null then
    update public.tours
       set statut = 'servie', date_remise = p_date, montant_remis = coalesce(p_montant_remis, 0)
     where id = p_tour and association_id = p_assoc and statut = 'a_venir';
    if not found then raise exception 'Ce tour a déjà été servi ou n''existe pas.' using errcode = '23514'; end if;
  end if;

  return jsonb_build_object('seance_id', v_seance, 'operations', v_nb + v_nb2 + v_nb3 + v_nb4, 'total', v_total);
end $$;

-- ============================================================
-- Nouvelles associations : une caisse « Amendes » et deux types de départ (modifiables)
-- ============================================================
create or replace function public.creer_association(
  p_nom text, p_slug text, p_sous_titre text default null,
  p_ville text default null, p_pays text default null, p_devise text default 'FCFA'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_amendes uuid;
begin
  if auth.uid() is null or public.jwt_est_membre() then
    raise exception 'Connexion administrateur requise' using errcode = '42501';
  end if;
  if lower(p_slug) in ('a','admin','api','app','login','super','plateforme','assets','static') then
    raise exception 'Ce lien est réservé' using errcode = '23514';
  end if;
  if (select count(*) from public.association_admins where user_id = auth.uid() and role = 'admin') >= 3 then
    raise exception 'Limite de 3 associations par compte atteinte' using errcode = '23514';
  end if;

  insert into public.associations (nom, slug, sous_titre, ville, pays, devise, qualites, roles_bureau)
  values (trim(p_nom), lower(trim(p_slug)), p_sous_titre, p_ville, p_pays, coalesce(p_devise, 'FCFA'),
          '["Native","Épouse","Sympathisante"]'::jsonb,
          '["Présidente","Vice-présidente","Secrétaire","Trésorière","Commissaire aux comptes"]'::jsonb)
  returning id into v_id;

  insert into public.association_admins (association_id, user_id, role) values (v_id, auth.uid(), 'admin');
  insert into public.abonnements (association_id) values (v_id);

  insert into public.caisses (association_id, nom, type, couleur, ordre) values
    (v_id, 'Cotisation',            'tontine', '#1f5a3a', 1),
    (v_id, 'Caisse secours',        'simple',  '#b5483a', 2),
    (v_id, 'Caisse développement',  'simple',  '#2f7d5b', 3),
    (v_id, 'Caisse épargne',        'epargne', '#c8892b', 4),
    (v_id, 'Inscriptions',          'simple',  '#6b7f3a', 5);
  insert into public.caisses (association_id, nom, type, couleur, ordre)
  values (v_id, 'Amendes', 'simple', '#8a4f7d', 6) returning id into v_amendes;
  insert into public.types_amende (association_id, nom, caisse_id, ordre) values
    (v_id, 'Retard',      v_amendes, 1),
    (v_id, 'Manquement',  v_amendes, 2);
  return v_id;
end $$;

-- Associations déjà créées : même point de départ (sans rien toucher à ce qui existe)
do $$
declare a record; v_c uuid;
begin
  for a in select id from public.associations loop
    select id into v_c from public.caisses where association_id = a.id and lower(trim(nom)) = 'amendes' and type = 'simple' limit 1;
    if v_c is null then
      insert into public.caisses (association_id, nom, type, couleur, ordre)
      values (a.id, 'Amendes', 'simple', '#8a4f7d', coalesce((select max(ordre) from public.caisses where association_id = a.id), 0) + 1)
      returning id into v_c;
    end if;
    insert into public.types_amende (association_id, nom, caisse_id, ordre) values
      (a.id, 'Retard', v_c, 1), (a.id, 'Manquement', v_c, 2)
    on conflict do nothing;
  end loop;
end $$;

-- ============================================================
-- Sauvegarde et restauration : les amendes en font partie
-- (une ancienne sauvegarde, sans amendes, reste restaurable : ces deux listes sont alors considérées vides)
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
  foreach t in array array['caisses','membres','inscriptions','seances','emprunts','types_amende','amendes','operations','tours','presences','activites','projets','demarches'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), ''[]''::jsonb) from public.%I x where x.association_id = $1', t)
      into lignes using p_assoc;
    v := v || jsonb_build_object(t, lignes);
  end loop;
  return v;
end $$;

create or replace function public.restaurer_sauvegarde(p_assoc uuid, p_sauvegarde jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text; n jsonb := '{}'::jsonb; c integer; a public.associations;
  tables_pilotees text[] := array['associations','caisses','membres','inscriptions','seances','emprunts','types_amende','amendes','operations','tours','presences','activites','projets','demarches','membre_secrets'];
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
  foreach t in array array['types_amende','amendes'] loop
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
  delete from public.operations where association_id = p_assoc;
  delete from public.emprunts where association_id = p_assoc;
  delete from public.amendes where association_id = p_assoc;
  delete from public.types_amende where association_id = p_assoc;
  delete from public.inscriptions where association_id = p_assoc;
  delete from public.seances where association_id = p_assoc;
  delete from public.membres where association_id = p_assoc;
  delete from public.caisses where association_id = p_assoc;
  delete from public.activites where association_id = p_assoc;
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
    frequence_seances = coalesce(a.frequence_seances, frequence_seances), lieu_habituel = a.lieu_habituel,
    qualites = coalesce(a.qualites, qualites), roles_bureau = coalesce(a.roles_bureau, roles_bureau), options = coalesce(a.options, options)
  where id = p_assoc;

  c := public._copier_table('caisses', p_assoc, p_sauvegarde -> 'caisses');       n := n || jsonb_build_object('caisses', c);
  c := public._copier_table('membres', p_assoc, p_sauvegarde -> 'membres');       n := n || jsonb_build_object('membres', c);
  c := public._copier_table('inscriptions', p_assoc, p_sauvegarde -> 'inscriptions', 'operation_id'); n := n || jsonb_build_object('inscriptions', c);
  c := public._copier_table('seances', p_assoc, p_sauvegarde -> 'seances');       n := n || jsonb_build_object('seances', c);
  c := public._copier_table('emprunts', p_assoc, p_sauvegarde -> 'emprunts');     n := n || jsonb_build_object('emprunts', c);
  c := public._copier_table('types_amende', p_assoc, p_sauvegarde -> 'types_amende'); n := n || jsonb_build_object('types_amende', c);
  c := public._copier_table('amendes', p_assoc, p_sauvegarde -> 'amendes');       n := n || jsonb_build_object('amendes', c);
  c := public._copier_table('operations', p_assoc, p_sauvegarde -> 'operations'); n := n || jsonb_build_object('operations', c);
  c := public._copier_table('tours', p_assoc, p_sauvegarde -> 'tours');           n := n || jsonb_build_object('tours', c);
  c := public._copier_table('presences', p_assoc, p_sauvegarde -> 'presences');   n := n || jsonb_build_object('presences', c);
  c := public._copier_table('activites', p_assoc, p_sauvegarde -> 'activites');   n := n || jsonb_build_object('activites', c);
  c := public._copier_table('projets', p_assoc, p_sauvegarde -> 'projets');       n := n || jsonb_build_object('projets', c);
  c := public._copier_table('demarches', p_assoc, p_sauvegarde -> 'demarches');   n := n || jsonb_build_object('demarches', c);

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

-- ============================================================
-- Privilèges (voir 0005 : tout est fermé par défaut)
-- ============================================================
revoke all on public.types_amende from anon;
revoke all on public.amendes from anon;
revoke truncate, references, trigger on public.types_amende, public.amendes from authenticated;

revoke execute on function
  public.type_amende_avant(), public.type_amende_suppression(), public.amende_avant(), public.amende_suppression(),
  public.maj_statut_amende(uuid), public.controler_paiement_amende(), public.operation_amende_apres(),
  public.enregistrer_amende(uuid, uuid, uuid, date, integer, text, boolean), public.suivi_amendes(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.enregistrer_amende(uuid, uuid, uuid, date, integer, text, boolean), public.suivi_amendes(uuid, uuid) to authenticated;
grant execute on function
  public.type_amende_avant(), public.type_amende_suppression(), public.amende_avant(), public.amende_suppression(),
  public.maj_statut_amende(uuid), public.controler_paiement_amende(), public.operation_amende_apres()
  to service_role;
