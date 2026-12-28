/**
 * Identité NEUTRE de la plateforme : ce que voit quelqu'un qui n'est rattaché à aucune association
 * (accueil, écran de connexion, onglet, icône d'installation par défaut).
 * Dès qu'une association est reconnue, son nom, son logo et ses couleurs prennent le relais (lib/theme.ts, lib/manifeste.ts).
 * Pour rebaptiser la plateforme : changer `nom` ici, puis le titre de index.html et le nom du manifeste de vite.config.ts
 * (un test vérifie que les trois restent identiques).
 */
export const PLATEFORME = {
  nom: 'Asso',
  couleurs: { principale: '#2563c9', secondaire: '#3f73cf', accent: '#ff7a59' },
} as const;
