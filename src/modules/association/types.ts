export type TypeCaisse = 'tontine' | 'simple' | 'epargne' | 'amendes';
export type Frequence = 'hebdo' | 'bimensuelle' | 'mensuelle';

export interface OptionsAssociation {
  assistant_termine?: boolean;
  rapports_visibles_membres?: boolean;
  liste_noms_connexion?: boolean;
}

export interface Association {
  id: string;
  nom: string;
  sous_titre: string | null;
  slug: string;
  ville: string | null;
  pays: string | null;
  devise: string;
  logo_url: string | null;
  couleur_principale: string;
  couleur_secondaire: string;
  couleur_accent: string;
  inscription_payante: boolean;
  frais_inscription: number;
  /** Taux annuel (%) servi sur l'épargne. */
  taux_epargne: number;
  /** Valeurs proposées à chaque nouvel emprunt. */
  taux_emprunt: number;
  unite_taux_emprunt: 'mois' | 'an';
  duree_emprunt_mois: number;
  /** Durée d'un exercice, en mois (12, 15, 18…). */
  duree_exercice_mois: number;
  /** Durée du mandat du bureau, en mois (24 par défaut). */
  duree_mandat_mois: number;
  /** Début et fin prévue du mandat en cours (null tant qu'ils ne sont pas renseignés). */
  mandat_debut: string | null;
  mandat_fin: string | null;
  frequence_seances: Frequence;
  lieu_habituel: string | null;
  qualites: string[];
  roles_bureau: string[];
  options: OptionsAssociation;
  statut: 'active' | 'suspendue';
}

export interface Caisse {
  id: string;
  association_id: string;
  nom: string;
  type: TypeCaisse;
  couleur: string;
  montant_defaut: number;
  ordre: number;
  active: boolean;
  /** Date de fermeture définitive (projet réalisé, fin d'exercice) ; null = caisse ouverte. */
  cloturee_le: string | null;
  /** Montant à atteindre (informatif) et date limite facultative. */
  objectif: number | null;
  objectif_date: string | null;
}

export interface Demarche {
  id: string;
  dossier: string | null;
  titre: string;
  ordre: number;
  fait: boolean;
}

/** Props communes des sections de l'assistant et des Réglages. */
export interface PropsSection {
  assoc: Association;
  /** Appelée après un enregistrement réussi, avec l'association à jour. */
  onSaved: (a: Association) => void;
  libelle: string;
  /** Bouton « Retour » (assistant uniquement). */
  onRetour?: () => void;
}
