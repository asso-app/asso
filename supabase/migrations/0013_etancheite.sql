-- ============================================================
-- 0013 — Étanchéité entre associations (durcissement) et identité neutre
--
--  • Stockage : les logos restent lisibles par leur adresse exacte (écran de connexion), mais plus
--    AUCUNE liste n'est possible : on ne peut plus énumérer les dossiers (= les associations) du bucket.
--  • Couleurs par défaut des nouvelles associations : palette neutre de la plateforme
--    (les associations existantes gardent les leurs).
-- ============================================================

-- Lecture publique d'un fichier par son adresse (bucket public) : inchangée, elle ne passe pas par cette politique.
-- Ce qui disparaît : le droit de LISTER / chercher dans le bucket pour l'anonyme et pour les autres associations.
drop policy if exists logos_lecture on storage.objects;
create policy logos_lecture on storage.objects for select to authenticated
  using (bucket_id = 'logos' and public.admin_du_dossier(name));

alter table public.associations
  alter column couleur_principale set default '#2f4858',
  alter column couleur_secondaire set default '#5f8a9b',
  alter column couleur_accent set default '#d08c3a';
