/**
 * Adresse de base du site. À la racine d'un domaine : « ». Dans un sous-dossier (ex. GitHub Pages :
 * https://nom.github.io/asso/) : « /asso ». Définie à la construction (variable VITE_BASE, voir vite.config.ts).
 */
export const BASE: string = (import.meta.env.BASE_URL as string).replace(/\/$/, '');

/** Adresse complète du site, sans « / » final : https://nom.github.io/asso */
export const racineSite = () => `${window.location.origin}${BASE}`;

/** Lien que les membres utilisent pour entrer dans leur association. */
export const lienMembres = (slug: string) => `${racineSite()}/a/${slug}`;
