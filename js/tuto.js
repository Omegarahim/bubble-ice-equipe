// Tutoriel de prise en main : des cartes par rôle (repris des guides PDF).
// img = capture dans icons/tuto/ ; html autorisé dans text (contenu fixe, écrit ici).
const I = (n) => `icons/tuto/${n}.webp`;

const bienvenue = (role) => ({
  logo: true,
  title: "Bienvenue sur Bubble Ice",
  text: {
    patron: "L'appli de l'équipe des 3 boutiques. En quelques cartes, voici l'essentiel : planning, heures, demandes, messages et comptes.",
    responsable: "L'appli de l'équipe. En quelques cartes, voici comment gérer ta boutique : planning, heures, demandes et messages.",
    employe: "L'appli de l'équipe. En quelques cartes, voici comment pointer, voir ton planning et faire tes demandes.",
  }[role],
});
const parametres = { img: I("set-sheet-auto"), title: "Paramètres", text: "L'<b>engrenage ⚙</b> en haut à droite : ton code, l'apparence (Auto, Clair ou Sombre), les notifications, ce <b>tutoriel</b> et la <b>déconnexion</b>." };
const notif = (img, what) => ({ img: I(img), title: "Les notifications", text: `Sois prévenu·e même appli fermée : ${what}. Sur iPhone, ouvre d'abord l'appli depuis son icône sur l'écran d'accueil.`, notif: true });

const EMPLOYE = [
  bienvenue("employe"),
  { img: I("emp-accueil"), title: "L'accueil", text: "Ton service du jour, ton prochain service, tes derniers messages et trois raccourcis : demande, absence, arrêt maladie." },
  { img: I("emp-pointage-en-service"), title: "Pointer ton service", text: "En arrivant : <b>Je commence mon service</b>. Pour une pause : <b>Début de pause</b> puis <b>Fin de pause</b>. En partant : <b>Je termine</b>." },
  { img: I("emp-pointage-termine"), title: "Deux services le même jour", text: "Tu reviens le soir ? Touche <b>Je reprends un autre service</b>. Le temps entre les deux ne compte ni en travail ni en pause." },
  { img: I("emp-heures"), title: "Ta feuille d'heures", text: "Menu <b>Heures</b> : corrige un oubli, ajoute tes pauses et tes <b>plats et boissons</b>, puis <b>Enregistrer</b>. Une feuille validée ne se modifie plus." },
  { img: I("emp-planning"), title: "Ton planning", text: "Menu <b>Planning</b> : ta semaine, rien que pour toi. Si tu viens en renfort ailleurs, c'est écrit (ex. « à Roubaix »)." },
  { img: I("emp-echange"), title: "Échanger un créneau", text: "Un empêchement ? <b>Échanger</b> sous ton créneau : tes collègues libres sont prévenus. Le premier qui touche <b>Je le prends</b> le reprend, ton responsable valide. Tu reçois aussi un <b>rappel</b> si tu oublies de pointer." },
  { img: I("emp-dispo"), title: "Messages et remplacements", text: "On cherche quelqu'un un jour où tu ne travailles pas ? Réponds <b>Oui</b> ou <b>Non</b> directement dans le message." },
  { img: I("emp-demandes"), title: "Tes demandes", text: "Menu <b>Demandes</b> : matériel, t-shirt, problème, congé ou absence. Tu suis la réponse au même endroit." },
  { img: I("emp-arret-sheet"), title: "Arrêt maladie", text: "Choisis les dates, <b>Ouvrir mon mail</b> : tout est déjà écrit. Joins la photo de ton arrêt et envoie." },
  parametres,
  notif("emp-notif", "messages, demandes de remplacement et réponses à tes demandes"),
];

