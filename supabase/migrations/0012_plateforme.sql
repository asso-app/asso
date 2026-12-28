-- ============================================================
-- 0012 — Étape 6 : espace plateforme (super-admin), co-admins, abonnements
--
--  • Abonnements : formule gratuite (30 membres actifs) ou payante (illimité ou plafond fixé),
--    limite appliquée par la base, quel que soit le client.
--  • Super-admin : liste enrichie (contact, formule, effectifs), définition de l'abonnement,
--    toujours AUCUN accès aux données financières ni aux fiches des membres.
--  • Co-admins : liste de l'équipe et ajout par e-mail (réservés à l'admin principal).
--  • Espace suspendu : l'admin le sait (au lieu de retomber sur l'assistant de création).
-- ============================================================

-- ---------- Formule en vigueur ----------
-- Dernier abonnement enregistré. Payant seulement s'il est actif et non échu ; sinon on retombe sur la gratuite.
create or replace function public.limites_association(p_assoc uuid)
returns table (formule text, statut text, max_membres integer, fin date, nb_membres bigint, nb_co_admins bigint, co_admins_max integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.abonnements;
  v_payant boolean;
begin
  if not (coalesce(public.est_admin_de(p_assoc), false) or coalesce(public.est_bureau_de(p_assoc), false)
          or coalesce(public.est_super_admin(), false)) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  select * into v from public.abonnements a where a.association_id = p_assoc order by a.created_at desc, a.id limit 1;
  v_payant := v.formule = 'payante' and v.statut = 'actif' and (v.fin is null or v.fin >= current_date);
  return query select
    case when v_payant then 'payante' else 'gratuite' end,
    case when v.id is null then 'actif' when v_payant or v.formule = 'gratuite' then v.statut else 'expire' end,
    case when v_payant then v.max_membres else coalesce(case when v.formule = 'gratuite' and v.statut = 'actif' then v.max_membres end, 30) end,
    v.fin,
    (select count(*) from public.membres m where m.association_id = p_assoc and m.active),
    (select count(*) from public.association_admins aa where aa.association_id = p_assoc and aa.role = 'co_admin'),
    2;
end $$;

-- ---------- Plafond de membres actifs ----------
create or replace function public.limiter_membres() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max integer;
  v_formule text;
  v_nb bigint;
begin
  if not new.active then return new; end if;
  if tg_op = 'UPDATE' and old.active and old.association_id = new.association_id then return new; end if;
  select l.max_membres, l.formule into v_max, v_formule from public.limites_association_interne(new.association_id) l;
  if v_max is null then return new; end if;
  select count(*) into v_nb from public.membres m
   where m.association_id = new.association_id and m.active and m.id is distinct from new.id;
  if v_nb >= v_max then
    raise exception 'La formule % est limitée à % membres actives : cette association en compte déjà %. Désactivez une membre ou passez à la formule payante.',
      v_formule, v_max, v_nb using errcode = '23514';
  end if;
  return new;
end $$;

-- Même calcul que limites_association, sans contrôle d'identité (usage interne des déclencheurs)
create or replace function public.limites_association_interne(p_assoc uuid)
returns table (formule text, max_membres integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.abonnements;
  v_payant boolean;
begin
  select * into v from public.abonnements a where a.association_id = p_assoc order by a.created_at desc, a.id limit 1;
  v_payant := v.formule = 'payante' and v.statut = 'actif' and (v.fin is null or v.fin >= current_date);
  return query select
    case when v_payant then 'payante' else 'gratuite' end,
    case when v_payant then v.max_membres else coalesce(case when v.formule = 'gratuite' and v.statut = 'actif' then v.max_membres end, 30) end;
end $$;

create trigger trg_limiter_membres before insert or update of active, association_id on public.membres
  for each row execute function public.limiter_membres();

-- ---------- Super-admin ----------
drop function if exists public.liste_associations_plateforme();
create function public.liste_associations_plateforme()
returns table (id uuid, nom text, slug text, ville text, pays text, statut text,
               created_at timestamptz, nb_membres bigint, formule text,
               statut_abonnement text, max_membres integer, fin_abonnement date,
               nb_co_admins bigint, admin_email text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.est_super_admin(), false) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
    select a.id, a.nom, a.slug, a.ville, a.pays, a.statut, a.created_at,
           (select count(*) from public.membres m where m.association_id = a.id and m.active),
           l.formule, l.statut, l.max_membres, l.fin,
           (select count(*) from public.association_admins aa where aa.association_id = a.id and aa.role = 'co_admin'),
           (select u.email::text from public.association_admins aa join auth.users u on u.id = aa.user_id
             where aa.association_id = a.id and aa.role = 'admin' order by aa.created_at limit 1)
    from public.associations a
    cross join lateral (
      select c.formule, c.statut, c.max_membres, c.fin
      from public.limites_association_detail(a.id) c
    ) l
    order by a.created_at desc;
end $$;

-- Détail d'abonnement sans contrôle d'identité (appelée seulement par la liste du super-admin)
create or replace function public.limites_association_detail(p_assoc uuid)
returns table (formule text, statut text, max_membres integer, fin date)
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.abonnements;
  v_payant boolean;
begin
  select * into v from public.abonnements a where a.association_id = p_assoc order by a.created_at desc, a.id limit 1;
  v_payant := v.formule = 'payante' and v.statut = 'actif' and (v.fin is null or v.fin >= current_date);
  return query select
    case when v_payant then 'payante' else 'gratuite' end,
    case when v.id is null then 'actif' when v_payant or v.formule = 'gratuite' then v.statut else 'expire' end,
    case when v_payant then v.max_membres else coalesce(case when v.formule = 'gratuite' and v.statut = 'actif' then v.max_membres end, 30) end,
    v.fin;
end $$;

create or replace function public.definir_abonnement(
  p_assoc uuid, p_formule text, p_statut text default 'actif', p_max_membres integer default null,
  p_fin date default null, p_fournisseur text default null, p_reference text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.est_super_admin(), false) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if not exists (select 1 from public.associations where id = p_assoc) then
    raise exception 'Association introuvable' using errcode = '22023';
  end if;
  if p_formule not in ('gratuite', 'payante') or p_statut not in ('actif', 'expire', 'annule') then
    raise exception 'Formule ou statut inconnu' using errcode = '22023';
  end if;
  if p_max_membres is not null and p_max_membres < 1 then
    raise exception 'Le plafond de membres doit être d''au moins 1' using errcode = '22023';
  end if;
  -- Historique conservé : chaque changement est une nouvelle ligne, la plus récente fait foi
  insert into public.abonnements (association_id, formule, statut, max_membres, fin, fournisseur, reference_paiement)
  values (p_assoc, p_formule, p_statut,
          case when p_formule = 'gratuite' then coalesce(p_max_membres, 30) else p_max_membres end,
          p_fin, nullif(trim(p_fournisseur), ''), nullif(trim(p_reference), ''));
end $$;

-- ---------- Équipe d'administration ----------
create or replace function public.liste_equipe_admin(p_assoc uuid)
returns table (id uuid, user_id uuid, email text, role text, moi boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
    select aa.id, aa.user_id, u.email::text, aa.role, aa.user_id = auth.uid(), aa.created_at
    from public.association_admins aa join auth.users u on u.id = aa.user_id
    where aa.association_id = p_assoc
    order by (aa.role = 'admin') desc, aa.created_at;
end $$;

-- Nomme un co-admin à partir de son e-mail. P0002 = aucun compte avec cet e-mail (l'appli propose alors une invitation).
create or replace function public.ajouter_co_admin(p_assoc uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  if not coalesce(public.est_admin_principal_de(p_assoc), false) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'Aucun compte avec cet e-mail' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.association_admins where association_id = p_assoc and user_id = v_user) then
    raise exception 'Cette personne gère déjà cette association' using errcode = '23514';
  end if;
  insert into public.association_admins (association_id, user_id, role) values (p_assoc, v_user, 'co_admin');
end $$;

-- ---------- Espace suspendu ----------
-- Nom de l'association suspendue dont l'appelant est admin (null sinon) : évite de lui montrer l'assistant de création.
create or replace function public.mon_espace_suspendu() returns text
language sql stable security definer set search_path = '' as $$
  select a.nom from public.association_admins aa join public.associations a on a.id = aa.association_id
  where not public.jwt_est_membre() and aa.user_id = auth.uid() and a.statut = 'suspendue'
  order by a.created_at limit 1
$$;

-- ---------- Privilèges ----------
revoke execute on function
  public.limites_association(uuid), public.limiter_membres(), public.limites_association_interne(uuid),
  public.limites_association_detail(uuid), public.liste_associations_plateforme(),
  public.definir_abonnement(uuid, text, text, integer, date, text, text),
  public.liste_equipe_admin(uuid), public.ajouter_co_admin(uuid, text), public.mon_espace_suspendu()
  from public, anon, authenticated;
grant execute on function
  public.limites_association(uuid), public.liste_associations_plateforme(),
  public.definir_abonnement(uuid, text, text, integer, date, text, text),
  public.liste_equipe_admin(uuid), public.ajouter_co_admin(uuid, text), public.mon_espace_suspendu()
  to authenticated;
grant execute on all functions in schema public to service_role;
