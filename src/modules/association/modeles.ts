// Modèles de démarches administratives proposés par l'assistant.
// ⚠ À confirmer auprès des administrations : l'appli l'indique à l'écran.
export interface ModeleDemarches {
  id: string;
  titre: string;
  reference: string;
  etapes: string[];
}

export const MODELES_DEMARCHES: ModeleDemarches[] = [
  {
    id: 'cm-association',
    titre: 'Cameroun – Légalisation d’une association',
    reference: 'Loi n° 90/053 du 19 décembre 1990',
    etapes: [
      'Assemblée générale constitutive et adoption des statuts',
      'Procès-verbal et liste du bureau',
      'Déclaration signée (demande timbrée)',
      'Dépôt à la préfecture du département du siège',
      'Retrait du récépissé',
      'Ouverture d’un compte',
    ],
  },
  {
    id: 'cm-gic',
    titre: 'Cameroun – GIC (Groupe d’initiative commune)',
    reference: 'Loi n° 92/006 du 14 août 1992',
    etapes: [
      'Définir l’activité commune',
      'Assemblée générale constitutive, statuts, délégué',
      'Registre des membres',
      'Demande timbrée au service départemental Coop/GIC du MINADER',
      'Dépôt du dossier',
      'Certificat d’inscription au registre Coop/GIC',
      'Carte de contribuable (NIU)',
    ],
  },
];

export const AVERTISSEMENT_DEMARCHES =
  'Ces listes sont des modèles indicatifs. Vérifiez les pièces et les frais exacts auprès des administrations concernées.';

export const PAYS = ['Cameroun', 'Congo', 'République démocratique du Congo', 'Gabon', 'Tchad', 'Centrafrique', 'Guinée équatoriale', 'Autre'];
export const FREQUENCES = [
  { v: 'hebdo', l: 'Chaque semaine' }, { v: 'bimensuelle', l: 'Tous les 15 jours' }, { v: 'mensuelle', l: 'Chaque mois' },
] as const;
/** Couleurs proposées aux caisses ajoutées en cours de route (la première non utilisée est choisie). */
export const COULEURS_CAISSE = ['#2563c9', '#ff7a59', '#6a4bd6', '#08808c', '#c2255c', '#3ba4f5', '#ff9a62', '#7a8aa5', '#12a5a0', '#b5483a'];

export const TYPES_CAISSE = [
  { v: 'tontine', l: 'Tontine (avec classement)' }, { v: 'simple', l: 'Caisse simple' }, { v: 'epargne', l: 'Épargne individuelle' }, { v: 'amendes', l: 'Amendes (avec types d’amende)' },
] as const;
