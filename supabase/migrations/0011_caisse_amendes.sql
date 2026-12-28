-- ============================================================
-- 0011 — Caisse de type « Amendes »
--
-- Une caisse peut maintenant être de type « Amendes » : toutes les amendes y entrent, et elle porte
-- ses propres types d'amende (Retard, Absence répétée, Événement obligatoire manqué…), en nombre illimité.
-- On peut avoir plusieurs caisses de ce type. Elle se règle dans Réglages › Caisses.
-- ============================================================
alter table public.caisses drop constraint caisses_type_check;
alter table public.caisses add constraint caisses_type_check check (type in ('tontine', 'simple', 'epargne', 'amendes'));

-- La caisse « Amendes » créée par 0010 devient une vraie caisse d'amendes
update public.caisses set type = 'amendes' where lower(trim(nom)) = 'amendes' and type = 'simple';

-- Un type d'amende ne va que dans une caisse d'amendes ; on ne change pas le type d'une caisse qui porte des types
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
    if v_type is distinct from 'amendes' then
      raise exception 'Les types d''amende vont dans une caisse de type « Amendes » (créez-la dans Réglages › Caisses).' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

create or replace function public.caisse_amendes_type() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.type = 'amendes' and new.type <> 'amendes'
     and (exists (select 1 from public.types_amende where caisse_id = old.id) or exists (select 1 from public.amendes where caisse_id = old.id)) then
    raise exception 'Cette caisse reçoit des types d''amende ou des amendes : elle doit rester une caisse « Amendes ».' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_caisse_amendes_type before update of type on public.caisses
  for each row execute function public.caisse_amendes_type();

-- Une amende entre dans la caisse de son type (une caisse d'amendes ; 'simple' reste toléré pour l'existant)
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
    if v_type_caisse is null or v_type_caisse in ('tontine', 'epargne') then
      raise exception 'Les amendes sont versées dans une caisse de type « Amendes ».' using errcode = '23514';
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

-- Nouvelles associations : la caisse « Amendes » est de type « Amendes »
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
  values (v_id, 'Amendes', 'amendes', '#8a4f7d', 6) returning id into v_amendes;
  insert into public.types_amende (association_id, nom, caisse_id, ordre) values
    (v_id, 'Retard',      v_amendes, 1),
    (v_id, 'Manquement',  v_amendes, 2);
  return v_id;
end $$;

revoke execute on function public.caisse_amendes_type() from public, anon, authenticated;
grant execute on function public.caisse_amendes_type() to service_role;
