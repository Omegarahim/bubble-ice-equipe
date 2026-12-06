# Bubble Ice Équipe : guide de mise en ligne

Appli web installable sur l'écran d'accueil (PWA) pour les 3 boutiques Bubble Ice (Roubaix, Lille, Lens).
Sans réglage, elle tourne en **mode démo** (données d'exemple gardées dans le navigateur).
Une fois Supabase branché, toutes les données sont partagées et protégées.

## Ce que contient le dossier

| Dossier | Rôle |
|---|---|
| racine (`index.html`, `js/`…) | Le site lui-même (à mettre sur GitHub Pages). Aucun outil de compilation. |
| `js/config.js` | Le seul fichier à modifier : URL et clé publique Supabase. |
| `supabase/schema.sql` | Tables + règles d'accès (qui voit quoi). |
| `supabase/functions/admin-users/` | Fonction serveur qui crée les comptes, codes et PIN. |

## Qui voit quoi

- **Employé** : uniquement ses heures, son planning, ses messages, ses demandes.
- **Responsable** (Mohammed Lille, Bilal Roubaix, Ryad Lens) : tout ce qui concerne sa boutique.
- **Patron** (Noufel) : les 3 boutiques, avec des onglets Toutes / Roubaix / Lille / Lens.

Ces règles sont appliquées par la base de données elle-même, pas seulement par l'écran.

## Connexion

Chaque personne reçoit un **code** (ex. `LIL-4821`) et un **PIN à 6 chiffres**.
Le code indique la boutique, donc pas de code restaurant à taper : chacun arrive directement sur son espace.
Le patron ou le responsable crée les comptes dans l'onglet **Équipe** ; le PIN s'affiche une seule fois.
PIN oublié : bouton « Nouveau PIN » (le patron pour les responsables, le responsable pour ses employés).
Si c'est **le patron** qui perd son PIN : ouvrir https://omegarahim.github.io/bubble-ice-equipe/?installation (bouton caché sinon) → « Première installation » → entrer la phrase `BOOTSTRAP_SECRET` → « Le patron a perdu son code ou son PIN ». Si la phrase est oubliée aussi, en choisir une nouvelle dans Supabase (Edge Functions → Secrets).

## Mise en ligne, étape par étape (environ 30 minutes)

### 1. Supabase
1. Créer un compte sur supabase.com, puis un projet (région Europe, ex. Paris ou Francfort).
2. **SQL Editor → New query** : coller tout `supabase/schema.sql`, cliquer **Run**.
3. **Authentication → Sign In / Providers → Email** : désactiver « Confirm email ».
   (Les adresses de connexion sont internes, du type `lil-4821@equipe.bubble-ice.app` : aucun mail n'est envoyé.)
4. **Edge Functions → Deploy a new function → Via Editor** : nommer la fonction `admin-users`,
   coller `supabase/functions/admin-users/index.ts`, déployer.
5. **Edge Functions → Secrets** : ajouter `BOOTSTRAP_SECRET` = une phrase secrète de votre choix
   (elle sert une seule fois, pour créer le compte du patron). Ne la donnez à personne et ne la collez pas dans un chat.
6. **Project Settings → API** : noter l'URL du projet et la clé **anon public**.

### 2. Le site
1. Ouvrir `js/config.js` et y coller l'URL et la clé anon (elles sont faites pour être publiques).
2. Créer un dépôt GitHub, y mettre le contenu du dossier `app/` (dans ce dépôt : la racine).
3. **Settings → Pages** : Source « Deploy from a branch », branche `main`, dossier `/ (root)`.
4. Le site est en ligne à `https://<votre-compte>.github.io/<dépôt>/`.

### 3. Premier lancement
1. Ouvrir le site avec `?installation` à la fin de l'adresse (le bouton est caché sinon), cliquer **Première installation**, entrer la phrase secrète : le compte de Noufel est créé et son code + PIN s'affichent.
2. Noufel se connecte, va dans **Équipe** et crée les 3 responsables puis les employés.
3. Toujours dans **Équipe**, renseigner l'adresse mail qui reçoit les arrêts maladie de chaque boutique.
4. Chaque employé ouvre le lien sur son téléphone et l'ajoute à l'écran d'accueil
   (iPhone : Safari → Partager → « Sur l'écran d'accueil » ; Android : Chrome → ⋮ → « Installer l'application »).

## Fonctions de la version 1

- Pointage en un bouton (arrivée, pause, fin de pause, départ) dans la boutique du créneau en cours. Une feuille d'heures par personne, par jour et par boutique : arrivée, départ, temps sur place, temps de travail, pauses, repas (plats / boissons).
- Feuille quotidienne par boutique (Noufel : les 3, responsable : la sienne) et vue mensuelle avec les totaux par employé, exportables en PDF (et en tableur).
- Planning de la semaine éditable par boutique, avec « recopier la semaine précédente ». Chaque employé ne voit que le sien.
- Messages : à une personne, à toute l'équipe, ou à tous ceux qui ne travaillent pas à une date donnée (ils répondent Oui/Non dans l'appli, le responsable voit qui est dispo).
- Demandes (matériel, tenue, problème…) vers le responsable ou directement le patron seul.
- Demandes d'absence / congé avec acceptation ou refus, réponse envoyée automatiquement à l'employé.
- Arrêt maladie : ouvre l'appli mail avec l'adresse, l'objet et le message déjà remplis ; il reste à joindre l'arrêt.

## Prévu pour la suite

- Notifications push sur le téléphone même appli fermée (aujourd'hui : notification dans l'appli quand elle est ouverte, et pastille sur l'onglet Messages).
  Sur iPhone, cela exige que l'appli soit ajoutée à l'écran d'accueil (iOS 16.4 ou plus).
- Export du planning en PDF à afficher en boutique.

## Mises à jour

À chaque nouvelle version, changer le numéro dans `version.json` et `APP_VERSION` dans `js/app.js` (les deux identiques), ainsi que `CACHE` dans `sw.js`.
L'appli installée vérifie ce fichier à l'ouverture, au retour au premier plan et toutes les 5 minutes, puis se recharge toute seule.
