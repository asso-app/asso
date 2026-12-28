-- ============================================================
-- 0016 — Objectif de caisse : un montant à atteindre, avec une date limite facultative
-- (ex. « Projet social : 500 000 F avant le 30 juin »). Purement informatif : il n'empêche aucune opération.
-- Les droits sont ceux de la table caisses (lecture : toute l'association ; écriture : l'admin).
-- La sauvegarde et la restauration le reprennent d'office (toutes les colonnes sont recopiées).
-- ============================================================
alter table public.caisses
  add column objectif integer check (objectif is null or objectif > 0),
  add column objectif_date date;
alter table public.caisses
  add constraint caisses_objectif_date check (objectif_date is null or objectif is not null);
