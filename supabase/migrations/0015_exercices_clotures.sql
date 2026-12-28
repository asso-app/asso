-- ============================================================
-- 0015 — Exercices et clôture des caisses
--
-- • Chaque association règle la durée de son exercice (en mois : 12, 15, 18 ou autre, 1 à 36).
-- • Un exercice est « en cours » jusqu'à sa clôture ; la clôture fige la période : plus aucune opération
--   datée de cette période ne peut être ajoutée, modifiée ni supprimée.
-- • À la fin d'un exercice, TOUTES les caisses sont clôturées pour la période (photo figée dans « clotures »),
--   puis un nouvel exercice démarre. Le solde de chaque caisse est reporté, transféré à une autre caisse
--   ou partagé entre les membres.
-- • Une caisse peut aussi être fermée définitivement avant la fin de l'exercice (projet réalisé).
-- • Toute clôture (ou réouverture) exige : l'admin connectée + la confirmation d'un membre du bureau
--   (son propre code à 4 chiffres, vérifié avec les mêmes protections que la connexion : 5 essais, blocage 30 min).
-- • Les clôtures ne se font QUE par les fonctions ci-dessous : aucune écriture directe sur « exercices » / « clotures ».
-- ============================================================

alter table public.associations
  add column duree_exercice_mois integer not null default 12 check (duree_exercice_mois between 1 and 36);

alter table public.caisses add column cloturee_le date;

-- ---------- Exercices ----------
create table public.exercices (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  numero integer not null check (numero > 0),
  date_debut date not null,
  date_fin_prevue date not null,
  date_fin date,                              -- date réelle de clôture ; null = exercice en cours
  cloture_le timestamptz,
  cloture_par uuid,                           -- identifiant de l'admin (auth.users)
  confirme_par uuid,                          -- membre du bureau qui a confirmé
  confirme_par_nom text,
  note text,
  created_at timestamptz not null default now(),
  unique (id, association_id),
  unique (association_id, numero),
  check (date_fin_prevue >= date_debut),
  check (date_fin is null or date_fin >= date_debut),
  foreign key (confirme_par, association_id) references public.membres(id, association_id) on delete set null (confirme_par)
);
create unique index exercices_un_seul_ouvert on public.exercices (association_id) where date_fin is null;

-- Exercice n° 1 des associations existantes : depuis la création (ou la 1re opération si elle est plus ancienne)
insert into public.exercices (association_id, numero, date_debut, date_fin_prevue)
select a.id, 1, d.debut, (d.debut + make_interval(months => a.duree_exercice_mois))::date - 1
from public.associations a
cross join lateral (
  select least(a.created_at::date, coalesce((select min(o.date) from public.operations o where o.association_id = a.id), a.created_at::date)) as debut
) d;

-- Toute association créée a aussitôt son exercice n° 1
create or replace function public.creer_premier_exercice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.exercices (association_id, numero, date_debut, date_fin_prevue)
  values (new.id, 1, current_date, (current_date + make_interval(months => new.duree_exercice_mois))::date - 1);
  return null;
end $$;
create trigger trg_premier_exercice after insert on public.associations
  for each row execute function public.creer_premier_exercice();

-- Changer la durée recalcule la fin prévue de l'exercice en cours
create or replace function public.maj_duree_exercice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.exercices set date_fin_prevue = (date_debut + make_interval(months => new.duree_exercice_mois))::date - 1
   where association_id = new.id and date_fin is null;
  return null;
end $$;
create trigger trg_duree_exercice after update of duree_exercice_mois on public.associations
  for each row when (old.duree_exercice_mois is distinct from new.duree_exercice_mois)
  execute function public.maj_duree_exercice();

-- ---------- Clôtures de caisse (photo figée) ----------
create table public.clotures (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  exercice_id uuid not null,
  caisse_id uuid not null,
  motif text not null check (motif in ('fin_exercice', 'projet_realise', 'autre')),
  date date not null,
  solde_avant bigint not null,                -- solde au moment de la clôture, avant répartition
  total_entrees bigint not null default 0,    -- entrées de la période
  total_sorties bigint not null default 0,    -- sorties de la période
  destination text not null check (destination in ('report', 'transfert', 'partage', 'aucune')),
  caisse_destination_id uuid,
  mode_partage text check (mode_partage in ('prorata', 'egal', 'epargne')),
  solde_apres bigint not null default 0,      -- ce qui reste dans la caisse après répartition (= solde reporté)
  definitive boolean not null default false,  -- la caisse est fermée (sinon elle continue au nouvel exercice)
  note text,
  confirme_par uuid,
  confirme_par_nom text,
  created_at timestamptz not null default now(),
  unique (id, association_id),
  foreign key (exercice_id, association_id) references public.exercices(id, association_id) on delete cascade,
  foreign key (caisse_id, association_id) references public.caisses(id, association_id),
  foreign key (confirme_par, association_id) references public.membres(id, association_id) on delete set null (confirme_par)
);
create index on public.clotures (association_id, caisse_id);
create index on public.clotures (association_id, exercice_id);