const RESPONSABLE = [
  bienvenue("responsable"),
  { img: I("resp-accueil"), title: "L'accueil", text: "Le tableau de bord du jour : qui travaille, qui a pointé, les absences et demandes à traiter, et deux raccourcis pour écrire à l'équipe." },
  { img: I("resp-planning"), title: "Le planning", text: "Une ligne par personne. Touche une case pour <b>ajouter un créneau</b>. <b>Recopier la semaine précédente</b> fait gagner du temps." },
  { img: I("resp-echange"), title: "Échanges de créneaux", text: "Quand un employé reprend le créneau d'un collègue, l'échange apparaît en haut du <b>Planning</b> : <b>Valider l'échange</b> met le planning à jour tout seul." },
  { img: I("resp-creneau-sheet"), title: "Ajouter un créneau", text: "Choisis un horaire proposé ou tape le début et la fin. Plusieurs créneaux le même jour, c'est possible ; l'appli refuse les chevauchements." },
  { img: I("resp-renfort-sheet"), title: "Un renfort d'une autre boutique", text: "<b>+ Ajouter une personne</b> : fais venir quelqu'un d'une autre boutique. Ses créneaux comptent pour la tienne." },
  { img: I("resp-heures-jour"), title: "La feuille du jour", text: "Menu <b>Heures</b> : arrivée, départ, travail, pause, plats et boissons de chacun. <b>Corriger</b>, <b>Valider</b> (l'employé ne peut plus la modifier), <b>Exporter en PDF</b>." },
  { img: I("mois-emp"), title: "Le mensuel par employé", text: "Choisis un nom puis <b>Voir</b> : chaque journée, boutique par boutique, et le total du mois. <b>Exporter sa feuille en PDF</b>." },
  { img: I("resp-remplacant-sheet"), title: "Trouver un remplaçant", text: "Choisis la date : l'appli écrit à tous ceux qui ne travaillent pas ce jour-là. Leurs réponses arrivent dans <b>Envoyés</b>." },
  { img: I("resp-demandes"), title: "Les demandes", text: "Congés, absences, arrêts et demandes de matériel : <b>Accepter</b>, <b>Refuser</b> ou répondre. L'employé est prévenu." },
  { img: I("resp-equipe"), title: "L'équipe", text: "Ajoute un employé : l'appli donne son <b>code</b> et son <b>PIN</b>. PIN oublié : <b>Nouveau PIN</b>. Départ : <b>Désactiver</b>, l'historique est gardé." },
  { img: I("emp-pointage-en-service"), title: "Toi aussi, tu pointes", text: "Sur l'accueil, la carte <b>Pointage du jour</b> : début, pauses, fin. Ta feuille est dans <b>Heures → Ma feuille</b>." },
  parametres,
  notif("resp-notif", "nouvelles demandes, congés, arrêts maladie et réponses de remplacement"),
];

const PATRON = [
  bienvenue("patron"),
  { img: I("pat-accueil"), title: "Les 3 boutiques", text: "En haut : <b>Toutes</b>, <b>Roubaix</b>, <b>Lille</b> ou <b>Lens</b>. Ce choix filtre toute l'appli. L'accueil montre la journée en un coup d'œil." },
  { img: I("pat-planning"), title: "Le planning", text: "Touche une case pour ajouter un créneau. Ta ligne est dans les 3 boutiques : tu peux t'y mettre. <b>+ Ajouter une personne</b> pour un renfort." },
  { img: I("resp-echange"), title: "Échanges de créneaux", text: "Quand un employé reprend le créneau d'un collègue, l'échange apparaît en haut du <b>Planning</b> : <b>Valider l'échange</b> met le planning à jour tout seul." },
  { img: I("pat-heures-jour"), title: "La feuille du jour", text: "Une feuille par boutique : arrivée, départ, travail, pause, plats et boissons. <b>Corriger</b>, <b>Valider</b>, <b>Exporter en PDF</b>." },
  { img: I("mois-emp"), title: "Le mensuel par employé", text: "Choisis un nom puis <b>Voir</b> : chaque journée, boutique par boutique (Lille, Roubaix…), puis le total tous sites. <b>Exporter sa feuille en PDF</b>." },
  { img: I("resp-remplacant-sheet"), title: "Trouver un remplaçant", text: "Messages → <b>Trouver un remplaçant</b> : l'appli écrit à tous ceux qui sont libres ce jour-là. Les « Oui » arrivent dans <b>Envoyés</b>." },
  { img: I("pat-demandes"), title: "Les demandes", text: "Congés, absences, arrêts et demandes des 3 boutiques : <b>Accepter</b>, <b>Refuser</b> ou répondre." },
  { img: I("pat-ajout-sheet"), title: "Ajouter une personne", text: "Menu <b>Équipe</b> : prénom, boutique et rôle. L'appli affiche le <b>code</b> et le <b>PIN</b> une seule fois : envoie-les tout de suite." },
  { img: I("pat-ajout-patron"), title: "Un autre patron", text: "Rôle <b>Patron</b> : mêmes droits que toi sur les 3 boutiques. Ton compte reste protégé : personne ne peut le désactiver." },
  { img: I("resp-nouveau-pin"), title: "PIN oublié, départ", text: "<b>Nouveau PIN</b> sur la ligne de la personne : rien n'est perdu. Départ : <b>Désactiver</b>. Si toi tu perds ton PIN : contacte Rahim." },
  parametres,
  notif("pat-notif", "nouvelles demandes, congés, arrêts maladie et réponses de remplacement des 3 boutiques"),
];

