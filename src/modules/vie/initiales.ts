import type { Activite, Projet } from './api';

/** Données de départ proposées à Graines d'avenir (à la demande de la responsable, jamais ajoutées toutes seules). */
export const ACTIVITES_INITIALES: Omit<Activite, 'id'>[] = [
  { titre: 'Fête de la jeunesse', date: null, lieu: null, responsable: null, budget: null, statut: 'a_planifier', notes: 'Le 11 février' },
  { titre: 'Journée internationale des droits des femmes', date: null, lieu: null, responsable: null, budget: null, statut: 'a_planifier', notes: 'Le 8 mars' },
  { titre: 'Tournoi de football des grandes vacances', date: null, lieu: null, responsable: null, budget: null, statut: 'a_planifier', notes: null },
  { titre: "Journée de l'excellence", date: null, lieu: null, responsable: null, budget: null, statut: 'a_planifier', notes: null },
  { titre: 'Arbre de Noël', date: null, lieu: null, responsable: null, budget: null, statut: 'a_planifier', notes: null },
  { titre: 'Présentation du projet aux autorités et aux élites du village', date: null, lieu: null, responsable: null, budget: null, statut: 'a_planifier', notes: null },
];
export const PROJETS_INITIAUX: Omit<Projet, 'id'>[] = [
  { titre: 'Okong, hub agricole et agropastoral', objectif: null, responsable: null, budget: null, echeance: null, avancement: 0, statut: 'idee' },
];

/** Proposé seulement aux associations dont le lien commence par « graines-d » (Graines d'avenir). */
export const proposeInitiales = (slug: string) => /^graines-d/.test(slug);