create trigger trg_audit after insert or update or delete on public.exercices
  for each row execute function public.journal_audit_trigger();
create trigger trg_audit after insert or update or delete on public.clotures
  for each row execute function public.journal_audit_trigger();

-- ---------- Accès : lecture seule pour le client (les écritures passent par les fonctions) ----------
alter table public.exercices enable row level security;
alter table public.clotures enable row level security;
create policy exercices_select on public.exercices for select to authenticated
  using (public.peut_tout_lire(association_id) or public.est_membre_de(association_id));
create policy clotures_select on public.clotures for select to authenticated
  using (public.peut_tout_lire(association_id));
revoke all on public.exercices, public.clotures from anon;
revoke insert, update, delete, truncate, references, trigger on public.exercices, public.clotures from authenticated;

-- ============================================================
-- Verrous
-- ============================================================
-- Aucune opération ne peut être ajoutée, modifiée ni supprimée dans une période déjà clôturée.
-- (pg_trigger_depth() > 1 = effet d'un autre déclencheur ou d'une suppression en cascade : autorisé.)
create or replace function public.verrou_exercice_clos() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_fin date; v_assoc uuid;
begin
  if pg_trigger_depth() > 1 then return case when tg_op = 'DELETE' then old else new end; end if;
  v_assoc := case when tg_op = 'DELETE' then old.association_id else new.association_id end;
  select max(date_fin) into v_fin from public.exercices where association_id = v_assoc and date_fin is not null;
  if v_fin is not null
     and ((tg_op in ('UPDATE', 'DELETE') and old.date <= v_fin) or (tg_op in ('INSERT', 'UPDATE') and new.date <= v_fin)) then
    raise exception 'L''exercice est clôturé jusqu''au % : une opération de cette période ne peut plus être ajoutée, modifiée ni supprimée.',
      to_char(v_fin, 'DD/MM/YYYY') using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger trg_verrou_exercice before insert or update or delete on public.operations
  for each row execute function public.verrou_exercice_clos();

-- Une caisse fermée ne reçoit plus d'opération
create or replace function public.verifier_caisse_ouverte() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.caisse_id is distinct from old.caisse_id)
     and exists (select 1 from public.caisses c where c.id = new.caisse_id and c.cloturee_le is not null) then
    raise exception 'Cette caisse est clôturée : elle ne reçoit plus d''opérations.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_caisse_ouverte before insert or update of caisse_id on public.operations
  for each row execute function public.verifier_caisse_ouverte();

-- La fermeture d'une caisse ne se change qu'à travers la clôture (app.cloture_ok est posé par nos fonctions, le temps de la transaction)
create or replace function public.proteger_cloture_caisse() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('app.cloture_ok', true), '') <> '1' then
    if new.cloturee_le is distinct from old.cloturee_le then
      raise exception 'La fermeture d''une caisse se fait par la clôture, pas par une modification directe.' using errcode = '42501';
    end if;
    if new.active and new.cloturee_le is not null then
      raise exception 'Cette caisse est clôturée : rouvrez-la avant de la réactiver.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger trg_proteger_cloture before update on public.caisses
  for each row execute function public.proteger_cloture_caisse();

