-- ============================================================
-- 0001 — Schéma de données (modèle multi-associations)
-- Chaque table métier porte association_id. Les clés étrangères
-- sont COMPOSITES (id, association_id) : il est impossible, même
-- par erreur, de relier une opération de l'association A à une
-- caisse ou une membre de l'association B.
-- ============================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- Mise à jour automatique de updated_at ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- Plateforme ----------
-- Super-admin de la plateforme (créatrice de l'appli). Se remplit à la main en SQL.
create table public.plateforme_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.associations (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (length(trim(nom)) > 0),
  sous_titre text,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 50),
  ville text,
  pays text,
  devise text not null default 'FCFA',
  logo_url text,
  couleur_principale text not null default '#1f5a3a' check (couleur_principale ~ '^#[0-9a-fA-F]{6}$'),
  couleur_secondaire text not null default '#5fa35a' check (couleur_secondaire ~ '^#[0-9a-fA-F]{6}$'),
  couleur_accent text not null default '#c8892b' check (couleur_accent ~ '^#[0-9a-fA-F]{6}$'),
  frais_inscription integer not null default 0 check (frais_inscription >= 0),
  frequence_seances text not null default 'mensuelle' check (frequence_seances in ('hebdo','bimensuelle','mensuelle')),
  lieu_habituel text,
  qualites jsonb not null default '[]'::jsonb,
  roles_bureau jsonb not null default '[]'::jsonb,
  -- options : rapports_visibles_membres, liste_noms_connexion, ...
  options jsonb not null default '{"rapports_visibles_membres": false, "liste_noms_connexion": true}'::jsonb,
  statut text not null default 'active' check (statut in ('active','suspendue')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.association_admins (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin','co_admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (association_id, user_id)
);
create index on public.association_admins (user_id);

-- ---------- Tables métier ----------
create table public.caisses (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  nom text not null,
  type text not null check (type in ('tontine','simple','epargne')),
  couleur text not null default '#1f5a3a' check (couleur ~ '^#[0-9a-fA-F]{6}$'),
  montant_defaut integer not null default 0 check (montant_defaut >= 0),
  ordre integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id)
);
create index on public.caisses (association_id);

create table public.membres (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  nom text not null check (length(trim(nom)) > 0),
  telephone text,
  -- 9 derniers chiffres : sert à retrouver une membre par son numéro à la connexion
  telephone_norm text generated always as (right(regexp_replace(coalesce(telephone, ''), '\D', '', 'g'), 9)) stored,
  qualite text,
  role_bureau text,
  -- Accès complet en lecture (présidente, secrétaire, trésorier…). Décidé par l'admin.
  acces_bureau boolean not null default false,
  date_adhesion date,
  active boolean not null default true,
  inscription_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id)
);
create index on public.membres (association_id);
create index on public.membres (association_id, telephone_norm);

-- Secrets de connexion : table À PART, sans AUCUNE politique RLS pour les
-- clients (ni membre, ni admin, ni bureau). Seules les fonctions
-- SECURITY DEFINER et le rôle service_role y accèdent. Ainsi un hash de PIN
-- ne peut jamais sortir par l'API, même par erreur de politique ailleurs.
create table public.membre_secrets (
  membre_id uuid primary key,
  association_id uuid not null,
  pin_hash text,
  pin_version integer not null default 0,        -- change à chaque (re)génération : invalide les anciennes sessions
  pin_essais_rates integer not null default 0,
  pin_bloque_jusqua timestamptz,
  pin_defini_le timestamptz,
  foreign key (membre_id, association_id) references public.membres(id, association_id) on delete cascade
);

create table public.inscriptions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  nom text not null,
  telephone text,
  qualite text,
  marraine text,
  date_demande date not null default current_date,
  frais integer not null default 0 check (frais >= 0),
  payee boolean not null default false,
  date_paiement date,
  operation_id uuid,
  validee boolean not null default false,
  date_validation date,
  statut text not null default 'en_attente' check (statut in ('en_attente','validee','refusee')),
  membre_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id),
  foreign key (membre_id, association_id) references public.membres(id, association_id) on delete set null (membre_id)
);
create index on public.inscriptions (association_id);

