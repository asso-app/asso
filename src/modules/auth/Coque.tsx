import type { ReactNode } from 'react';
import { configurationPresente } from '../../lib/supabase';
import { t } from '../../i18n/fr';
import { LogoAsso } from '../../components/LogoAsso';

/** Cadre commun des écrans de connexion : centré, confortable dès 360 px. */
export function Coque({ children, entete }: { children: ReactNode; entete?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-5 px-4 py-8">
      {entete}
      {!configurationPresente && (
        <p role="alert" className="carte text-sm text-erreur">{t.config.manquante}</p>
      )}
      {children}
    </main>
  );
}

/** Marque de la plateforme (trois personnes, pièces, main ouverte), aux couleurs de l'association ou de la plateforme. */
export function MarquePlateforme({ taille = 56 }: { taille?: number }) {
  return <LogoAsso taille={taille} />;
}
