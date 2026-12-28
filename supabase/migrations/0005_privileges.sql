-- ============================================================
-- 0005 — Verrouillage des privilèges (ceinture ET bretelles avec la RLS)
-- À rejouer en fin de toute future migration qui ajoute tables ou fonctions.
-- ============================================================

-- Anonyme : aucun accès direct à aucune table.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Connectés : pas de TRUNCATE, pas de déclencheurs ; secrets et journaux fermés.
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke all on public.membre_secrets from authenticated;
revoke all on public.plateforme_admins from authenticated;
revoke insert, update, delete on public.journal_audit from authenticated;
revoke insert, update, delete on public.abonnements from authenticated;
revoke insert, delete on public.associations from authenticated;

-- Fonctions : par défaut PostgreSQL les ouvre à tout le monde (PUBLIC). On ferme tout…
revoke execute on all functions in schema public from public, anon, authenticated;

-- …puis on rouvre précisément ce qui sert.
-- Aides d'identité : appelées par les politiques RLS avec les droits de l'appelant.
grant execute on function
  public.jwt_est_membre(), public.mon_membre_id(), public.mon_association_membre(),
  public.est_membre_de(uuid), public.est_bureau_de(uuid), public.est_admin_de(uuid),
  public.est_admin_principal_de(uuid), public.peut_tout_lire(uuid), public.est_super_admin(),
  public.admin_du_dossier(text)
  to authenticated, anon;   -- anon : nécessaire à l'évaluation des politiques storage (lecture publique)

-- Écran de connexion (sans compte)
grant execute on function public.infos_connexion(text), public.liste_connexion(text) to anon, authenticated;

-- Fonctions réservées aux utilisateurs connectés (chacune re-vérifie les droits en interne)
grant execute on function
  public.generer_pin(uuid), public.creer_association(text, text, text, text, text, text),
  public.totaux_caisses(uuid), public.classement_cotisation(uuid, uuid),
  public.liste_associations_plateforme(), public.changer_statut_association(uuid, text)
  to authenticated;

-- Vérification du PIN : UNIQUEMENT l'Edge Function (clé service_role, jamais exposée au navigateur)
grant execute on function public.connexion_membre(text, uuid, text, text) to service_role;
grant execute on all functions in schema public to service_role;
