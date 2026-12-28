-- ============================================================
-- 0004 — Stockage des logos
-- Bucket public en LECTURE (le logo s'affiche sur l'écran de connexion),
-- mais écriture réservée aux admins, dans le dossier <association_id>/.
-- SVG volontairement exclu (risque de scripts embarqués).
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png', 'image/jpeg'])
on conflict (id) do nothing;

-- « <uuid>/logo.png » → vrai si l'utilisateur est admin de cette association
create or replace function public.admin_du_dossier(p_chemin text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return public.est_admin_de(split_part(p_chemin, '/', 1)::uuid);
exception when others then
  return false;
end $$;

create policy logos_lecture on storage.objects for select to anon, authenticated
  using (bucket_id = 'logos');
create policy logos_ajout on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and public.admin_du_dossier(name));
create policy logos_modif on storage.objects for update to authenticated
  using (bucket_id = 'logos' and public.admin_du_dossier(name))
  with check (bucket_id = 'logos' and public.admin_du_dossier(name));
create policy logos_suppr on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and public.admin_du_dossier(name));
