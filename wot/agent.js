// =====================================================================
// DRAFTELYX — Game Watcher : l'agent qui guette World of Tanks
// =====================================================================
//
// Lance par l'application en mode Node (voir `lancement.js`). Il ne
// charge ni Electron ni Chromium : seulement des modules de Node.
//
// Ce qu'il fait, toutes les quelques secondes :
//   1. relire les reglages — s'ils disent « surveillance coupee », il
//      s'arrete de lui-meme ;
//   2. regarder si un processus du jeu existe, et verifier qu'il vient
//      bien d'une installation reconnue ;
//   3. en deduire un evenement (jeu detecte, redemarre, ferme) ;
//   4. l'annoncer a l'application si elle ecoute, sinon l'ouvrir.
//
// Ce qu'il ne fait JAMAIS : ecrire dans le dossier du jeu, lancer le
// jeu, lire la memoire du jeu, contacter un serveur. Il n'ouvre aucune
// connexion reseau.
//
// ⚠️ IL NE RECOIT AUCUN ORDRE. Ses consignes sont dans le fichier de
// reglages ; le canal avec l'application ne sert qu'a ANNONCER.

const { execFile, spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const { creerReleveur, dossierDesReplays } = require("./bilans");
const { dossierDesFiches } = require("./fiches-mod");
const { encoder, nomDuCanal } = require("./canal");
const { ajouterSession, ecrireHistorique, lireHistorique } = require("./historique");
const { delaiAvantOuverture, doitOuvrirApplication } = require("./decisions");
const { installationsDuGameCenter } = require("./installation");
const { creerJournal } = require("./journal");
const { FICHIERS, commandeApplication, environnement } = require("./lancement");
const {
  ARGUMENTS_TASKLIST,
  analyserChemins,
  analyserEcran,
  analyserTasklist,
  argumentsLectureChemins,
  argumentsLectureEcran,
  pidsParPriorite,
} = require("./processus");
const { creerLecteurReglages } = require("./reglages");
const { creerSurveillance } = require("./surveillance");

const INTERVALLE_PAR_DEFAUT_MS = 5000;
const INTERVALLE_MIN_MS = 250;
const INTERVALLE_MAX_MS = 60000;
/** Une commande Windows plus lente que cela est abandonnee. */
const DELAI_TASKLIST_MS = 4000;
/** Temps laisse a l'application pour rejoindre un agent qui vient de demarrer. */
const DELAI_GRACE_APPLICATION_MS = 5000;
const DELAI_CHEMINS_MS = 15000;
/** La commande attend elle-meme la fenetre du jeu jusqu'a 10 s. */
const DELAI_ECRAN_MS = 20000;

/**
 * @param {string[]} argv
 * @returns {{ donnees: string | null, application: string | null, intervalle: number }}
 */
function lireArguments(argv) {
  const valeur = (nom) => {
    const prefixe = `--${nom}=`;
    const trouve = argv.find((a) => typeof a === "string" && a.startsWith(prefixe));
    return trouve ? trouve.slice(prefixe.length) : null;
  };
  const donnees = valeur("donnees");
  const application = valeur("application");
  const demande = Number(valeur("intervalle"));
  const intervalle = Number.isFinite(demande) && demande > 0
    ? Math.min(INTERVALLE_MAX_MS, Math.max(INTERVALLE_MIN_MS, Math.round(demande)))
    : INTERVALLE_PAR_DEFAUT_MS;
  return {
    donnees: donnees && path.isAbsolute(donnees) ? donnees : null,
    application: application && path.isAbsolute(application) ? application : null,
    intervalle,
  };
}

// Chemins complets : un executable du meme nom pose dans le dossier
// courant ne doit pas pouvoir prendre leur place.
const DOSSIER_SYSTEME = path.join(process.env.SystemRoot || process.env.windir || "C:\\Windows", "System32");
const TASKLIST = path.join(DOSSIER_SYSTEME, "tasklist.exe");
const POWERSHELL = path.join(DOSSIER_SYSTEME, "WindowsPowerShell", "v1.0", "powershell.exe");

/** Reglages illisibles sans jamais avoir ete lus : au-dela, l'agent renonce. */
const LECTURES_MANQUEES_MAX = 12;

function executer(commande, args, delai) {
  return new Promise((resoudre, rejeter) => {
    execFile(commande, args, { windowsHide: true, timeout: delai, maxBuffer: 1024 * 1024 }, (erreur, sortie) => {
      if (erreur) rejeter(erreur);
      else resoudre(sortie);
    });
  });
}

/** Ce que l'application a le droit de savoir : ni chemin, ni numero de processus. */
function construireEtat(session, agentDepuis) {
  const reference = session.reference;
  return {
    type: "etat",
    jeu: session.phase,
    depuis: session.debut ? new Date(session.debut).toISOString() : null,
    version: reference?.version ?? null,
    royaume: reference?.royaume ?? null,
    verifie: reference?.verifie === true,
    agentDepuis,
    installations: installationsDuGameCenter().map((i) => ({ version: i.version, royaume: i.royaume })),
  };
}

function demarrer(argv) {
  const { donnees, application, intervalle } = lireArguments(argv);
  if (!donnees) {
    process.exitCode = 2;
    return;
  }

  const journal = creerJournal(path.join(donnees, FICHIERS.journal));
  const cheminReglages = path.join(donnees, FICHIERS.reglages);
  const cheminHistorique = path.join(donnees, FICHIERS.historique);
  /** Lit les replays termines ; n'ecrit que le registre des bilans, chez nous. */
  const releverLesBilans = creerReleveur({
    chemin: path.join(donnees, FICHIERS.bilans),
    journal,
    // Fiches du mod Battle Report, s'il est installe (Phase 7) : hors du dossier du jeu.
    dossierDuMod: dossierDesFiches(process.env.APPDATA),
  });
  const agentDepuis = new Date().toISOString();
  /** @type {Set<import('node:net').Socket>} */
  const clients = new Set();
  let minuterie = null;
  /** Ouverture de l'application en preparation : voir `programmerOuverture`. */
  let ouvertureDifferee = null;
  /** Change a chaque annulation : une ouverture perimee se reconnait. */
  let generationOuverture = 0;
  let enCours = false;
  const lireLesReglages = creerLecteurReglages(cheminReglages);
  let lecturesManquees = 0;

  const surveillance = creerSurveillance({
    listerPids: async () => analyserTasklist(await executer(TASKLIST, ARGUMENTS_TASKLIST, DELAI_TASKLIST_MS)),
    lireChemins: async (pids) => {
      const args = argumentsLectureChemins(pids);
      if (!args) return new Map();
      return analyserChemins(await executer(POWERSHELL, args, DELAI_CHEMINS_MS));
    },
    journal,
  });

  const diffuser = () => {
    const ligne = encoder(construireEtat(surveillance.etat(), agentDepuis));
    for (const client of clients) client.write(ligne);
  };

  const annulerOuvertureDifferee = () => {
    generationOuverture += 1;
    if (ouvertureDifferee) clearTimeout(ouvertureDifferee);
    ouvertureDifferee = null;
  };

  /** Sur quel ecran le jeu s'affiche-t-il ? `null` : on ne sait pas. */
  const lireEcranDuJeu = async () => {
    // Le jeu d'abord, pas son lanceur : voir `pidsParPriorite`.
    const args = argumentsLectureEcran(pidsParPriorite(surveillance.reconnus()));
    if (!args) return null;
    try {
      const ecran = analyserEcran(await executer(POWERSHELL, args, DELAI_ECRAN_MS));
      journal(`ecran du jeu : ${ecran ?? "inconnu"}`);
      return ecran;
    } catch (erreur) {
      journal(`ecran du jeu illisible : ${erreur?.message || erreur}`);
      return null;
    }
  };

  const arreter = (motif, code = 0) => {
    journal(`agent arrete : ${motif}`);
    if (minuterie) clearInterval(minuterie);
    annulerOuvertureDifferee();
    for (const client of clients) client.destroy();
    serveur.close();
    process.exit(code);
  };

  const ouvrirApplication = (reglages, ecranDuJeu) => {
    const { commande, arguments: args } = commandeApplication({
      executable: process.execPath,
      dossierApplication: application,
      reduite: reglages.ouverture === "reduite",
      ecranDuJeu,
    });
    try {
      const enfant = spawn(commande, args, {
        detached: true,
        stdio: "ignore",
        env: environnement(process.env, false),
      });
      enfant.on("error", (erreur) => journal(`ouverture de l'application echouee : ${erreur.message}`));
      enfant.unref();
      journal("application ouverte sur la section World of Tanks");
    } catch (erreur) {
      journal(`ouverture de l'application echouee : ${erreur?.message || erreur}`);
    }
  };

  /**
   * Ouvre l'application apres `delaiMs`, une fois l'ecran du jeu connu.
   *
   * Tout est RELU avant d'agir, deux fois : la lecture de l'ecran attend
   * la fenetre du jeu plusieurs secondes, pendant lesquelles le jeu a pu
   * se fermer, les reglages changer, l'application arriver.
   */
  const programmerOuverture = (delaiMs) => {
    annulerOuvertureDifferee();
    const mienne = generationOuverture;
    const toujoursVoulue = () =>
      mienne === generationOuverture &&
      doitOuvrirApplication({
        reglages: lireLesReglages(),
        jeu: surveillance.etat().phase,
        clients: clients.size,
      });
    ouvertureDifferee = setTimeout(async () => {
      ouvertureDifferee = null;
      try {
        if (!toujoursVoulue()) return;
        const ecranDuJeu = await lireEcranDuJeu();
        if (!toujoursVoulue()) return;
        ouvrirApplication(lireLesReglages(), ecranDuJeu);
      } catch (erreur) {
        journal(`ouverture de l'application abandonnee : ${erreur?.message || erreur}`);
      }
    }, delaiMs);
  };

  const traiter = (evenement, reglages) => {
    if (evenement.type === "jeu-detecte") {
      journal(`jeu detecte${evenement.dejaEnCours ? " (deja en cours au demarrage de l'agent)" : ""}`);
      // L'application ouverte ecoute le canal et s'active d'elle-meme :
      // inutile de lancer un second processus pour le lui dire.
      // ⚠️ Agent tout juste (re)lance alors que le jeu tournait deja :
      // l'application qui vient de le relancer n'a pas encore rejoint le
      // canal. Sans ce delai, un second lancement la faisait repasser au
      // premier plan (constate a l'essai reel du 9 decembre 2026).
      programmerOuverture(delaiAvantOuverture(evenement, DELAI_GRACE_APPLICATION_MS));
      return;
    }
    if (evenement.type === "jeu-redemarre") {
      journal("le processus du jeu a redemarre : la session continue");
      // Deux raisons de (re)preparer l'ouverture. Le lanceur vient de
      // ceder la place au jeu pendant qu'on cherchait sa fenetre : il faut
      // recommencer avec les bons processus. Ou le joueur a relance le jeu
      // apres avoir ferme l'application : elle doit se rouvrir. Encore
      // ouverte, elle ne sera pas relancee (`doitOuvrirApplication`).
      programmerOuverture(delaiAvantOuverture(evenement, DELAI_GRACE_APPLICATION_MS));
      return;
    }
    if (evenement.type === "jeu-ferme") {
      journal("jeu ferme");
      annulerOuvertureDifferee();
      if (!reglages.suiviDeSession) return;
      try {
        const session = {
          debut: evenement.debut,
          fin: evenement.fin,
          version: evenement.reference?.version ?? null,
          royaume: evenement.reference?.royaume ?? null,
        };
        ecrireHistorique(cheminHistorique, ajouterSession(lireHistorique(cheminHistorique), session));
      } catch (erreur) {
        journal(`session non enregistree : ${erreur?.message || erreur}`);
      }
    }
  };

  const observer = async () => {
    // Une observation lente ne doit pas en chevaucher une autre.
    if (enCours) return;
    enCours = true;
    try {
      const reglages = lireLesReglages();
      if (!reglages) {
        // Illisibles, et jamais lus : on patiente au lieu de conclure
        // que la surveillance est coupee.
        lecturesManquees += 1;
        if (lecturesManquees > LECTURES_MANQUEES_MAX) arreter("reglages illisibles");
        return;
      }
      lecturesManquees = 0;
      if (!reglages.surveillance) {
        arreter("surveillance coupee dans les reglages");
        return;
      }
      const { evenements } = await surveillance.observerUneFois(Date.now());
      for (const evenement of evenements) traiter(evenement, reglages);
      if (evenements.length > 0) diffuser();
      // A la fermeture, l'evenement n'arrive qu'apres les absences tolerees :
      // le dernier replay de la session a deja refroidi.
      if (reglages.bilansDeBataille) {
        const change = releverLesBilans(dossierDesReplays(surveillance.etat(), evenements), Date.now());
        if (change) diffuser();
      }
    } catch (erreur) {
      journal(`observation echouee : ${erreur?.message || erreur}`);
    } finally {
      enCours = false;
    }
  };

  const serveur = net.createServer((client) => {
    clients.add(client);
    // Sens unique : ce que le client ecrit est jete sans etre lu.
    client.on("data", () => {});
    client.on("error", () => clients.delete(client));
    client.on("close", () => clients.delete(client));
    client.write(encoder(construireEtat(surveillance.etat(), agentDepuis)));
  });

  serveur.on("error", (erreur) => {
    // Le nom est deja pris : un agent tourne. C'est le verrou
    // d'instance unique, pas une panne.
    if (erreur.code === "EADDRINUSE") {
      journal("un agent tourne deja : celui-ci se retire");
      process.exit(0);
      return;
    }
    journal(`canal indisponible : ${erreur.message}`);
    process.exit(1);
  });

  process.on("uncaughtException", (erreur) => {
    journal(`erreur non prevue : ${erreur?.stack || erreur}`);
    process.exit(1);
  });
  process.on("unhandledRejection", (raison) => {
    journal(`promesse rejetee : ${raison?.stack || raison}`);
  });

  serveur.listen(nomDuCanal(donnees), () => {
    journal(`agent demarre (intervalle ${intervalle} ms)`);
    void observer();
    minuterie = setInterval(() => void observer(), intervalle);
  });
}

if (require.main === module) demarrer(process.argv.slice(2));

module.exports = {
  DELAI_CHEMINS_MS,
  DELAI_ECRAN_MS,
  DELAI_TASKLIST_MS,
  INTERVALLE_PAR_DEFAUT_MS,
  POWERSHELL,
  TASKLIST,
  executer,
  lireArguments,
};
