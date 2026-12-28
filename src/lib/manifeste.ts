import { racineSite } from './base';
// Manifeste de l'appli générée à la volée pour chaque association : son nom, ses couleurs, son logo (spec §7).
// Le navigateur lit ce manifeste au moment de proposer l'installation.
import type { Marque } from './theme';
import { PLATEFORME } from './plateforme';

export function construireManifeste(m: Marque & { slug: string }, origine: string): Record<string, unknown> {
  const icones = m.logo_url
    ? [{ src: m.logo_url, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: `${origine}/icon-192.png`, sizes: '192x192', type: 'image/png' }]
    : [{ src: `${origine}/icon-192.png`, sizes: '192x192', type: 'image/png' }, { src: `${origine}/icon-512.png`, sizes: '512x512', type: 'image/png' }];
  return {
    name: m.sous_titre ? `${m.nom} – ${m.sous_titre}` : m.nom, short_name: m.nom.slice(0, 12), lang: 'fr', display: 'standalone',
    start_url: `${origine}/`, scope: `${origine}/`, background_color: '#f4f8ff', theme_color: m.couleur_principale,
    icons: [...icones, { src: `${origine}/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  };
}

let dernierUrl: string | null = null;
let hrefInitial: string | null = null;
export function appliquerManifeste(m: Marque & { slug: string }) {
  const doc = document;
  doc.title = m.nom;
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', m.couleur_principale);
  const corps = JSON.stringify(construireManifeste(m, racineSite()));
  const url = URL.createObjectURL(new Blob([corps], { type: 'application/manifest+json' }));
  let lien = doc.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!lien) { lien = doc.createElement('link'); lien.rel = 'manifest'; doc.head.appendChild(lien); }
  if (hrefInitial === null) hrefInitial = lien.getAttribute('href') ?? '';
  lien.href = url;
  if (dernierUrl) URL.revokeObjectURL(dernierUrl);
  dernierUrl = url;
}

/** Retour à l'identité neutre de la plateforme (déconnexion, page sans association). */
export function reinitialiserManifeste() {
  const doc = document;
  doc.title = PLATEFORME.nom;
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', PLATEFORME.couleurs.principale);
  const lien = doc.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (lien && hrefInitial) lien.setAttribute('href', hrefInitial);
  if (dernierUrl) { URL.revokeObjectURL(dernierUrl); dernierUrl = null; }
}
