-- ============================================================
-- 0014 — Un nom de caisse par association (sans tenir compte des majuscules ni des espaces autour)
-- Les doublons éventuels déjà présents sont renommés « Nom (2) », « Nom (3) »… pour que l'index puisse être créé.
-- ============================================================
update public.caisses c set nom = c.nom || ' (' || d.n || ')'
from (
  select id, row_number() over (partition by association_id, lower(trim(nom)) order by created_at, id) as n
  from public.caisses
) d
where d.id = c.id and d.n > 1;

create unique index caisses_nom_unique on public.caisses (association_id, lower(trim(nom)));
