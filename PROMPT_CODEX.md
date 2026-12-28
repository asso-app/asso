# Prompt Codex : plateforme de pilotage d'associations (modèle « Graines d'avenir »)

## 1. Contexte

Je veux une application web mobile (PWA installable sur Android et iPhone) pour gérer des associations communautaires en Afrique centrale : associations villageoises, réunions de femmes, tontines, groupes d'entraide.

La première association est **Graines d'avenir – Femmes et filles d'Okong** (Cameroun). Le fichier `index.html` joint est un prototype fonctionnel : il sert de référence pour les écrans, la logique métier, les textes et le design. Reprends son fonctionnement, mais reconstruis l'application proprement avec un vrai backend.

L'application doit être **multi-associations** dès le départ : chaque association crée son espace, le personnalise (nom, logo, couleurs, caisses, montants) et ses données sont strictement séparées de celles des autres.

Langue de l'interface : **français** uniquement pour l'instant (prévoir les textes dans un fichier de traduction pour ajouter l'anglais plus tard). Monnaie par défaut : **FCFA**, affichée « 25 000 F » (configurable par association).

## 2. Stack technique

- **Front** : Vite + React + TypeScript, Tailwind CSS, PWA (manifest + service worker via `vite-plugin-pwa`).
- **Backend** : Supabase (Postgres, Auth, Storage pour les logos, Edge Functions).
- **Sécurité** : Row Level Security (RLS) activée sur **toutes** les tables. Aucune donnée lisible par le rôle anonyme.
- **Exports** : CSV (séparateur `;`, BOM UTF-8 pour Excel) et PDF (fiche membre, rapport de séance).
- **Hébergement** : Vercel ou Netlify pour le front.
- Code lisible, commenté en français, structuré en modules (un dossier par module métier).

## 3. Rôles et accès

| Rôle | Qui | Ce qu'il peut faire |
|---|---|---|
| **Super-admin plateforme** | Moi (créatrice de l'appli) | Voir la liste des associations, activer/suspendre un espace, aucun accès aux données financières des associations sauf si l'admin m'invite |
| **Admin d'association** | La personne qui gère l'association (pour Graines d'avenir : moi) | Tout créer, modifier, supprimer dans SON association. Peut nommer un ou deux co-admins |
| **Membre** | Chaque maman inscrite | Lecture seule : infos communes + SA fiche uniquement. Export de sa fiche |
| **Anonyme** | Toute personne sans code | Voit uniquement l'écran de connexion. Rien d'autre |

### Connexion des admins
E-mail + mot de passe (Supabase Auth), avec réinitialisation par e-mail.

### Connexion des membres (simple, pensée pour des mamans)
1. Elle choisit son association (via un lien propre à l'association, ex. `/a/graines-davenir`, pour ne pas avoir à chercher).
2. Elle choisit son nom dans la liste OU saisit son numéro de téléphone.
3. Elle tape un **code PIN à 4 chiffres**.

Règles de sécurité obligatoires :
- PIN attribué **aléatoirement** par l'admin (bouton « Générer »), codes évidents exclus (0000, 1111…, 1234, 4321, années 1950-2030).
- PIN stocké **haché** (bcrypt ou argon2), jamais en clair après l'affichage initial à l'admin.
- **Blocage 30 minutes après 5 essais ratés** pour ce compte, géré côté serveur.
- Vérification dans une **Edge Function** qui délivre une session (JWT) liée à `member_id` et `association_id`.
- Session conservée **30 jours** sur l'appareil, bouton « Se déconnecter ».
- L'admin peut **régénérer** un PIN à tout moment (l'ancien devient invalide).
- La liste des noms à l'étape 2 n'affiche que les prénoms + initiale du nom, pas les téléphones.

### Ce que voit une membre connectée
- Infos communes : activités et calendrier, projets, totaux de chaque caisse, rapports de séance (si l'admin l'autorise dans les réglages), classement de la cotisation (rang et nom, sans montants individuels des autres).
- **Sa fiche** : ses versements par caisse, son solde d'épargne, son rang de cotisation, ses présences aux séances, ses frais d'inscription.
- Bouton **« Exporter ma fiche »** (PDF et CSV).
- Elle ne voit **jamais** la fiche, le téléphone ou l'épargne d'une autre membre.

## 4. Création et personnalisation d'une association (assistant de démarrage)

Quand un nouvel admin crée un compte, un assistant en 5 étapes, simple et visuel :

1. **Identité** : nom de l'association, sous-titre (ex. « Femmes et filles d'Okong »), ville / village, pays, devise.
2. **Logo et couleurs** : import du logo (PNG/JPG, recadrage carré). L'appli **propose automatiquement 3 couleurs** extraites du logo (couleur principale, secondaire, accent), modifiables. Aperçu en direct de l'en-tête et du tableau de bord.
3. **Caisses** : liste pré-remplie, modifiable (renommer, ajouter, supprimer, réordonner) :
   - Cotisation (type **tontine** : avec classement des bénéficiaires)
   - Caisse secours (type **simple**)
   - Caisse développement (type **simple**)
   - Caisse épargne (type **épargne individuelle** : solde suivi par membre)
   - Inscriptions (type **simple**, alimentée par les frais d'inscription)
   - Pour chaque caisse : nom, type, couleur, montant habituel par membre et par séance.
4. **Règles** : frais d'inscription, fréquence des séances (hebdo, bimensuelle, mensuelle), lieu habituel, qualités des membres (ex. « Native », « Épouse », « Sympathisante », liste modifiable), rôles du bureau (liste modifiable).
5. **Démarches** : choix d'un modèle de démarches administratives (voir §6.7) ou liste vide.

Tous ces réglages restent modifiables ensuite dans l'onglet **Réglages**.

Graines d'avenir est créée via cet assistant avec : nom « Graines d'avenir », sous-titre « Femmes et filles d'Okong », caisses ci-dessus, qualités « Native d'Okong / Épouse / Sympathisante ».

## 5. Modèle de données (Postgres)

Toutes les tables métier ont `id uuid`, `association_id uuid` (clé étrangère, indexée), `created_at`, `updated_at`. RLS : un admin n'accède qu'aux lignes de son `association_id` ; une membre n'accède qu'en lecture aux lignes communes de son association et à ses propres lignes.

- `associations` : nom, sous_titre, slug, ville, pays, devise, logo_url, couleur_principale, couleur_secondaire, couleur_accent, frais_inscription, frequence_seances, lieu_habituel, qualites (jsonb), roles_bureau (jsonb), options (jsonb : rapports visibles par les membres, etc.), statut (active / suspendue).
- `association_admins` : user_id, association_id, rôle (admin, co-admin).
- `caisses` : nom, type (`tontine` | `simple` | `epargne`), couleur, montant_defaut, ordre, active.
- `membres` : nom, telephone, qualite, role_bureau, date_adhesion, active, pin_hash, pin_essais_rates, pin_bloque_jusqua, inscription_id.
- `inscriptions` : nom, telephone, qualite, marraine, date_demande, frais, payee (bool), date_paiement, operation_id, validee (bool), date_validation, statut (`en_attente` | `validee` | `refusee`), membre_id, notes.
- `operations` : date, caisse_id, sens (`entree` | `sortie`), membre_id (nullable), libelle, montant (entier, en unités de la devise), numero_piece, seance_id (nullable).
- `tours` (classement tontine) : caisse_id, rang, membre_id, date_prevue, date_remise, montant_remis, statut (`a_venir` | `servie`).
- `seances` : date, lieu, presidee_par, redige_par, ordre_du_jour, deroulement, decisions, divers, prochaine_seance.
- `presences` : seance_id, membre_id, statut (`presente` | `excusee` | `absente`).
- `activites` : titre, date, lieu, responsable, budget, statut (`a_planifier` | `en_preparation` | `realisee` | `annulee`), notes.
- `projets` : titre, objectif, responsable, budget, echeance, avancement (0-100), statut (`idee` | `en_cours` | `en_pause` | `termine`).
- `demarches` : titre, dossier (texte libre, ex. « Légalisation association », « GIC »), ordre, echeance, fait (bool), notes.
- `journal_audit` : qui, quoi, quand, avant/après (pour toute modification financière).

## 6. Modules et écrans

Navigation : barre d'onglets en pastilles, **collante en haut** au défilement, défilable horizontalement sur mobile. En-tête : logo en médaillon rond, nom de l'association, sous-titre, date du jour.

### 6.1 Tableau de bord
- Grande carte (couleur principale) : **solde total** + solde de chaque caisse avec une barre.
- Carte accent : **prochaine bénéficiaire de la cotisation** (nom en grand, rang, date). Si tous les rangs sont servis : « Tous les rangs servis ». Si aucun classement : « Classement à établir ».
- **4 raccourcis** : Saisir les versements, Nouvelle inscription, Rapport de séance, Autre opération.
- Indicateurs avec icônes : membres actives (+ inscriptions en cours), entrées de l'année, prochaine séance, étapes administratives faites.
- Blocs : prochaines activités, avancement des démarches (par dossier, prochaine étape), projets (barres d'avancement).
- Vue membre : même tableau de bord en lecture seule + carte « Ma fiche ».

### 6.2 Membres et inscriptions
- **Inscriptions** : une candidate devient membre **uniquement quand son inscription est validée ET payée**, dans n'importe quel ordre.
  - Bouton « Encaisser » : crée une opération d'entrée dans la caisse Inscriptions, marque payée.
  - Bouton « Valider » : marque validée.
  - Quand les deux sont vrais : création automatique de la fiche membre, rattachement de l'opération au membre, génération proposée du PIN.
  - Boutons Refuser / Rouvrir, Modifier, Supprimer.
- **Liste des membres** : recherche, nom, qualité, rôle, téléphone, rang de cotisation, total cotisé dans l'année, solde épargne, statut actif/inactif. Actions : + Opération, Modifier, Générer/Régénérer le PIN, Supprimer.
- Bouton « Ajout direct (fondatrice) » pour les membres déjà en place au lancement.

### 6.3 Trésorerie
- Une carte par caisse (solde, total entrées, total sorties) + carte total.
- **Classement tontine** (pour chaque caisse de type tontine) : rang, bénéficiaire, date, montant remis, statut (Servie / Prochaine / À venir). Quand un tour passe à « Servie », le montant remis est **automatiquement compté comme sortie** de cette caisse.
- **Épargne par membre** (caisses de type épargne) : versé, retiré, solde.
- **Journal** : filtres par caisse, membre, année ; totaux du filtre ; modifier / supprimer chaque ligne.
- Toute modification ou suppression d'une opération est tracée dans `journal_audit`.

### 6.4 Saisie des versements d'une séance
Dialogue plein écran pensé pour le jour de la réunion :
- Date, bénéficiaire du jour (premier rang non servi présélectionné), montant remis (par défaut = total collecté pour la caisse tontine, modifiable).
- Tableau : une ligne par membre active, une colonne par caisse active, pré-rempli avec le montant habituel. Champs vides ou 0 = rien versé.
- Totaux par colonne en direct.
- Enregistrement en une seule transaction : une opération par montant > 0, rattachée à la séance du jour, + mise à jour du tour servi.

### 6.5 Séances (rapports)
- Formulaire : date, lieu (pré-rempli), présidée par, rédigé par, **présences** membre par membre (Présente / Excusée / Absente, bouton « Toutes présentes »), ordre du jour, déroulement, décisions et résolutions, divers, prochaine séance.
- Le rapport intègre **automatiquement les finances du jour** : collecté par caisse, bénéficiaire et montant remis, sorties.
- Liste des rapports en cartes : date, taux de présence, collecté, extrait des décisions.
- Actions : Voir, **Copier le texte (format WhatsApp)**, **Télécharger en PDF** (avec logo et couleurs de l'association), Modifier, Supprimer.

### 6.6 Activités et calendrier
Liste groupée par mois (« Date à fixer » en dernier), statut en pastille, lieu, responsable, budget, notes.
Pour Graines d'avenir, données initiales : Fête de la jeunesse (11 février), Journée internationale des droits des femmes (8 mars), Tournoi de football des grandes vacances, Journée de l'excellence, Arbre de Noël, Présentation du projet aux autorités et aux élites du village.

### 6.7 Projets
Cartes avec objectif, responsable, budget, échéance, barre d'avancement, statut.
Graines d'avenir : « Okong, hub agricole et agropastoral ».

### 6.8 Démarches administratives
Listes à cocher par dossier, avec barre de progression, notes, échéance.
Modèles proposés à l'assistant (à confirmer auprès des administrations, l'appli doit l'indiquer) :
- **Cameroun – Légalisation d'une association** (loi n° 90/053 du 19 décembre 1990) : AG constitutive et statuts ; PV et liste du bureau ; déclaration signée (demande timbrée) ; dépôt à la préfecture du département du siège ; retrait du récépissé ; ouverture d'un compte.
- **Cameroun – GIC** (loi n° 92/006 du 14 août 1992) : définir l'activité commune ; AG constitutive, statuts, délégué ; registre des membres ; demande timbrée au service départemental Coop/GIC du MINADER ; dépôt du dossier ; certificat d'inscription au registre Coop/GIC ; carte de contribuable (NIU).
- Liste vide (pour les autres pays).

### 6.9 Réglages et données
- Tous les réglages de l'assistant (§4).
- Exports CSV : membres, inscriptions, mouvements des caisses, classement, épargne par membre, rapports de séances, activités, projets, démarches.
- **Sauvegarde complète** (fichier JSON) et **restauration** (admin seulement, avec confirmation).
- Gestion des co-admins.

## 7. Design

Reprendre le style du prototype :
- Fond crème clair, couleur principale (vert profond pour Graines d'avenir), vert feuille secondaire, ocre en accent.
- Titres en **Playfair Display**, texte en **DM Sans** (polices embarquées localement pour le hors ligne).
- Cartes arrondies (16-20 px), boutons de 44 px minimum, champs de 16 px (pas de zoom sur iPhone), focus visible.
- Mode sombre automatique.
- Les couleurs de chaque association viennent de ses réglages (variables CSS), le logo est affiché en médaillon, dans l'icône de l'appli (manifest généré par association) et dans les PDF.
- États vides avec une petite icône de pousse et un message qui dit quoi faire.
- Mobile d'abord : tout doit être confortable sur un écran de 360 px.

## 8. Hors connexion

- Consultation hors ligne des dernières données synchronisées (cache local IndexedDB).
- Saisie hors ligne des versements et des rapports de séance : mise en file d'attente locale, synchronisation automatique au retour du réseau, indicateur clair « 3 saisies en attente d'envoi ».
- Jamais de perte silencieuse : en cas de conflit, garder les deux versions et demander à l'admin.

## 9. Monétisation (prévoir l'architecture, pas forcément l'implémenter tout de suite)

- Formule gratuite (ex. jusqu'à 30 membres) et formule payante (membres illimités, PDF personnalisés, co-admins).
- Paiement par Mobile Money (Orange Money, MTN MoMo) via un agrégateur (ex. CinetPay, NotchPay) : prévoir une table `abonnements` et un statut par association.

## 10. Critères d'acceptation (à tester)

1. En navigation privée, sans connexion : seul l'écran de connexion s'affiche ; aucune requête ne renvoie de données (vérifier dans l'onglet réseau).
2. Une membre connectée ne peut lire ni la fiche ni l'épargne d'une autre membre, même en appelant l'API directement.
3. Une membre ne peut rien modifier (toute écriture refusée par la RLS).
4. 5 PIN faux : compte bloqué 30 minutes.
5. Inscription payée mais non validée : pas de fiche membre. Validée et payée : fiche créée une seule fois.
6. Tour marqué « Servie » : le solde de la caisse tontine baisse du montant remis.
7. Saisie d'une séance avec 20 membres et 4 caisses : enregistrement en moins de 3 secondes, totaux justes.
8. Le rapport de séance reprend exactement les montants saisis à cette date.
9. Deux associations différentes ne voient jamais les données l'une de l'autre.
10. L'appli s'installe sur Android et s'ouvre hors ligne.

## 11. Ordre de livraison

1. Base Supabase (tables, RLS, Edge Function PIN) + authentification admin et membre.
2. Assistant de création d'association + réglages + thème dynamique.
3. Membres et inscriptions, trésorerie, saisie de séance.
4. Rapports de séance, activités, projets, démarches.
5. Exports CSV/PDF, sauvegarde/restauration, PWA et hors ligne.
6. Espace super-admin et préparation de la monétisation.

À chaque étape : liste ce que tu as fait, comment le tester, et les points sur lesquels tu as dû faire un choix.
