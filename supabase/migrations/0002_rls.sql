-- ============================================================
-- 0002 — Sécurité : fonctions d'identité + Row Level Security
--
-- QUI EST QUI (déduit du JWT, jamais d'un paramètre envoyé par le client)
--   • admin / co-admin : utilisateur Supabase Auth présent dans association_admins
--   • membre            : JWT émis par l'Edge Function `member-login`
--                         (claims : type='membre', sub=membre_id, association_id, pv)
--   • bureau            : membre dont acces_bureau = true (présidente, secrétaire,
--                         trésorier…) → LECTURE de toute son association, aucune écriture
--   • super-admin       : plateforme_admins → ne lit AUCUNE donnée d'association,
--                         passe uniquement par des fonctions dédiées (0003)
--   • anonyme           : aucun privilège sur aucune table
-- ============================================================

-- ---------- Fonctions d'identité ----------
-- SECURITY DEFINER + search_path vide : elles lisent des tables que l'appelant
-- ne peut pas lire lui-même, sans ouvrir de faille de résolution de noms.

create or replace function public.jwt_est_membre() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'type', '') = 'membre'
$$;

-- Id de la membre connectée, ou NULL. La session n'est valable que si :
--  • la membre existe, est active, dans une association active ;
--  • la version du PIN (claim pv) est toujours la version courante :
--    régénérer le PIN ou désactiver la membre coupe donc immédiatement
--    toutes ses sessions, même si le JWT (30 jours) n'a pas expiré.
create or replace function public.mon_membre_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id
  from public.membres m
  join public.membre_secrets s on s.membre_id = m.id
  join public.associations a on a.id = m.association_id
  where public.jwt_est_membre()
    and m.id = nullif(auth.jwt() ->> 'sub', '')::uuid
    and m.association_id = nullif(auth.jwt() ->> 'association_id', '')::uuid
    and s.pin_hash is not null
    and s.pin_version = nullif(auth.jwt() ->> 'pv', '')::int
    and m.active
    and a.statut = 'active'
$$;

create or replace function public.mon_association_membre() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.association_id from public.membres m where m.id = public.mon_membre_id()
$$;

create or replace function public.est_membre_de(p_assoc uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_assoc is not null and public.mon_association_membre() = p_assoc
$$;

create or replace function public.est_bureau_de(p_assoc uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.membres m
    where m.id = public.mon_membre_id() and m.association_id = p_assoc and m.acces_bureau
  )
$$;

create or replace function public.est_admin_de(p_assoc uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.jwt_est_membre()
    and auth.uid() is not null
    and exists (
      select 1
      from public.association_admins aa
      join public.associations a on a.id = aa.association_id
      where aa.user_id = auth.uid() and aa.association_id = p_assoc and a.statut = 'active'
    )
$$;

create or replace function public.est_admin_principal_de(p_assoc uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.jwt_est_membre()
    and auth.uid() is not null
    and exists (
      select 1
      from public.association_admins aa
      join public.associations a on a.id = aa.association_id
      where aa.user_id = auth.uid() and aa.association_id = p_assoc
        and aa.role = 'admin' and a.statut = 'active'
    )
$$;

-- Lecture complète de l'association : admin, co-admin ou bureau
create or replace function public.peut_tout_lire(p_assoc uuid) returns boolean
language sql stable as $$
  select public.est_admin_de(p_assoc) or public.est_bureau_de(p_assoc)
$$;

create or replace function public.est_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.jwt_est_membre()
    and auth.uid() is not null
    and exists (select 1 from public.plateforme_admins p where p.user_id = auth.uid())
$$;

-- ---------- Activation de la RLS sur TOUTES les tables du schéma public ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------- associations ----------
create policy associations_select on public.associations for select to authenticated
  using (public.est_admin_de(id) or public.est_membre_de(id));
create policy associations_update on public.associations for update to authenticated
  using (public.est_admin_de(id)) with check (public.est_admin_de(id));
-- Pas d'INSERT (→ fonction creer_association) ni de DELETE (→ personne).

-- ---------- association_admins ----------
create policy admins_select on public.association_admins for select to authenticated
  using (not public.jwt_est_membre() and (user_id = auth.uid() or public.est_admin_de(association_id)));
create policy admins_insert on public.association_admins for insert to authenticated
  with check (role = 'co_admin' and public.est_admin_principal_de(association_id));
create policy admins_delete on public.association_admins for delete to authenticated
  using (role = 'co_admin' and public.est_admin_principal_de(association_id));

-- ---------- plateforme_admins, membre_secrets, abonnements ----------
-- Aucune politique : inaccessibles à tout client. (RLS activée = refus total.)
-- abonnements : lecture par l'admin seulement
create policy abonnements_select on public.abonnements for select to authenticated
  using (public.est_admin_de(association_id));

-- ---------- Données COMMUNES (lisibles par toute membre de l'association) ----------
do $$
declare t text;
begin
  foreach t in array array['caisses','activites','projets','demarches'] loop
    execute format($f$create policy %1$s_select on public.%1$I for select to authenticated
      using (public.peut_tout_lire(association_id) or public.est_membre_de(association_id))$f$, t);
  end loop;
end $$;

-- Rapports de séance : membres seulement si l'admin l'autorise dans les réglages
create policy seances_select on public.seances for select to authenticated
  using (
    public.peut_tout_lire(association_id)
    or (
      public.est_membre_de(association_id)
      and exists (
        select 1 from public.associations a
        where a.id = seances.association_id and a.options ->> 'rapports_visibles_membres' = 'true'
      )
    )
  );

-- ---------- Données PERSONNELLES (admin/bureau : tout ; membre : SES lignes) ----------
create policy membres_select on public.membres for select to authenticated
  using (public.peut_tout_lire(association_id) or id = public.mon_membre_id());
create policy operations_select on public.operations for select to authenticated
  using (public.peut_tout_lire(association_id) or membre_id = public.mon_membre_id());
create policy tours_select on public.tours for select to authenticated
  using (public.peut_tout_lire(association_id) or membre_id = public.mon_membre_id());
create policy presences_select on public.presences for select to authenticated
  using (public.peut_tout_lire(association_id) or membre_id = public.mon_membre_id());

-- ---------- Données RÉSERVÉES au bureau et aux admins ----------
create policy inscriptions_select on public.inscriptions for select to authenticated
  using (public.peut_tout_lire(association_id));
create policy journal_audit_select on public.journal_audit for select to authenticated
  using (public.peut_tout_lire(association_id));

-- ---------- ÉCRITURE : admin / co-admin de l'association uniquement ----------
-- (Le bureau et les membres ne peuvent rien écrire.)
do $$
declare t text;
begin
  foreach t in array array[
    'caisses','membres','inscriptions','operations','tours',
    'seances','presences','activites','projets','demarches'
  ] loop
    execute format($f$create policy %1$s_insert on public.%1$I for insert to authenticated
      with check (public.est_admin_de(association_id))$f$, t);
    execute format($f$create policy %1$s_update on public.%1$I for update to authenticated
      using (public.est_admin_de(association_id)) with check (public.est_admin_de(association_id))$f$, t);
    execute format($f$create policy %1$s_delete on public.%1$I for delete to authenticated
      using (public.est_admin_de(association_id))$f$, t);
  end loop;
end $$;