export const tutoCards = (role) => ({ patron: PATRON, responsable: RESPONSABLE, employe: EMPLOYE }[role] || EMPLOYE);

// Copilote autonome : explication montrée à l'ouverture de l'onglet (jusqu'à « ne me le montre plus »).
export const COPILOTE_CARDS = [
  { emoji: "🪄", title: "Le Copilote autonome", text: "Une idée pour améliorer l'appli, une erreur à corriger, une question ? Écris-la ici : <b>Grisouille</b>, l'assistant autonome de Rahim, s'en occupe !" },
  { emoji: "🧭", title: "Comment ça marche", text: "1. Choisis la <b>nature</b> de la demande.<br>2. Donne-lui un <b>titre</b> court.<br>3. <b>Explique</b> en détail.<br>4. Ajoute <b>1 à 3 captures d'écran</b> si ça aide.<br>5. Touche <b>Abracadabra</b>." },
  { emoji: "✍️", title: "Une demande très claire", text: "<b>Une seule demande par envoi.</b> Dis <b>où</b> (quel onglet, quel bouton), <b>ce qui se passe</b> aujourd'hui et <b>ce que tu veux</b> à la place.<br>Ex. : « Dans Heures, ajouter une colonne Desserts après Boissons. » Plus c'est précis, plus c'est rapide." },
  { emoji: "📸", title: "Les captures d'écran", text: "Facultatives, <b>3 au maximum</b>. Fais une capture de l'écran concerné (sur iPhone : bouton du côté + volume haut), puis <b>+ Ajouter une capture</b>. Très utile pour montrer une erreur." },
  { emoji: "⏱️", title: "Le délai", text: "Ta demande part <b>tout de suite</b> : le travail démarre en général <b>en quelques minutes</b>. Tu n'as rien d'autre à faire : tu peux fermer l'appli.<br><i>(Si je suis en balade ou que je mange mon pâté, ça peut prendre un peu plus de temps, mais ne t'inquiète pas : Rahim est prévenu !)</i>" },
  { emoji: "🔔", title: "Le suivi", text: "Une notification à chaque étape : <b>« Modification en cours. »</b> quand le travail démarre, <b>« Traitée »</b> quand c'est en ligne, ou <b>« Demande envoyée à Rahim. »</b> si elle sort des limites. Tes demandes et leur statut sont en bas de la page Copilote." },
  { emoji: "🛡️", title: "Les limites", text: "Le Copilote corrige et améliore l'appli. Il ne touche <b>jamais seul</b> aux accès, aux comptes ni aux données (rien n'est supprimé) : ces demandes-là, ou les demandes pas claires, partent chez <b>Rahim</b>." },
];
