import { PLATEFORME } from '../lib/plateforme';
// Tous les textes de l'interface. Pour ajouter l'anglais plus tard :
// créer en.ts avec les mêmes clés et choisir le dictionnaire dans t().
export const fr = {
  app: { nom: PLATEFORME.nom, chargement: 'Chargement…', retour: 'Retour', deconnexion: 'Se déconnecter' },
  accueil: {
    titre: 'Bienvenue',
    texte: "Pour entrer dans votre association, ouvrez le lien que votre responsable vous a envoyé.",
    lienAdmin: 'Je gère une association',
  },
  admin: {
    titre: 'Espace responsable',
    email: 'Adresse e-mail',
    motDePasse: 'Mot de passe',
    connexion: 'Me connecter',
    oublie: 'Mot de passe oublié ?',
    envoye: 'Si cette adresse existe, un e-mail de réinitialisation vient de partir.',
    reinit: 'Envoyer le lien de réinitialisation',
    erreur: 'Adresse e-mail ou mot de passe incorrect.',
    reseau: 'Pas de connexion pour le moment. Réessayez dans un instant.',
    nouveauMdp: 'Choisissez un nouveau mot de passe',
    enregistrer: 'Enregistrer',
    mdpCourt: '8 caractères minimum.',
    mdpChange: 'Mot de passe modifié.',
    pasDeCompte: 'Pas encore de compte ? Créer mon compte',
    creer: 'Créer mon compte',
    titreCreer: 'Créer mon compte',
    confirmerMdp: 'Répétez le mot de passe',
    aideCreer: 'Pour gérer une association (trésorerie, membres, séances). Les membres, eux, entrent avec le lien et le code que vous leur donnez : pas de compte à créer.',
    confirmationEnvoyee: 'Un e-mail de confirmation vient de partir. Ouvrez-le, cliquez sur le lien, puis revenez vous connecter ici. Pensez à regarder dans les courriers indésirables.',
    dejaUnCompte: 'J’ai déjà un compte',
  },
  membre: {
    introNom: 'Qui êtes-vous ?',
    choisirNom: 'Choisissez votre nom',
    ouTelephone: 'Je préfère saisir mon numéro de téléphone',
    ouListe: 'Je préfère choisir mon nom dans la liste',
    telephone: 'Votre numéro de téléphone',
    continuer: 'Continuer',
    introPin: 'Votre code secret',
    pinAide: 'Tapez les 4 chiffres de votre code.',
    effacer: 'Effacer',
    pinFaux: (n: number | null) =>
      n != null ? `Code ou nom incorrect. Il vous reste ${n} essai${n > 1 ? 's' : ''}.` : 'Code ou nom incorrect.',
    bloque: (heure: string) => `Trop d'essais. Réessayez vers ${heure}.`,
    liensInconnu: "Ce lien ne fonctionne pas. Demandez-le à votre responsable.",
    reseau: 'Pas de connexion pour le moment. Réessayez dans un instant.',
    pasDeListe: 'Entrez votre numéro de téléphone pour vous connecter.',
  },
  connecte: {
    titreAdmin: 'Espace responsable',
    titreMembre: 'Mon espace',
    bientot: "L'assistant de création et le tableau de bord arrivent aux prochaines étapes.",
    bureau: 'Accès bureau : vous pourrez consulter toute l’association.',
    badgeBureau: 'Accès bureau (lecture seule)',
  },
  config: {
    manquante: "L'application n'est pas encore reliée à Supabase (fichier .env manquant).",
  },
};

export const t = fr;