create table public.seances (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  date date not null,
  lieu text,
  presidee_par text,
  redige_par text,
  ordre_du_jour text,
  deroulement text,
  decisions text,
  divers text,
  prochaine_seance text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id)
);
create index on public.seances (association_id, date);

create table public.operations (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  date date not null default current_date,
  caisse_id uuid not null,
  sens text not null check (sens in ('entree','sortie')),
  membre_id uuid,
  libelle text,
  montant integer not null check (montant > 0),
  numero_piece text,
  seance_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id),
  foreign key (caisse_id, association_id) references public.caisses(id, association_id),
  foreign key (membre_id, association_id) references public.membres(id, association_id),
  foreign key (seance_id, association_id) references public.seances(id, association_id) on delete set null (seance_id)
);
create index on public.operations (association_id, date);
create index on public.operations (association_id, caisse_id);
create index on public.operations (association_id, membre_id);

-- Les liens inscription <-> opération sont ajoutés une fois les deux tables créées
alter table public.inscriptions
  add foreign key (operation_id, association_id) references public.operations(id, association_id) on delete set null (operation_id);
alter table public.membres
  add foreign key (inscription_id, association_id) references public.inscriptions(id, association_id) on delete set null (inscription_id);

create table public.tours (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  caisse_id uuid not null,
  rang integer not null check (rang > 0),
  membre_id uuid not null,
  date_prevue date,
  date_remise date,
  montant_remis integer check (montant_remis is null or montant_remis >= 0),
  statut text not null default 'a_venir' check (statut in ('a_venir','servie')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, association_id),
  unique (caisse_id, rang),
  foreign key (caisse_id, association_id) references public.caisses(id, association_id) on delete cascade,
  foreign key (membre_id, association_id) references public.membres(id, association_id) on delete cascade
);
create index on public.tours (association_id);

create table public.presences (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  seance_id uuid not null,
  membre_id uuid not null,
  statut text not null default 'absente' check (statut in ('presente','excusee','absente')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (seance_id, membre_id),
  foreign key (seance_id, association_id) references public.seances(id, association_id) on delete cascade,
  foreign key (membre_id, association_id) references public.membres(id, association_id) on delete cascade
);
create index on public.presences (association_id);

create table public.activites (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  titre text not null,
  date date,
  lieu text,
  responsable text,
  budget integer check (budget is null or budget >= 0),
  statut text not null default 'a_planifier' check (statut in ('a_planifier','en_preparation','realisee','annulee')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.activites (association_id);

create table public.projets (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  titre text not null,
  objectif text,
  responsable text,
  budget integer check (budget is null or budget >= 0),
  echeance date,
  avancement integer not null default 0 check (avancement between 0 and 100),
  statut text not null default 'idee' check (statut in ('idee','en_cours','en_pause','termine')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.projets (association_id);

create table public.demarches (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  titre text not null,
  dossier text,
  ordre integer not null default 0,
  echeance date,
  fait boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.demarches (association_id);

-- Journal d'audit : alimenté UNIQUEMENT par des déclencheurs (voir 0003)
create table public.journal_audit (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  table_nom text not null,
  ligne_id uuid,
  action text not null check (action in ('insert','update','delete')),
  acteur_user_id uuid,
  acteur_membre_id uuid,
  avant jsonb,
  apres jsonb,
  created_at timestamptz not null default now()
);
create index on public.journal_audit (association_id, created_at desc);

-- Monétisation (architecture prévue, pas encore utilisée par l'appli)
create table public.abonnements (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  formule text not null default 'gratuite' check (formule in ('gratuite','payante')),
  statut text not null default 'actif' check (statut in ('actif','expire','annule')),
  max_membres integer default 30,
  debut date not null default current_date,
  fin date,
  fournisseur text,              -- ex. cinetpay, notchpay
  reference_paiement text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.abonnements (association_id);

-- Déclencheurs updated_at sur toutes les tables qui portent la colonne
do $$
declare t text;
begin
  for t in
    select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'updated_at'
  loop
    execute format('create trigger trg_touch before update on public.%I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;
