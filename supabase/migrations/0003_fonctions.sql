-- ============================================================
-- 0003 — Fonctions métier, connexion par PIN, audit
-- Tout ce qui touche aux secrets (PIN, essais ratés, blocage) est ici,
-- côté base de données, dans des transactions atomiques.
-- L'Edge Function `member-login` n'est qu'un mince "guichet" qui appelle
-- connexion_membre() puis signe le JWT.
-- ============================================================

-- ---------- Création automatique de la ligne de secrets pour chaque membre ----------
create or replace function public.creer_secrets_membre() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.membre_secrets (membre_id, association_id) values (new.id, new.association_id);
  return new;
end $$;
create trigger trg_creer_secrets after insert on public.membres
  for each row execute function public.creer_secrets_membre();

-- ---------- Protection : seul le super-admin peut changer le statut d'une association ----------
create or replace function public.proteger_statut_association() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.statut is distinct from old.statut
     and coalesce(current_setting('app.autorise_statut', true), '') <> '1' then
    raise exception 'Le statut d''une association ne se modifie pas directement' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_proteger_statut before update on public.associations
  for each row execute function public.proteger_statut_association();

-- ---------- Limite : 2 co-admins maximum par association ----------
create or replace function public.limiter_co_admins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'co_admin'
     and (select count(*) from public.association_admins
          where association_id = new.association_id and role = 'co_admin') >= 2 then
    raise exception 'Deux co-admins maximum par association' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_limiter_co_admins before insert on public.association_admins
  for each row execute function public.limiter_co_admins();

-- ---------- Journal d'audit des opérations et des tours ----------
create or replace function public.journal_audit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_avant jsonb;
  v_apres jsonb;
  v_assoc uuid;
  v_id uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_avant := to_jsonb(old); v_assoc := old.association_id; v_id := old.id; end if;
  if tg_op in ('INSERT', 'UPDATE') then v_apres := to_jsonb(new); v_assoc := new.association_id; v_id := new.id; end if;

  insert into public.journal_audit
    (association_id, table_nom, ligne_id, action, acteur_user_id, acteur_membre_id, avant, apres)
  values (
    v_assoc, tg_table_name, v_id, lower(tg_op),
    case when public.jwt_est_membre() then null else auth.uid() end,
    case when public.jwt_est_membre() then auth.uid() else null end,
    v_avant, v_apres
  );
  return null;
end $$;

create trigger trg_audit after insert or update or delete on public.operations
  for each row execute function public.journal_audit_trigger();
create trigger trg_audit after insert or update or delete on public.tours
  for each row execute function public.journal_audit_trigger();

-- ============================================================
-- PIN
-- ============================================================