-- ============================================================
-- Confirmation par un membre du bureau (son code personnel)
-- Retourne un JSON (sans lever d'erreur : le compteur d'essais doit être conservé même en cas d'échec).
-- ============================================================
create or replace function public._confirmation(p_assoc uuid, p_confirmant uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.membres; s public.membre_secrets;
begin
  if p_confirmant is null or p_code is null or p_code !~ '^\d{4}$' then
    return jsonb_build_object('ok', false, 'erreur', 'code');
  end if;
  select * into m from public.membres where id = p_confirmant and association_id = p_assoc and active and acces_bureau;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'confirmant'); end if;
  select * into s from public.membre_secrets where membre_id = m.id for update;
  if s.pin_hash is null then return jsonb_build_object('ok', false, 'erreur', 'sans_code'); end if;
  if s.pin_bloque_jusqua is not null then
    if s.pin_bloque_jusqua > now() then
      return jsonb_build_object('ok', false, 'erreur', 'bloque', 'bloque_jusqua', s.pin_bloque_jusqua);
    end if;
    update public.membre_secrets set pin_bloque_jusqua = null, pin_essais_rates = 0 where membre_id = m.id;
    s.pin_essais_rates := 0;
  end if;
  if extensions.crypt(p_code, s.pin_hash) = s.pin_hash then
    update public.membre_secrets set pin_essais_rates = 0 where membre_id = m.id;
    return jsonb_build_object('ok', true, 'membre_id', m.id,
      'nom', m.nom || coalesce(' (' || nullif(trim(m.role_bureau), '') || ')', ''));
  end if;
  s.pin_essais_rates := s.pin_essais_rates + 1;
  if s.pin_essais_rates >= 5 then
    update public.membre_secrets set pin_essais_rates = 0, pin_bloque_jusqua = now() + interval '30 minutes' where membre_id = m.id;
    return jsonb_build_object('ok', false, 'erreur', 'bloque', 'bloque_jusqua', now() + interval '30 minutes');
  end if;
  update public.membre_secrets set pin_essais_rates = s.pin_essais_rates where membre_id = m.id;
  return jsonb_build_object('ok', false, 'erreur', 'code', 'essais_restants', 5 - s.pin_essais_rates);
end $$;

-- ============================================================
-- Calculs internes
-- ============================================================
create or replace function public._etat_caisse(p_caisse uuid, p_debut date, p_date date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'solde', coalesce(sum(case when o.sens = 'entree' then o.montant else -o.montant end), 0),
    'entrees', coalesce(sum(o.montant) filter (where o.sens = 'entree' and o.date between p_debut and p_date), 0),
    'sorties', coalesce(sum(o.montant) filter (where o.sens = 'sortie' and o.date between p_debut and p_date), 0))
  from public.operations o where o.caisse_id = p_caisse
$$;

-- Poids de chaque membre dans un partage : épargne (son solde), prorata (ses versements de la période), égal (1)
create or replace function public._poids_partage(p_assoc uuid, p_caisse uuid, p_debut date, p_date date, p_mode text)
returns table(mid uuid, poids bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_mode = 'epargne' then
    return query
      select o.membre_id, sum(case when o.sens = 'entree' then o.montant else -o.montant end)::bigint
        from public.operations o where o.caisse_id = p_caisse and o.membre_id is not null
       group by o.membre_id having sum(case when o.sens = 'entree' then o.montant else -o.montant end) > 0;
  elsif p_mode = 'prorata' then
    return query
      select o.membre_id, sum(o.montant)::bigint
        from public.operations o join public.membres m on m.id = o.membre_id and m.association_id = p_assoc and m.active
       where o.caisse_id = p_caisse and o.sens = 'entree' and o.membre_id is not null and o.date between p_debut and p_date
       group by o.membre_id;
  elsif p_mode = 'egal' then
    return query select m.id, 1::bigint from public.membres m where m.association_id = p_assoc and m.active;
  else
    raise exception 'Mode de partage inconnu.' using errcode = '22023';
  end if;
end $$;

-- Parts de chaque membre : somme EXACTE du solde (le reste des divisions va aux plus gros poids)
create or replace function public._repartition(p_assoc uuid, p_caisse uuid, p_debut date, p_date date, p_mode text, p_solde bigint)
returns table(mid uuid, montant bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_total bigint; v_nb integer;
begin
  if p_solde <= 0 then raise exception 'Il n''y a rien à partager : le solde de la caisse est nul.' using errcode = '22023'; end if;
  select coalesce(sum(p.poids), 0), count(*) into v_total, v_nb from public._poids_partage(p_assoc, p_caisse, p_debut, p_date, p_mode) p;
  if v_nb = 0 then
    raise exception '%', case p_mode
      when 'prorata' then 'Aucune membre n''a versé dans cette caisse sur la période : choisissez un partage à parts égales.'
      when 'epargne' then 'Aucune épargne à rendre.'
      else 'Aucune membre active.' end using errcode = '22023';
  end if;
  if p_mode = 'epargne' and v_total <> p_solde then
    raise exception 'Le solde de l''épargne (% F) ne correspond pas à la somme des épargnes individuelles (% F) : vérifiez le journal.', p_solde, v_total
      using errcode = '23514';
  end if;
  return query
    with b as (
      select p.mid, p.poids, (p_solde * p.poids) / v_total as part from public._poids_partage(p_assoc, p_caisse, p_debut, p_date, p_mode) p
    ), r as (select p_solde - sum(b.part) as reste from b)
    select b.mid, (b.part + case when row_number() over (order by b.poids desc, b.mid) <= r.reste then 1 else 0 end)::bigint
      from b cross join r;
end $$;

-- Écritures de répartition du solde d'une caisse (report : aucune écriture)
create or replace function public._distribuer(
  p_assoc uuid, p_caisse uuid, p_debut date, p_date date, p_dest text, p_dest_caisse uuid, p_mode text, p_solde bigint
) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.caisses; d public.caisses; r record; v_mode text; v_somme bigint;
begin
  select * into c from public.caisses where id = p_caisse and association_id = p_assoc;
  if p_dest = 'report' then return; end if;
  if p_dest = 'aucune' then
    if p_solde <> 0 then
      raise exception 'Il reste % F dans « % » : choisissez où va ce solde (transfert ou partage).', p_solde, c.nom using errcode = '23514';
    end if;
    return;
  end if;
  if p_solde < 0 then
    raise exception 'La caisse « % » est en négatif (% F) : corrigez le journal avant de la clôturer.', c.nom, p_solde using errcode = '23514';
  end if;
  if p_solde = 0 then return; end if;

  if p_dest = 'transfert' then
    select * into d from public.caisses where id = p_dest_caisse and association_id = p_assoc;
    if not found or not d.active or d.cloturee_le is not null or d.id = c.id or d.type not in ('simple', 'tontine') then
      raise exception 'La caisse de destination est invalide : choisissez une autre caisse ouverte.' using errcode = '22023';
    end if;
    if c.type = 'epargne' then
      select coalesce(sum(p.poids), 0) into v_somme from public._poids_partage(p_assoc, p_caisse, p_debut, p_date, 'epargne') p;
      if v_somme <> p_solde then
        raise exception 'Le solde de l''épargne (% F) ne correspond pas à la somme des épargnes individuelles (% F) : vérifiez le journal.', p_solde, v_somme
          using errcode = '23514';
      end if;
      for r in select * from public._poids_partage(p_assoc, p_caisse, p_debut, p_date, 'epargne') loop
        insert into public.operations (association_id, date, caisse_id, sens, membre_id, libelle, montant)
        values (p_assoc, p_date, p_caisse, 'sortie', r.mid, 'Transfert de clôture vers ' || d.nom, r.poids);
      end loop;
    else
      insert into public.operations (association_id, date, caisse_id, sens, libelle, montant)
      values (p_assoc, p_date, p_caisse, 'sortie', 'Transfert de clôture vers ' || d.nom, p_solde);
    end if;
    insert into public.operations (association_id, date, caisse_id, sens, libelle, montant)
    values (p_assoc, p_date, d.id, 'entree', 'Transfert de clôture depuis ' || c.nom, p_solde);

  elsif p_dest = 'partage' then
    v_mode := case when c.type = 'epargne' then 'epargne' else coalesce(p_mode, 'prorata') end;
    for r in select * from public._repartition(p_assoc, p_caisse, p_debut, p_date, v_mode, p_solde) x where x.montant > 0 loop
      insert into public.operations (association_id, date, caisse_id, sens, membre_id, libelle, montant)
      values (p_assoc, p_date, p_caisse, 'sortie', r.mid, 'Partage de clôture – ' || c.nom, r.montant);
    end loop;
  else
    raise exception 'Destination inconnue.' using errcode = '22023';
  end if;
end $$;

-- Une caisse ne peut être FERMÉE que si rien n'y est en cours
create or replace function public._verifier_fermeture(c public.caisses) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if c.type = 'amendes' then
    raise exception 'La caisse des amendes ne se ferme pas : elle se règle à la fin de l''exercice.' using errcode = '23514';
  end if;
  if exists (select 1 from public.emprunts e where e.caisse_id = c.id and e.statut = 'en_cours') then
    raise exception 'Des emprunts sont encore en cours dans « % » : attendez leur remboursement avant de la fermer.', c.nom using errcode = '23514';
  end if;
  if exists (select 1 from public.tours t where t.caisse_id = c.id and t.statut = 'a_venir') then
    raise exception 'La tontine « % » a encore des bénéficiaires à servir : servez-les ou retirez-les du classement avant de la fermer.', c.nom using errcode = '23514';
  end if;
end $$;

-- ============================================================
-- Fonctions publiques (appelées par l'application)
-- ============================================================

-- Début de l'exercice en cours et durée des exercices
create or replace function public.regler_exercice(p_assoc uuid, p_date_debut date, p_duree integer) returns void
language plpgsql security definer set search_path = '' as $$
declare ex public.exercices; v_prec date; v_debut date;
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  if p_duree is null or p_duree not between 1 and 36 then
    raise exception 'La durée d''un exercice va de 1 à 36 mois.' using errcode = '22023';
  end if;
  select * into ex from public.exercices where association_id = p_assoc and date_fin is null for update;
  if not found then raise exception 'Aucun exercice en cours.' using errcode = '22023'; end if;
  v_debut := coalesce(p_date_debut, ex.date_debut);
  if v_debut <> ex.date_debut then
    select max(date_fin) into v_prec from public.exercices where association_id = p_assoc and date_fin is not null;
    if v_prec is not null and v_debut <= v_prec then
      raise exception 'L''exercice doit commencer après la clôture du précédent (le %).', to_char(v_prec, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    if exists (select 1 from public.operations o where o.association_id = p_assoc and o.date < v_debut and (v_prec is null or o.date > v_prec)) then
      raise exception 'Des opérations sont datées avant cette date : choisissez une date de début plus ancienne.' using errcode = '22023';
    end if;
  end if;
  update public.associations set duree_exercice_mois = p_duree where id = p_assoc;
  update public.exercices set date_debut = v_debut, date_fin_prevue = (v_debut + make_interval(months => p_duree))::date - 1 where id = ex.id;
end $$;

-- Aperçu (sans rien écrire) : solde, totaux de la période et parts de chaque membre en cas de partage
create or replace function public.apercu_cloture(p_assoc uuid, p_caisse uuid, p_date date, p_mode text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.caisses; ex public.exercices; v_etat jsonb; v_date date := coalesce(p_date, current_date); v_parts jsonb; v_err text; v_mode text;
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  select * into c from public.caisses where id = p_caisse and association_id = p_assoc;
  if not found then raise exception 'Caisse introuvable.' using errcode = '22023'; end if;
  select * into ex from public.exercices where association_id = p_assoc and date_fin is null;
  if not found then raise exception 'Aucun exercice en cours.' using errcode = '22023'; end if;
  v_etat := public._etat_caisse(c.id, ex.date_debut, v_date);
  v_mode := case when c.type = 'epargne' then 'epargne' else coalesce(p_mode, 'prorata') end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('membre_id', r.mid, 'nom', m.nom, 'montant', r.montant) order by r.montant desc, m.nom), '[]'::jsonb)
      into v_parts
      from public._repartition(p_assoc, c.id, ex.date_debut, v_date, v_mode, (v_etat ->> 'solde')::bigint) r
      join public.membres m on m.id = r.mid where r.montant > 0;
  exception when others then
    v_err := sqlerrm; v_parts := '[]'::jsonb;
  end;
  return v_etat || jsonb_build_object('mode', v_mode, 'parts', v_parts, 'erreur', v_err);
end $$;

-- Fermer UNE caisse (projet réalisé…) avant la fin de l'exercice
create or replace function public.cloturer_caisse(
  p_assoc uuid, p_caisse uuid, p_motif text, p_destination text, p_caisse_destination uuid, p_mode_partage text,
  p_date date, p_note text, p_confirmant uuid, p_code text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.caisses; ex public.exercices; conf jsonb; v_etat jsonb; v_date date := coalesce(p_date, current_date); v_solde bigint; v_id uuid; v_mode text;
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  select * into c from public.caisses where id = p_caisse and association_id = p_assoc for update;
  if not found then raise exception 'Caisse introuvable.' using errcode = '22023'; end if;
  if c.cloturee_le is not null then raise exception 'Cette caisse est déjà clôturée.' using errcode = '23514'; end if;
  if p_motif is null or p_motif not in ('projet_realise', 'autre') then raise exception 'Motif de clôture invalide.' using errcode = '22023'; end if;
  if p_destination is null or p_destination not in ('transfert', 'partage', 'aucune') then
    raise exception 'Choisissez ce que devient le solde de la caisse.' using errcode = '22023';
  end if;
  perform public._verifier_fermeture(c);
  select * into ex from public.exercices where association_id = p_assoc and date_fin is null for update;
  if not found then raise exception 'Aucun exercice en cours.' using errcode = '22023'; end if;
  if v_date < ex.date_debut then
    raise exception 'La date ne peut pas précéder le début de l''exercice (%).', to_char(ex.date_debut, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if v_date > current_date then raise exception 'La date de clôture ne peut pas être dans le futur.' using errcode = '22023'; end if;
  if exists (select 1 from public.operations o where o.caisse_id = c.id and o.date > v_date) then
    raise exception 'Des opérations de cette caisse sont datées après le %.', to_char(v_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;

  conf := public._confirmation(p_assoc, p_confirmant, p_code);
  if not (conf ->> 'ok')::boolean then return conf; end if;

  perform set_config('app.cloture_ok', '1', true);
  v_etat := public._etat_caisse(c.id, ex.date_debut, v_date);
  v_solde := (v_etat ->> 'solde')::bigint;
  v_mode := case when p_destination = 'partage' then (case when c.type = 'epargne' then 'epargne' else coalesce(p_mode_partage, 'prorata') end) end;
  perform public._distribuer(p_assoc, c.id, ex.date_debut, v_date, p_destination, p_caisse_destination, v_mode, v_solde);

  update public.caisses set active = false, cloturee_le = v_date where id = c.id;
  insert into public.clotures (association_id, exercice_id, caisse_id, motif, date, solde_avant, total_entrees, total_sorties, destination,
      caisse_destination_id, mode_partage, solde_apres, definitive, note, confirme_par, confirme_par_nom)
  values (p_assoc, ex.id, c.id, p_motif, v_date, v_solde, (v_etat ->> 'entrees')::bigint, (v_etat ->> 'sorties')::bigint, p_destination,
      case when p_destination = 'transfert' then p_caisse_destination end, v_mode,
      (public._etat_caisse(c.id, ex.date_debut, v_date) ->> 'solde')::bigint, true, nullif(trim(p_note), ''),
      (conf ->> 'membre_id')::uuid, conf ->> 'nom')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'cloture_id', v_id, 'solde_avant', v_solde);
end $$;

-- Clôturer l'exercice : TOUTES les caisses actives sont clôturées pour la période, un nouvel exercice démarre.
-- p_decisions : [{"caisse_id", "destination": "report|transfert|partage|aucune", "caisse_destination_id", "mode_partage": "prorata|egal", "fermer": bool}]
-- Une caisse sans décision est simplement reportée.
create or replace function public.cloturer_exercice(
  p_assoc uuid, p_date date, p_decisions jsonb, p_note text, p_confirmant uuid, p_code text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ex public.exercices; c public.caisses; conf jsonb; v_date date := coalesce(p_date, current_date);
  v_plan jsonb := '{}'::jsonb; v_etats jsonb := '{}'::jsonb; v_dest text; v_dc uuid; v_mode text; v_fermer boolean; v_item jsonb; v_cible jsonb;
  v_etat jsonb; n integer := 0; v_duree integer; v_nouveau uuid; v_apres bigint; v_k text;
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  select * into ex from public.exercices where association_id = p_assoc and date_fin is null for update;
  if not found then raise exception 'Aucun exercice en cours.' using errcode = '22023'; end if;
  if v_date < ex.date_debut then
    raise exception 'La date de clôture ne peut pas précéder le début de l''exercice (%).', to_char(ex.date_debut, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if v_date > current_date then raise exception 'La date de clôture ne peut pas être dans le futur.' using errcode = '22023'; end if;
  if exists (select 1 from public.operations o where o.association_id = p_assoc and o.date > v_date) then
    raise exception 'Des opérations sont datées après le % : choisissez une date de clôture plus tardive ou corrigez-les.', to_char(v_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  p_decisions := coalesce(p_decisions, '[]'::jsonb);
  if jsonb_typeof(p_decisions) <> 'array' then raise exception 'Décisions invalides.' using errcode = '22023'; end if;

  -- 1. Validation des décisions
  for c in select * from public.caisses where association_id = p_assoc and active and cloturee_le is null order by ordre, created_at loop
    v_dest := null; v_dc := null; v_mode := null; v_fermer := false;
    select x.destination, x.caisse_destination_id, x.mode_partage, coalesce(x.fermer, false)
      into v_dest, v_dc, v_mode, v_fermer
      from jsonb_to_recordset(p_decisions) as x(caisse_id uuid, destination text, caisse_destination_id uuid, mode_partage text, fermer boolean)
     where x.caisse_id = c.id limit 1;
    v_dest := coalesce(v_dest, 'report');
    v_fermer := coalesce(v_fermer, false);
    if v_dest not in ('report', 'transfert', 'partage', 'aucune') then
      raise exception 'Destination invalide pour « % ».', c.nom using errcode = '22023';
    end if;
    if v_mode is not null and v_mode not in ('prorata', 'egal') then
      raise exception 'Mode de partage invalide pour « % ».', c.nom using errcode = '22023';
    end if;
    if v_fermer then
      if v_dest = 'report' then
        raise exception 'La caisse « % » ne peut pas être fermée en gardant son solde : choisissez un transfert ou un partage.', c.nom using errcode = '23514';
      end if;
      perform public._verifier_fermeture(c);
    end if;
    v_plan := v_plan || jsonb_build_object(c.id::text, jsonb_build_object('dest', v_dest, 'dc', v_dc, 'mode', v_mode, 'fermer', v_fermer));
  end loop;
  for v_k, v_item in select * from jsonb_each(v_plan) loop
    if v_item ->> 'dest' = 'transfert' then
      v_cible := v_plan -> (v_item ->> 'dc');
      if v_cible is null or v_cible ->> 'dest' <> 'report' or (v_cible ->> 'fermer')::boolean
         or not exists (select 1 from public.caisses d where d.id = (v_item ->> 'dc')::uuid and d.type in ('simple', 'tontine') and d.id <> v_k::uuid) then
        raise exception 'La caisse qui reçoit un transfert doit rester ouverte, ne pas être transférée ni partagée elle-même, et ne pas être l''épargne ou les amendes.' using errcode = '22023';
      end if;
    end if;
  end loop;

  -- 2. Confirmation d'un membre du bureau
  conf := public._confirmation(p_assoc, p_confirmant, p_code);
  if not (conf ->> 'ok')::boolean then return conf; end if;

  perform set_config('app.cloture_ok', '1', true);
  -- 3. Photo de chaque caisse AVANT toute écriture
  for c in select * from public.caisses where association_id = p_assoc and active and cloturee_le is null loop
    v_etats := v_etats || jsonb_build_object(c.id::text, public._etat_caisse(c.id, ex.date_debut, v_date));
  end loop;
  -- 4. Répartition des soldes
  for c in select * from public.caisses where association_id = p_assoc and active and cloturee_le is null order by ordre, created_at loop
    v_item := v_plan -> c.id::text;
    perform public._distribuer(p_assoc, c.id, ex.date_debut, v_date, v_item ->> 'dest', nullif(v_item ->> 'dc', '')::uuid,
      case when v_item ->> 'dest' = 'partage' then (case when c.type = 'epargne' then 'epargne' else coalesce(v_item ->> 'mode', 'prorata') end) end,
      (v_etats -> c.id::text ->> 'solde')::bigint);
  end loop;
  -- 5. Clôtures
  for c in select * from public.caisses where association_id = p_assoc and active and cloturee_le is null order by ordre, created_at loop
    v_item := v_plan -> c.id::text;
    v_etat := v_etats -> c.id::text;
    v_apres := (public._etat_caisse(c.id, ex.date_debut, v_date) ->> 'solde')::bigint;
    insert into public.clotures (association_id, exercice_id, caisse_id, motif, date, solde_avant, total_entrees, total_sorties, destination,
        caisse_destination_id, mode_partage, solde_apres, definitive, confirme_par, confirme_par_nom)
    values (p_assoc, ex.id, c.id, 'fin_exercice', v_date, (v_etat ->> 'solde')::bigint, (v_etat ->> 'entrees')::bigint, (v_etat ->> 'sorties')::bigint,
        v_item ->> 'dest', case when v_item ->> 'dest' = 'transfert' then nullif(v_item ->> 'dc', '')::uuid end,
        case when v_item ->> 'dest' = 'partage' then (case when c.type = 'epargne' then 'epargne' else coalesce(v_item ->> 'mode', 'prorata') end) end,
        v_apres, (v_item ->> 'fermer')::boolean, (conf ->> 'membre_id')::uuid, conf ->> 'nom');
    if (v_item ->> 'fermer')::boolean then
      update public.caisses set active = false, cloturee_le = v_date where id = c.id;
    end if;
    n := n + 1;
  end loop;
  -- 6. L'exercice se ferme, le suivant démarre
  update public.exercices set date_fin = v_date, cloture_le = now(), cloture_par = auth.uid(),
      confirme_par = (conf ->> 'membre_id')::uuid, confirme_par_nom = conf ->> 'nom', note = nullif(trim(p_note), '')
   where id = ex.id;
  select duree_exercice_mois into v_duree from public.associations where id = p_assoc;
  insert into public.exercices (association_id, numero, date_debut, date_fin_prevue)
  values (p_assoc, ex.numero + 1, v_date + 1, (v_date + 1 + make_interval(months => v_duree))::date - 1)
  returning id into v_nouveau;
  return jsonb_build_object('ok', true, 'exercice_id', ex.id, 'nouvel_exercice_id', v_nouveau, 'caisses', n);
end $$;

-- Rouvrir une caisse fermée (tant que son exercice est en cours). Les écritures de répartition restent au journal.
create or replace function public.rouvrir_caisse(p_assoc uuid, p_caisse uuid, p_confirmant uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.caisses; cl public.clotures; ex public.exercices; conf jsonb;
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  select * into c from public.caisses where id = p_caisse and association_id = p_assoc for update;
  if not found then raise exception 'Caisse introuvable.' using errcode = '22023'; end if;
  if c.cloturee_le is null then raise exception 'Cette caisse n''est pas clôturée.' using errcode = '23514'; end if;
  select * into cl from public.clotures where caisse_id = c.id and definitive order by created_at desc limit 1;
  select * into ex from public.exercices where id = cl.exercice_id;
  if found and ex.date_fin is not null then
    raise exception 'L''exercice n° % est clôturé : rouvrez-le d''abord pour rouvrir cette caisse.', ex.numero using errcode = '23514';
  end if;
  conf := public._confirmation(p_assoc, p_confirmant, p_code);
  if not (conf ->> 'ok')::boolean then return conf; end if;
  perform set_config('app.cloture_ok', '1', true);
  update public.caisses set active = true, cloturee_le = null where id = c.id;
  delete from public.clotures where caisse_id = c.id and definitive and exercice_id = cl.exercice_id;
  return jsonb_build_object('ok', true);
end $$;

-- Rouvrir le DERNIER exercice clôturé (si le suivant est encore vide). Les écritures de répartition restent au journal.
create or replace function public.rouvrir_exercice(p_assoc uuid, p_confirmant uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ex public.exercices; nx public.exercices; conf jsonb;
begin
  if not coalesce(public.est_admin_de(p_assoc), false) then raise exception 'Action non autorisée' using errcode = '42501'; end if;
  select * into ex from public.exercices where association_id = p_assoc and date_fin is not null order by numero desc limit 1 for update;
  if not found then raise exception 'Aucun exercice clôturé à rouvrir.' using errcode = '22023'; end if;
  select * into nx from public.exercices where association_id = p_assoc and date_fin is null for update;
  if exists (select 1 from public.operations o where o.association_id = p_assoc and o.date > ex.date_fin) then
    raise exception 'Des opérations ont déjà été saisies dans l''exercice suivant : l''exercice n° % ne peut plus être rouvert.', ex.numero using errcode = '23514';
  end if;
  conf := public._confirmation(p_assoc, p_confirmant, p_code);
  if not (conf ->> 'ok')::boolean then return conf; end if;
  perform set_config('app.cloture_ok', '1', true);
  if nx.id is not null then delete from public.exercices where id = nx.id; end if;
  update public.caisses set active = true, cloturee_le = null
   where association_id = p_assoc and id in (select caisse_id from public.clotures where exercice_id = ex.id and motif = 'fin_exercice' and definitive);
  delete from public.clotures where exercice_id = ex.id and motif = 'fin_exercice';   -- les caisses fermées en cours d'exercice (projet réalisé) restent fermées
  update public.exercices set date_fin = null, cloture_le = null, cloture_par = null, confirme_par = null, confirme_par_nom = null where id = ex.id;
  return jsonb_build_object('ok', true, 'numero', ex.numero);
end $$;

-- ============================================================
-- Sauvegarde et restauration : les exercices et les clôtures en font partie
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
  foreach t in array array['caisses','membres','inscriptions','seances','emprunts','types_amende','amendes','operations','tours','presences','activites','projets','demarches','exercices','clotures'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), ''[]''::jsonb) from public.%I x where x.association_id = $1', t)
      into lignes using p_assoc;
    v := v || jsonb_build_object(t, lignes);
  end loop;
  return v;
end $$;

create or replace function public.restaurer_sauvegarde(p_assoc uuid, p_sauvegarde jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text; n jsonb := '{}'::jsonb; c integer; a public.associations;
  tables_pilotees text[] := array['associations','caisses','membres','inscriptions','seances','emprunts','types_amende','amendes','operations','tours','presences','activites','projets','demarches','exercices','clotures','membre_secrets'];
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
  foreach t in array array['types_amende','amendes','exercices','clotures'] loop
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

-- ============================================================
-- Privilèges : fonctions internes fermées, fonctions publiques ouvertes aux connectés
-- ============================================================
revoke execute on function
  public.creer_premier_exercice(), public.maj_duree_exercice(), public.verrou_exercice_clos(), public.verifier_caisse_ouverte(),
  public.proteger_cloture_caisse(), public._confirmation(uuid, uuid, text), public._etat_caisse(uuid, date, date),
  public._poids_partage(uuid, uuid, date, date, text), public._repartition(uuid, uuid, date, date, text, bigint),
  public._distribuer(uuid, uuid, date, date, text, uuid, text, bigint), public._verifier_fermeture(public.caisses),
  public.regler_exercice(uuid, date, integer), public.apercu_cloture(uuid, uuid, date, text),
  public.cloturer_caisse(uuid, uuid, text, text, uuid, text, date, text, uuid, text),
  public.cloturer_exercice(uuid, date, jsonb, text, uuid, text),
  public.rouvrir_caisse(uuid, uuid, uuid, text), public.rouvrir_exercice(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.regler_exercice(uuid, date, integer), public.apercu_cloture(uuid, uuid, date, text),
  public.cloturer_caisse(uuid, uuid, text, text, uuid, text, date, text, uuid, text),
  public.cloturer_exercice(uuid, date, jsonb, text, uuid, text),
  public.rouvrir_caisse(uuid, uuid, uuid, text), public.rouvrir_exercice(uuid, uuid, text)
  to authenticated;
grant execute on all functions in schema public to service_role;
