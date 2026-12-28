# Graines d'avenir — plateforme de pilotage d'associations

Application web mobile (PWA) multi-associations. Cahier des charges : `PROMPT_CODEX.md`.

## État d'avancement

| Étape | Contenu | État |
|---|---|---|
| 1 | Base Supabase (tables, RLS, PIN) + Edge Function de connexion | **Faite côté base — tests de sécurité verts (`npm run test:db`)** |
| 1 | Écrans de connexion admin / membre | **Faits** (testés dans le navigateur contre le vrai SQL ; connexion admin non testée sans projet Supabase) |
| 2 | Assistant en 5 étapes, Réglages, thème dynamique (couleurs du logo) | **Fait** (testé dans le navigateur, faux serveur local) |
| 3 | Membres & inscriptions, trésorerie (caisses, classement tontine, épargne, journal), saisie des versements, tableau de bord, vues bureau / membre | **Fait** (180 tests base verts + essais navigateur sur faux serveur local) |
| 3 bis | Inscription payante ou gratuite, taux d'épargne (intérêts), emprunts avec taux, date limite et suivi des remboursements, visibles sur la fiche et à la saisie de séance | **Fait** (253 tests base verts + essais navigateur) |
| 4 | Rapports de séance (présences, finances du jour, copie WhatsApp), activités et calendrier, projets, démarches administratives, présences sur la fiche | **Fait** (321 tests base, 24 tests front, essais navigateur) — PDF du rapport : étape 5 |
| 5 | Exports CSV (9 listes) et PDF (fiche membre, rapport de séance), sauvegarde et restauration complètes, PWA installable, consultation hors ligne, saisies de versements et de rapports mises en file d'attente | **Fait** (357 tests base, 57 tests front, essais navigateur) |
| 5 bis | Amendes : types nommés (Retard, Manquement…) avec montant habituel et caisse, amendes infligées, paiements partiels ou immédiats, annulation, suivi sur la fiche, à la saisie de séance, dans les exports et la sauvegarde | **Fait** (460 tests base, 61 tests front, essais navigateur) |
| 6 | Espace plateforme (super-admin), co-admins par e-mail, formules gratuite / payante avec plafond de membres | **Fait** (517 tests base, 66 tests front, essais navigateur). Paiement Mobile Money : prévu, pas branché |

## Les 4 niveaux d'accès