-- PIN "évident" : 0000…9999 répétés, suites (1234, 4321…), années 1950-2030, motifs ABAB
create or replace function public.pin_est_faible(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare d1 int; d2 int; d3 int; d4 int;
begin
  if p !~ '^\d{4}$' then return true; end if;
  d1 := substr(p, 1, 1)::int; d2 := substr(p, 2, 1)::int;
  d3 := substr(p, 3, 1)::int; d4 := substr(p, 4, 1)::int;
  if d1 = d2 and d2 = d3 and d3 = d4 then return true; end if;                       -- 1111
  if (d2 - d1) = (d3 - d2) and (d3 - d2) = (d4 - d3) and abs(d2 - d1) = 1 then return true; end if; -- 1234 / 4321
  if p::int between 1950 and 2030 then return true; end if;                          -- années
  if d1 = d3 and d2 = d4 then return true; end if;                                   -- 1212
  if p in ('2580', '0852', '1357', '2468') then return true; end if;                 -- motifs de clavier
  return false;
end $$;

-- Génère un PIN aléatoire pour une membre. Réservé aux admins de SON association.
-- Le PIN en clair n'est renvoyé qu'ici, une seule fois ; seul le hash bcrypt est stocké.
-- Ré-appeler la fonction invalide l'ancien PIN ET toutes les sessions ouvertes (pin_version).
create or replace function public.generer_pin(p_membre_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_assoc uuid;
  v_pin text;
  v_bytes bytea;
begin
  select association_id into v_assoc from public.membres where id = p_membre_id;
  if v_assoc is null or not public.est_admin_de(v_assoc) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;

  loop
    v_bytes := extensions.gen_random_bytes(4);
    v_pin := lpad((((get_byte(v_bytes, 0)::bigint << 24) | (get_byte(v_bytes, 1)::bigint << 16)
                   | (get_byte(v_bytes, 2)::bigint << 8) | get_byte(v_bytes, 3)::bigint) % 10000)::text, 4, '0');
    exit when not public.pin_est_faible(v_pin);
  end loop;

  update public.membre_secrets
     set pin_hash = extensions.crypt(v_pin, extensions.gen_salt('bf', 10)),
         pin_version = pin_version + 1,
         pin_essais_rates = 0,
         pin_bloque_jusqua = null,
         pin_defini_le = now()
   where membre_id = p_membre_id;

  insert into public.journal_audit (association_id, table_nom, ligne_id, action, acteur_user_id, apres)
  values (v_assoc, 'membre_secrets', p_membre_id, 'update', auth.uid(), '{"pin":"regenere"}'::jsonb);

  return v_pin;
end $$;

-- Vérification du PIN. Appelée UNIQUEMENT par l'Edge Function (rôle service_role).
-- Une membre est désignée soit par son id (choix dans la liste), soit par son téléphone.
-- Blocage : 5 essais ratés → 30 minutes, même avec le bon PIN pendant le blocage.
-- Les échecs sont comptés et enregistrés sans exception (donc sans annulation de transaction).
create or replace function public.connexion_membre(
  p_slug text, p_membre_id uuid, p_telephone text, p_pin text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_assoc public.associations;
  v_m public.membres;
  v_s public.membre_secrets;
  v_tel text;
  v_nb int;
  c_echec constant jsonb := jsonb_build_object('ok', false, 'erreur', 'identifiants');
begin
  select * into v_assoc from public.associations where slug = lower(coalesce(p_slug, '')) and statut = 'active';
  if not found then return c_echec; end if;
  if p_pin is null or p_pin !~ '^\d{4}$' then return c_echec; end if;

  if p_membre_id is not null then
    select * into v_m from public.membres
     where id = p_membre_id and association_id = v_assoc.id and active;
  elsif p_telephone is not null then
    v_tel := right(regexp_replace(p_telephone, '\D', '', 'g'), 9);
    if length(v_tel) < 8 then return c_echec; end if;
    select count(*) into v_nb from public.membres
     where association_id = v_assoc.id and telephone_norm = v_tel and active;
    if v_nb <> 1 then return c_echec; end if;      -- inconnue ou ambiguë : on ne précise pas
    select * into v_m from public.membres
     where association_id = v_assoc.id and telephone_norm = v_tel and active;
  else
    return c_echec;
  end if;
  if not found then return c_echec; end if;

  -- Verrou de ligne : deux tentatives simultanées ne peuvent pas contourner le compteur
  select * into v_s from public.membre_secrets where membre_id = v_m.id for update;
  if v_s.pin_hash is null then return c_echec; end if;

  if v_s.pin_bloque_jusqua is not null then
    if v_s.pin_bloque_jusqua > now() then
      return jsonb_build_object('ok', false, 'erreur', 'bloque', 'bloque_jusqua', v_s.pin_bloque_jusqua);
    end if;
    -- blocage échu : on repart de zéro
    update public.membre_secrets set pin_bloque_jusqua = null, pin_essais_rates = 0 where membre_id = v_m.id;
    v_s.pin_essais_rates := 0;
  end if;

  if extensions.crypt(p_pin, v_s.pin_hash) = v_s.pin_hash then
    update public.membre_secrets set pin_essais_rates = 0 where membre_id = v_m.id;
    return jsonb_build_object(
      'ok', true,
      'membre_id', v_m.id,
      'association_id', v_m.association_id,
      'acces_bureau', v_m.acces_bureau,
      'pin_version', v_s.pin_version
    );
  end if;

  v_s.pin_essais_rates := v_s.pin_essais_rates + 1;
  if v_s.pin_essais_rates >= 5 then
    update public.membre_secrets
       set pin_essais_rates = 0, pin_bloque_jusqua = now() + interval '30 minutes'
     where membre_id = v_m.id;
    return jsonb_build_object('ok', false, 'erreur', 'bloque', 'bloque_jusqua', now() + interval '30 minutes');
  end if;
  update public.membre_secrets set pin_essais_rates = v_s.pin_essais_rates where membre_id = v_m.id;
  return jsonb_build_object('ok', false, 'erreur', 'identifiants', 'essais_restants', 5 - v_s.pin_essais_rates);
end $$;

-- ============================================================
-- Écran de connexion (accessible SANS être connecté, via le lien de l'association)
-- N'expose que : l'image de marque + la liste « Prénom + initiale ».
-- ============================================================

create or replace function public.infos_connexion(p_slug text)
returns table (nom text, sous_titre text, logo_url text, couleur_principale text,
               couleur_secondaire text, couleur_accent text, liste_noms boolean)
language sql stable security definer set search_path = '' as $$
  select a.nom, a.sous_titre, a.logo_url, a.couleur_principale, a.couleur_secondaire, a.couleur_accent,
         coalesce((a.options ->> 'liste_noms_connexion')::boolean, true)
  from public.associations a
  where a.slug = lower(coalesce(p_slug, '')) and a.statut = 'active'
$$;

-- « Marie Ngo Bassa » → « Marie B. » ; jamais de téléphone. Seules les membres
-- actives qui ont déjà reçu un PIN apparaissent.
create or replace function public.liste_connexion(p_slug text)
returns table (membre_id uuid, nom_affiche text)
language sql stable security definer set search_path = '' as $$
  select m.id,
         regexp_replace(trim(m.nom), '^(\S+)\s+(?:.*\s+)?(\S)\S*$', '\1 \2.')
  from public.membres m
  join public.associations a on a.id = m.association_id
  join public.membre_secrets s on s.membre_id = m.id
  where a.slug = lower(coalesce(p_slug, '')) and a.statut = 'active'
    and coalesce((a.options ->> 'liste_noms_connexion')::boolean, true)
    and m.active and s.pin_hash is not null
  order by 2
$$;

-- ============================================================
-- Vues "communes" pour les membres : totaux et classement SANS montants individuels
-- ============================================================

create or replace function public.totaux_caisses(p_assoc uuid default null)
returns table (caisse_id uuid, nom text, type text, couleur text,
               entrees bigint, sorties bigint, solde bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_assoc uuid;
begin
  v_assoc := coalesce(public.mon_association_membre(), p_assoc);
  if v_assoc is null or not (public.peut_tout_lire(v_assoc) or public.est_membre_de(v_assoc)) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
    select c.id, c.nom, c.type, c.couleur,
           coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0)::bigint,
           coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0)::bigint,
           (coalesce(sum(o.montant) filter (where o.sens = 'entree'), 0)
            - coalesce(sum(o.montant) filter (where o.sens = 'sortie'), 0))::bigint
    from public.caisses c
    left join public.operations o on o.caisse_id = c.id and o.association_id = c.association_id
    where c.association_id = v_assoc and c.active
    group by c.id
    order by c.ordre, c.nom;
end $$;

create or replace function public.classement_cotisation(p_caisse uuid, p_assoc uuid default null)
returns table (rang integer, nom text, statut text, date_prevue date, est_moi boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_assoc uuid;
begin
  v_assoc := coalesce(public.mon_association_membre(), p_assoc);
  if v_assoc is null or not (public.peut_tout_lire(v_assoc) or public.est_membre_de(v_assoc)) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
    select t.rang, m.nom, t.statut, t.date_prevue, (t.membre_id = public.mon_membre_id())
    from public.tours t
    join public.membres m on m.id = t.membre_id and m.association_id = t.association_id
    where t.association_id = v_assoc and t.caisse_id = p_caisse
    order by t.rang;
end $$;

-- ============================================================
-- Création d'une association (assistant de démarrage, étape « Identité »)
-- ============================================================
create or replace function public.creer_association(
  p_nom text, p_slug text, p_sous_titre text default null,
  p_ville text default null, p_pays text default null, p_devise text default 'FCFA'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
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

  -- Caisses pré-remplies (modifiables ensuite)
  insert into public.caisses (association_id, nom, type, couleur, ordre) values
    (v_id, 'Cotisation',            'tontine', '#1f5a3a', 1),
    (v_id, 'Caisse secours',        'simple',  '#b5483a', 2),
    (v_id, 'Caisse développement',  'simple',  '#2f7d5b', 3),
    (v_id, 'Caisse épargne',        'epargne', '#c8892b', 4),
    (v_id, 'Inscriptions',          'simple',  '#6b7f3a', 5);
  return v_id;
end $$;

-- ============================================================
-- Espace super-admin : liste et suspension, JAMAIS de données financières
-- ============================================================
create or replace function public.liste_associations_plateforme()
returns table (id uuid, nom text, slug text, ville text, pays text, statut text,
               created_at timestamptz, nb_membres bigint, formule text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.est_super_admin() then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return query
    select a.id, a.nom, a.slug, a.ville, a.pays, a.statut, a.created_at,
           (select count(*) from public.membres m where m.association_id = a.id and m.active),
           (select ab.formule from public.abonnements ab where ab.association_id = a.id
             order by ab.created_at desc limit 1)
    from public.associations a
    order by a.created_at desc;
end $$;

create or replace function public.changer_statut_association(p_id uuid, p_statut text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.est_super_admin() then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if p_statut not in ('active', 'suspendue') then
    raise exception 'Statut inconnu' using errcode = '22023';
  end if;
  perform set_config('app.autorise_statut', '1', true);   -- valable pour cette transaction seulement
  update public.associations set statut = p_statut where id = p_id;
end $$;
