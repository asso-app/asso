-- Nouvelle identité neutre de la plateforme : Azur & Corail (remplace l'ardoise / ocre).
-- Les associations qui n'ont jamais choisi leurs propres couleurs (elles portent encore les anciennes valeurs par défaut)
-- passent aux nouvelles ; celles qui ont personnalisé leurs couleurs (logo, réglages) ne sont pas touchées.
alter table public.associations
  alter column couleur_principale set default '#2563c9',
  alter column couleur_secondaire set default '#3f73cf',
  alter column couleur_accent set default '#ff7a59';

update public.associations
   set couleur_principale = '#2563c9', couleur_secondaire = '#3f73cf', couleur_accent = '#ff7a59'
 where lower(couleur_principale) = '#2f4858' and lower(couleur_secondaire) = '#5f8a9b' and lower(couleur_accent) = '#d08c3a';