| Qui | Voit | Peut modifier |
|---|---|---|
| Anonyme | Rien (écran de connexion seulement) | Rien |
| Membre (avec son PIN) | Infos communes + **sa** fiche uniquement | Rien |
| **Bureau** (présidente, secrétaire, trésorier — case « accès bureau » cochée par l'admin) | **Toute** son association, en lecture | Rien |
| Admin / co-admin (max. 2) | Toute son association | Tout, dans son association |
| Super-admin plateforme | Liste des associations : contact de l'admin, nombre de membres, formule, statut. **Aucune donnée financière, aucune fiche de membre** | Suspendre / réactiver, définir l'abonnement |

## Tests

`npm test` : tests unitaires (couleurs du logo, montants, liens). `npm run test:db` : sécurité de la base.

## Tester la base (aucune installation Supabase nécessaire)

```powershell
npm install
npm run test:db
```

Le test démarre un vrai PostgreSQL local, y rejoue les migrations et vérifie, en se connectant
comme le ferait l'API (rôles `anon` / `authenticated`, JWT simulés), tous les critères de sécurité.

## Mettre en service sur Supabase

**Raccourci :** `.\mise-en-service.ps1 -Ref <id du projet> -SiteUrl <adresse du site>` fait les étapes 2 à 4 ci-dessous (migrations, secrets, fonctions) et prépare le site (`dist`) ; les mots de passe se tapent dans la fenêtre, jamais ailleurs. Détail manuel :

1. Créer un projet sur supabase.com.
2. Appliquer `supabase/migrations/0001…0019` dans l'ordre (`supabase db push`).
3. Définir les secrets de la fonction : `MEMBER_JWT_SECRET` (JWT Secret du projet), `ALLOWED_ORIGINS` (l'adresse du site).
4. Déployer `supabase/functions/member-login` et `supabase/functions/inviter-admin` (invitation des co-admins ; facultatif : secret `SITE_URL` = adresse de l'appli).
5. S'inscrire une première fois dans l'appli, puis se déclarer super-admin :
   `insert into plateforme_admins (user_id) select id from auth.users where email = '…';`

## Choix à valider

Voir le compte rendu de l'étape 1.

## Essayer l'interface sans Supabase

Deux serveurs locaux (voir `.claude/launch.json`) : `faux-supabase` (vrai SQL des migrations, port 54330) et `front` (Vite, port 5173).
Comptes responsables d'essai (mot de passe `essai-mdp-2026`) : `plateforme@exemple.org` (super-admin, voit /plateforme), `autre@exemple.org` (admin de « Mamans solidaires »), `coadmin@exemple.org` (compte à nommer co-admin), `nouvelle@exemple.org` (aucune association : assistant complet) et `essai@exemple.org` (association créée, assistant à finir). Les codes PIN des membres d'essai sont écrits dans `supabase/tests/.seed.json`. Ouvrir `http://localhost:5173/a/graines-davenir`.
Le fichier `.env.local` (non versionné) pointe sur le faux serveur ; pour le vrai projet, copier `.env.example`.


## Étape 5 — exports, sauvegarde, hors ligne

- **Exports** : Réglages › « Données, exports et sauvegarde ». CSV séparé par « ; » avec BOM (Excel). PDF : bouton sur chaque rapport de séance et sur chaque fiche de membre.
- **Sauvegarde / restauration** (migration 0009) : fichier JSON sans codes secrets ; restauration réservée à la responsable, uniquement dans l'association d'origine, en une transaction (tout ou rien).
- **Hors ligne** : `vite-plugin-pwa` garde la coque de l'appli ; `src/lib/horsligne` garde les dernières lectures (IndexedDB, par personne, vidé à la déconnexion) et une file d'attente pour les versements et rapports saisis sans réseau. Un refus du serveur à la synchronisation met la saisie en « conflit » (jamais supprimée sans décision de la responsable).
- **Icônes par défaut** : `node scripts/icones.mjs`. Essai de la version installable : `npm run build` puis la configuration « apercu-prod » de `.claude/launch.json`.

## Amendes (migration 0010)

- **Types** : Trésorerie › Amendes › « Types d'amende ». Chaque type a un nom, un montant habituel (0 = libre) et la caisse qui reçoit l'argent (une caisse simple). « Retard » et « Manquement » sont créés au départ, dans une caisse « Amendes ». Un type déjà utilisé se désactive, il ne se supprime pas.
- **Amende** = une membre + un type + un montant + une date (+ motif). Payée tout de suite, plus tard ou en plusieurs fois ; annulable (pardon) tant qu'elle n'a reçu aucun paiement.
- **Paiements** = entrées du journal rattachées à l'amende : caisse et membre imposées, jamais plus que le reste dû, état recalculé par la base.
- **Saisie de séance** : champ « paiement de l'amende » pour chaque amende due, et « nouvelle amende » (type + montant) payée sur-le-champ, dans la même transaction que les versements.
- Une membre voit ses amendes sur sa fiche ; le bureau voit tout, sans rien modifier. Exports : CSV « Amendes », PDF de la fiche, sauvegarde (une ancienne sauvegarde sans amendes reste restaurable).

### Caisse de type « Amendes » (migration 0011)

- Une caisse peut être de type **Amendes** (Réglages › Caisses). Toutes les amendes y entrent ; le détail par type reste visible (Trésorerie › Amendes › « Détail par type d'amende »).
- Les **types d'amende** se nomment et se gèrent depuis la carte de la caisse (« Gérer les types d'amende »), sans limite de nombre. On peut avoir plusieurs caisses d'amendes, chacune avec ses types.
- Une caisse d'amendes n'a pas de colonne dans la saisie de séance : les amendes ont leurs propres champs (paiement d'une amende due, nouvelle amende).

### Plateforme, co-admins et abonnements (migration 0012, étape 6)

- **/plateforme** (super-admin seulement) : liste des associations (statut, membres actives, formule, co-admins, e-mail de contact), recherche, suspendre / réactiver, définir l'abonnement. Aucune table de l'association n'est lisible par le super-admin ; il n'y accède que si l'administratrice le nomme co-admin.
- **Association suspendue** : responsables et membres ne se connectent plus ; la responsable voit « Espace suspendu » (et non l'assistant de création). Rien n'est supprimé.
- **Co-admins** (Réglages › Co-administrateurs) : 2 maximum, nommés par l'**administratrice principale** à partir d'un e-mail. Sans compte, l'appli propose une **invitation** (Edge Function `inviter-admin`, clé service jamais côté navigateur). Un co-admin voit l'équipe mais ne peut ni nommer ni retirer.
- **Formules** (Réglages › Formule et abonnement, lecture seule) : *gratuite* = 30 membres actives ; *payante* = plafond libre ou illimité, avec date de fin facultative. Le plafond est appliqué **par la base** (aucune 31e membre active, même par l'API). Payante échue ou annulée → retour à la gratuite ; les membres existantes restent. Chaque changement d'abonnement est gardé en historique (`abonnements`) ; champs `fournisseur` et `reference_paiement` prêts pour CinetPay / NotchPay.

### Identité neutre et étanchéité entre associations (migration 0013)

- **Identité neutre** : tant qu'aucune association n'est reconnue (accueil, lien inconnu, installation avant connexion), l'appli s'appelle « Asso », avec une marque et des icônes neutres (silhouettes, bleu ardoise). Le nom est défini dans `src/lib/plateforme.ts` (un test vérifie qu'il est identique dans `index.html` et `vite.config.ts`). Icônes régénérables avec `node scripts/icones.mjs`.
- **Dès que le lien d'une association est ouvert** (`/a/<lien>`) ou après connexion, l'onglet, le manifeste d'installation, les couleurs et le logo deviennent ceux de l'association. Une nouvelle association démarre avec la palette neutre (les existantes gardent la leur).
- **Lien imprévisible** : le lien proposé à la création est « nom + petit code » (ex. `graines-d-avenir-xxv8`) ; personne ne peut deviner ni énumérer les liens des autres. Un lien déjà pris donne un message neutre (« n'est pas disponible »).
- **Stockage des logos** : lisibles par leur adresse exacte, mais plus listables (ni par l'anonyme, ni par une autre association).
- **Déjà garanti et testé** : deux associations de la même ville, avec le même nom, la même membre et le même numéro de téléphone, restent totalement indépendantes (données, PIN, connexion, écriture). Les pages ne sont pas indexées par les moteurs de recherche (`robots.txt` + `noindex`). Le cache hors ligne est rangé par personne et vidé à la déconnexion. Une sauvegarde d'une autre association est refusée à la restauration.
- **Limites connues** : le super-admin voit la liste des associations et le contact de leur responsable (voulu) ; une responsable peut savoir si un e-mail a déjà un compte au moment de nommer un co-admin ; un même e-mail peut gérer plusieurs associations.

### Piste : paiement en ligne (non réalisé, volontairement)

Décision : pour l'instant, l'argent reste « sur la table » (saisie par la trésorière). Beaucoup d'associations ne sont pas légalement constituées et ne peuvent pas ouvrir de compte chez un agrégateur. Si le numérique se généralise :
- la plateforme **ne détient jamais l'argent** : chaque association a son propre compte chez un agrégateur agréé, les cotisations y arrivent directement ;
- les paiements confirmés par l'agrégateur s'inscrivent seuls dans le journal (opérations en lecture seule), à côté de la saisie manuelle qui reste possible ;
- les retraits exigeraient **deux approbations** du bureau, des numéros de destination enregistrés à l'avance, un motif, des plafonds, un délai et une alerte à tout le bureau ;
- mêmes tuyaux pour payer l'abonnement de la plateforme (tables `abonnements`: `fournisseur`, `reference_paiement` déjà prévues).

### Caisses non figées (migration 0014)

- **« + Ajouter une caisse » / « + Nouvelle caisse »** disponible dans la saisie de séance, l'écran Autre opération (tableau de bord, trésorerie, fiche membre), l'encaissement d'une inscription et la page Trésorerie (sous les soldes). La caisse créée est aussitôt choisie dans l'écran en cours. Dans la saisie de séance : nom, montant habituel facultatif, couleur. La caisse devient aussitôt une colonne pour toutes les membres (pré-remplie si un montant habituel est défini). On peut aussi les gérer dans Réglages › Caisses.
- **Fiche de chaque membre** (écran et PDF) : section « Versements par caisse » listant TOUTES les caisses actives, y compris les récentes à 0 F ; la ligne « Remis / Retiré / Reçu » apparaît quand de l'argent est ressorti de la caisse vers la membre.
- Un nom de caisse est unique par association (majuscules et espaces ignorés) ; les doublons existants sont renommés « Nom (2) » par la migration.

### Exercices et clôture des caisses (migration 0015)

- **Durée d'exercice réglable** par association (Réglages › Exercice) : 12, 15, 18 mois ou toute valeur de 1 à 36, et date de début de l'exercice en cours. Chaque association a un exercice n° 1 dès sa création ; la migration crée l'exercice n° 1 des associations existantes (depuis leur création ou leur première opération).
- **Fin d'exercice = TOUTES les caisses clôturées** (Trésorerie › « Clôturer l'exercice »). Pour chaque caisse, on décide du solde : **reporté**, **versé à une autre caisse**, ou **partagé entre les membres** (au prorata des versements de la période, ou à parts égales ; l'épargne est rendue à chaque membre, exactement son solde). Une photo de chaque caisse (solde, entrées, sorties, destination, solde reporté) est conservée dans « Exercices passés ». Les parts sont arrondies sans perdre un franc (le reste va aux plus gros versements). Un nouvel exercice démarre le lendemain.
- **Fermer une caisse seule** (projet réalisé…) : « Clôturer cette caisse » sur la page Trésorerie, ou en cochant « Fermer cette caisse » pendant la clôture d'exercice. Elle ne reçoit plus d'opération, son historique reste visible ; refus si des emprunts y sont en cours ou si la tontine a encore des bénéficiaires à servir ; la caisse des amendes ne se ferme pas. Une caisse fermée se rouvre (tant que son exercice est en cours).
- **Confirmation du bureau obligatoire** pour clôturer ou rouvrir : un membre du bureau (présidente ou président en tête de liste) choisit son nom et tape son code personnel à 4 chiffres, avec les mêmes protections que la connexion (5 essais puis blocage de 30 minutes). Limite connue : la responsable peut regénérer le code d'un membre du bureau (action tracée au journal d'audit) ; la confirmation est une garde de procédure, pas un secret cryptographique.
- **Période verrouillée** : après clôture, aucune opération datée de la période ne peut être ajoutée, modifiée ni supprimée (la base le refuse). Le dernier exercice peut être rouvert (avec confirmation) tant que le suivant est vide ; les écritures de partage ou de transfert restent alors au journal pour correction.
- **Fiche de chaque membre** (écran et PDF) : « Historique par exercice » (versé et reçu, caisse par caisse). Rien n'est supprimé automatiquement : on pourra purger les très anciens exercices (par exemple après 5 ans) si l'espace manque.
- **Rappel** : un bandeau du tableau de bord prévient 30 jours avant la fin prévue, puis après la date.
- Sauvegarde / restauration : les exercices, les clôtures et les caisses fermées en font partie ; une sauvegarde d'avant cette migration reste restaurable (l'exercice n° 1 est recréé).

### Bilan d'exercice, partage WhatsApp, saisie rapide

- **Bilan de fin d'exercice (PDF)** : Trésorerie › Exercices passés › « Télécharger le bilan (PDF) ». Résumé de la période, photo de chaque caisse (solde, entrées, sorties, destination, reste), caisses fermées en cours d'exercice, versements de chaque membre, amendes payées, emprunts accordés, et cadres de signature (présidente, secrétaire, trésorière). Disponible pour la responsable et le bureau.
- **Partage WhatsApp** après l'enregistrement d'une séance : un résumé collectif (totaux seulement, aucun montant individuel) à poster dans le groupe, et un reçu personnel par membre qui a versé. Ce sont de simples liens `wa.me` : WhatsApp s'ouvre avec le message prêt, la personne choisit le destinataire et envoie ; l'appli n'envoie rien toute seule. Les numéros sont convertis au format international à partir du pays de l'association (Cameroun : +237) ; un numéro inutilisable est signalé.
- **Saisie de séance plus rapide** : « Reprendre la dernière séance » (recopie les montants de la séance précédente, à vérifier), bouton Présente/Absente par membre (une absente ne verse rien), compteur « Présentes : N sur M », et « Compter l'argent » (billets et pièces, avec l'écart par rapport au total saisi).

### Objectifs de caisse (migration 0016)

Chaque caisse peut avoir un **objectif** (montant à atteindre) et une **date limite** facultative, par exemple « Projet social : 500 000 F avant le 30 juin ». Réglages › Caisses, ou à la création d'une caisse (« + Nouvelle caisse »). Une jauge s'affiche dans Trésorerie et sur le tableau de bord, visible aussi du bureau et des membres : pourcentage, montant manquant, jours restants, « date dépassée » en rouge, « objectif atteint 🎉 » (le 100 % n'est affiché que lorsque l'objectif est réellement atteint). L'objectif est purement informatif : il ne bloque aucune opération. Il est repris par la sauvegarde et la restauration. Les caisses d'amendes n'en ont pas.

### Calendrier et rappels (migration 0017)

- **Calendrier** (onglet « Calendrier », visible de la responsable, du bureau et des membres) : une seule liste de tout ce qui est daté, groupée par mois — rendez-vous (séances, réunions, sorties), remises de la tontine, fin de remboursement des emprunts, échéances des projets et des démarches, activités à venir, fin prévue de l'exercice, date limite des objectifs de caisse. Chacun ne voit que ce que ses droits lui permettent (une membre ne voit que sa propre remise et ses propres emprunts).
- **Rendez-vous** (responsable seulement) : titre, type, date, heure, lieu, note, et répétition (chaque semaine, tous les 15 jours, chaque mois ; le 31 devient le 28 en février). On peut retirer **une seule date** d'une série (vacances, deuil…) sans toucher aux autres. Table `evenements`, reprise par la sauvegarde ; une ancienne sauvegarde sans rendez-vous reste restaurable.
- **Rappels** : une carte « Bientôt » sur le tableau de bord montre ce qui est en retard (en rouge) ou arrive dans les 7 jours. « Rappel WhatsApp » ouvre WhatsApp avec un message prêt (rien n'est envoyé tout seul). « Ajouter à mon agenda » télécharge un fichier `.ics` (Google Agenda, Apple, Outlook), avec une alerte la veille.
- **Limite assumée** : l'appli n'envoie pas de notification push quand elle est fermée (cela demande un serveur d'envoi et l'accord de chaque téléphone) ; le rappel passe par WhatsApp ou par l'agenda du téléphone.
- Le bloc « Prochaine séance » du tableau de bord affiche désormais la prochaine séance ou réunion du calendrier (à défaut, le texte du dernier rapport).

### Import Excel / CSV

Réservé à la responsable. Trois accès : Membres › « Importer (Excel / CSV) », Trésorerie › « Importer des versements passés », Réglages › Données › « Importer depuis Excel ou CSV ».

- **Formats** : Excel `.xlsx` (lu sans bibliothèque externe : première feuille du classeur, dates Excel converties) et CSV (séparateur `;`, `,` ou tabulation ; UTF-8 ou Windows-1252, donc les CSV d'Excel en français s'ouvrent avec leurs accents). Un ancien `.xls` est refusé avec la marche à suivre. Maximum 2 000 lignes par fichier.
- **Membres** : nom (ou nom + prénom), téléphone, qualité, date d'adhésion. Les colonnes sont reconnues d'après leurs titres et peuvent être corrigées à la main. Une membre déjà présente (même nom, sans tenir compte des accents, des majuscules ni de l'ordre prénom/nom ; ou même numéro) est ignorée, y compris les doublons à l'intérieur du fichier.
- **Versements passés** : date, nom de la membre, caisse (ou une caisse choisie pour tout le fichier), montant (« 25 000 », « 25000 F », « 25.000 »…), libellé facultatif. Les membres doivent exister ; sont refusés : membre inconnue ou homonyme, caisse inconnue/fermée/d'amendes, montant décimal ou nul, date illisible, dans le futur ou dans un exercice déjà clôturé. Chaque ligne refusée est expliquée avec son numéro.
- **Aperçu avant écriture** : « N à ajouter / N déjà présents / N à corriger ». Rien n'est écrit tant qu'on n'a pas cliqué sur « Importer N… ».
- **Tout ou rien** : toutes les lignes valides partent dans une seule requête ; si la base refuse (limite de membres de la formule, par exemple), rien n'est ajouté.
- **Ré-importer sans risque** : un versement déjà enregistré (même date, membre, caisse, montant) est reconnu et ignoré ; on peut donc corriger le fichier et le renvoyer. Deux lignes identiques dans le fichier restent deux versements, sauf si elles existent déjà.
- Un « Télécharger un modèle » donne un CSV prêt à remplir.

### Compte rendu assisté

Dans « Rapport de séance » (nouveau rapport), le bloc **Compte rendu assisté** prépare un brouillon avec ce que l'appli sait déjà. Aucune intelligence artificielle externe : c'est un modèle de texte rempli par les données, donc rien ne sort de l'appli et rien n'est inventé.

- **Ce qui est préparé** (seulement dans les champs encore vides ; un texte déjà écrit n'est jamais remplacé) : la présidente et la rédactrice (d'après les fonctions du bureau ; « vice-présidente » et « secrétaire adjointe » sont écartées), l'**ordre du jour** numéroté (ouverture, adoption du compte rendu précédent, suivi des décisions précédentes, cotisations, remise de la tontine ou prochaine bénéficiaire, emprunts en retard, amendes à régler, démarches en cours, projets et activités des 45 prochains jours, divers, prochaine séance), le **déroulement** (présences cochées, excusées et absentes, cotisations par caisse et total du jour, remise de la tontine, dépenses, retards rappelés) et la **prochaine séance** (tirée du calendrier).
- **Ce qui reste à écrire** : les discussions (« Points discutés ») et les décisions.
- **Suivi** : les décisions du rapport précédent s'affichent dans un volet « à suivre » ; « + Décision numérotée » ajoute 1., 2., 3.…
- **Dictée vocale** (bouton « 🎤 Dicter », seulement si le navigateur la propose, en français) : sur Chrome et Safari le son est traité par le service vocal du navigateur (Google, Apple) et non par l'appli ; à éviter pour les sujets confidentiels. Non essayée dans l'environnement de test (pas de micro).

### Identité visuelle « Azur & Corail » (migration 0018)

- **Palette de la plateforme** (celle de toute association qui n'a pas choisi ses couleurs) : bleu azur `#2563c9`, bleu `#3f73cf`, corail `#ff7a59`, fond blanc légèrement bleuté. Elle remplace l'ardoise et l'ocre. La migration 0018 change les valeurs par défaut et bascule les associations qui portaient encore les anciennes ; celles qui ont leurs propres couleurs ne sont pas touchées.
- **Logo vectoriel** (`src/components/LogoAsso.tsx`) : trois personnes, pièces et main ouverte. Il prend les couleurs de l'association (principale pour la personne centrale et la main, accent pour le reste). Icônes d'installation régénérées (`public/icon*.png`, `icon.svg`).
- **Réglages > Logo et couleurs** : quatre palettes toutes prêtes (Azur & Corail, Violet & Pêche, Lagon & Rose, Framboise & Ciel), en plus du choix libre et de l'extraction depuis le logo. Les sources des propositions sont dans `design/`.
- **Téléphone** : barre d'onglets en bas avec icônes (Accueil, Membres, Trésorerie, Calendrier, Plus) ; les autres écrans sont sous « Plus ». Sur ordinateur et tablette : les onglets du haut.
- **Cartes** : carte de solde en dégradé, ombres douces, boutons arrondis. **Mode sombre** : seulement si l'appareil est réglé en sombre, en gris-bleu doux (jamais noir). Le texte posé sur la couleur principale ou d'accent reste lisible (`--c-sur-principale`, `--c-sur-accent`).
- Les couleurs des caisses déjà créées ne changent pas ; les nouvelles caisses reçoivent des teintes de la nouvelle palette.

### Palettes d'après le logo (Réglages > Logo et couleurs)

- Une association qui importe son logo reçoit tout de suite **quatre palettes calculées d'après ses couleurs** (la première est déjà choisie) : « Les couleurs de votre logo », « Rôles inversés », « Camaïeu doux », « Contraste vif » (accent à l'opposé sur la roue des teintes). Calcul dans `src/lib/propositionsLogo.ts`, sans service extérieur.
- Si le logo est déjà enregistré, le bouton **« Proposer des couleurs d'après mon logo »** relit ses pixels et affiche les mêmes propositions (sans renvoyer le fichier).
- Dans tous les cas l'association peut aussi prendre l'une des quatre **palettes toutes prêtes**, ou régler ses trois couleurs à la main. Rien n'est enregistré avant « Enregistrer ».
- Les couleurs principale et secondaire proposées sont assombries au besoin pour que le texte blanc y reste lisible ; l'accent reçoit un texte foncé ou blanc selon son contraste. Un logo surtout blanc, noir ou gris n'a pas de couleur nette : on le dit et les palettes toutes prêtes restent disponibles.
- Si le navigateur refuse de relire un logo hébergé ailleurs (réglage d'accès du stockage), un message invite à le réimporter.

### Passation de bureau et changement de responsable (migration 0019)
Un bureau a un mandat (24 mois par défaut, modifiable). Tout est dans **Réglages › Bureau et mandat** :
- **Mandat en cours** : début, fin prévue, durée. Un bureau élu avant l'arrivée de l'appli renseigne ses dates avec « Modifier les dates ». La fin du mandat apparaît au **calendrier** et dans la carte « Bientôt » du tableau de bord **60 jours** à l'avance (« Fin du mandat du bureau »).
- **Passation de bureau** : on choisit qui tient chaque fonction (et qui garde l'accès « bureau »), la date d'entrée en fonction, la durée et une note (ex. « AG du 14 mars »). L'écran résume ce qui change (qui entre, qui sort, qui perd l'accès) et avertit s'il manque une présidente, une trésorière ou une secrétaire. **Un membre du bureau en place confirme avec son code** (même règle que les clôtures : 5 essais faux = 30 minutes de blocage). Les sortants perdent tout de suite fonction et accès « bureau » mais restent membres. S'il n'y a pas encore de bureau, aucune confirmation n'est demandée.
- **Historique des bureaux** : chaque passation garde une photo du bureau sortant et du bureau entrant, qui a confirmé, la note. Personne ne peut la modifier ni l'effacer (seule l'appli y écrit).
- **Passer la main** (Réglages › Co-administrateurs) : l'administratrice principale désigne un co-admin comme nouvelle principale et choisit de rester co-admin ou de partir.
- **Plateforme › Responsable** : si la responsable n'est plus joignable, le super-admin peut nommer la nouvelle (compte existant) ; l'ancienne devient co-admin, ou est retirée s'il n'y a plus de place.
- La fiche d'une membre prévient quand on lui donne une fonction déjà tenue par une autre (sauf commissaire, conseillère, assesseur… qui se partagent) et renvoie vers la passation.
- La sauvegarde/restauration inclut l'historique et les dates de mandat.

### Publication sur GitHub Pages
Le site est construit et publié par `.github/workflows/publier.yml` à chaque envoi sur `main` (tests, build avec `VITE_BASE=/<nom du dépôt>/`, copie d'`index.html` en `404.html` pour les adresses internes). Il faut deux variables dans le dépôt (Settings › Secrets and variables › Actions › Variables) : `SUPABASE_URL` et `SUPABASE_ANON_KEY` (valeurs publiques). Ne jamais y mettre le JWT Secret ni la clé service_role. Le script `mise-en-service.ps1` garde `-SiteUrl` = l'adresse `https://<compte>.github.io/<dépôt>`.
