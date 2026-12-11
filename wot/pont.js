// =====================================================================
// DRAFTELYX — World of Tanks : branchement dans l'application Electron
// =====================================================================
//
// Seul fichier de `wot/` qui parle a Electron. Il fait quatre choses :
//
//   1. RELAIS. Lancee avec `--agent-wot` (entree de demarrage Windows),
//      l'application demarre l'agent en mode Node et se ferme aussitot,
//      sans fenetre.
//   2. AGENT. Si la surveillance est active, s'assurer que l'agent
//      tourne — et le relancer s'il a plante — puis ecouter son canal.
//   3. PONT. Repondre a la page : etat, reglages, modification.
//   4. SECTION. Amener la fenetre sur l'ecran World of Tanks.
//
// ⚠️ TOUT APPEL DE LA PAGE EST VERIFIE DEUX FOIS : son emetteur (une
// page du site, pas un cadre tiers), puis son contenu (liste fermee,
// dans `reglages.js`).

const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const { ecrireRegistre, importerBilans, lireRegistre, lireRegistreDetaille, registreEfface } = require("./bilans");
const { creerLecteur, nomDuCanal } = require("./canal");
const { actionSurChangement, dejaSurLaSection, instantane, origineAutorisee } = require("./decisions");
const { ecrireHistorique, lireHistorique } = require("./historique");
const { installationsDuGameCenter } = require("./installation");
const { releverMods } = require("./mods");
const { creerInstalleur } = require("./installeur-mods");
const { diagnostiquer } = require("./sante-mods");
const { creerJournalDesMods } = require("./journal-mods");
const { creerLecteurDuGarage, fichierDuGarage } = require("./garage");
const { FICHIERS, commandeAgent, demarrageWindows, environnement, lireDrapeaux } = require("./lancement");
const { lireJsonDetaille } = require("./fichier-json");
const { appliquerModification, creerLecteurReglages, ecrireReglages, normaliserReglages } = require("./reglages");

/** Entre deux tentatives de connexion a l'agent. */
const REESSAI_MS = 10000;
/**
 * Entre deux lancements de l'agent par l'application. Un agent qui
 * plante juste apres avoir accepte la connexion ne doit pas etre relance
 * en boucle.
 */
const DELAI_ENTRE_LANCEMENTS_MS = 30000;
/** Laisse a l'agent fraichement lance le temps d'ouvrir son canal. */
const DELAI_APRES_LANCEMENT_MS = 1500;

const CHEMIN_SECTION = "wot/compagnon";

function lancerAgent(app, journal) {
  const { commande, arguments: args } = commandeAgent({
    executable: process.execPath,
    dossierCode: app.getAppPath(),
    dossierDonnees: app.getPath("userData"),
    empaquetee: app.isPackaged,
  });
  try {
    const enfant = spawn(commande, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: environnement(process.env, true),
    });
    enfant.on("error", (erreur) => journal(`wot: agent non lance : ${erreur.message}`));
    enfant.unref();
    journal("wot: agent lance");
  } catch (erreur) {
    journal(`wot: agent non lance : ${erreur?.message || erreur}`);
  }
}

/**
 * A appeler tout en haut de `main.js`, AVANT le verrou d'instance
 * unique : sinon, application deja ouverte, le relais serait pris pour
 * un second lancement et ramenerait la fenetre au premier plan a chaque
 * ouverture de session Windows.
 *
 * @param {import('electron').App} app
 * @returns {boolean} `true` si ce processus n'etait qu'un relais
 */
function relayerAgent(app) {
  if (!lireDrapeaux(process.argv).agent) return false;
  const lecture = lireJsonDetaille(path.join(app.getPath("userData"), FICHIERS.reglages));
  // Illisible a cet instant (antivirus, ecriture en cours) : l'agent est
  // lance quand meme. Il relira le fichier et s'arretera de lui-meme si
  // la surveillance est coupee.
  const voulu =
    lecture.etat === "illisible" ||
    (lecture.etat === "lu" && normaliserReglages(lecture.valeur).surveillance);
  if (voulu) lancerAgent(app, () => {});
  app.exit(0);
  return true;
}

/**
 * @param {object} contexte
 * @param {import('electron').App} contexte.app
 * @param {import('electron').IpcMain} contexte.ipcMain
 * @param {(message: string) => void} contexte.journal
 * @param {() => import('electron').BrowserWindow | null} contexte.fenetre
 * @param {string} contexte.urlCible adresse du site, avec sa barre finale
 * @param {(hote: string) => boolean} contexte.estHoteAutorise
 * @param {Promise<void> | (() => Promise<void> | null)} contexte.premierChargement
 */
function brancherWot({ app, ipcMain, journal, fenetre, urlCible, estHoteAutorise, premierChargement }) {
  const donnees = app.getPath("userData");
  const cheminReglages = path.join(donnees, FICHIERS.reglages);
  const cheminHistorique = path.join(donnees, FICHIERS.historique);
  const cheminBilans = path.join(donnees, FICHIERS.bilans);
  const ouverteParLAgent = lireDrapeaux(process.argv).sectionWot;

  const lecteur = creerLecteurReglages(cheminReglages);
  /** Jamais `null` : illisibles et jamais lus, ce sont les valeurs par defaut. */
  const reglagesActuels = () => lecteur() ?? normaliserReglages(null);

  /** Dernier etat annonce par l'agent ; `null` tant qu'il est injoignable. */
  let etatAgent = null;
  /**
   * Dernier etat du JEU connu, garde a travers les coupures du canal.
   *
   * ⚠️ Sans lui, chaque reconnexion a l'agent ressemblait a un jeu qui
   * vient de demarrer : la fenetre revenait devant la partie en cours.
   */
  let dernierJeuConnu = null;
  let connexion = null;
  let reessai = null;
  let dernierLancement = 0;

  // Phase 5, lot 3 : le seul objet qui ecrit dans le dossier du jeu.
  const installeur = creerInstalleur({ dossierPaquets: path.join(__dirname, "paquets"), dossierDonnees: donnees });

  // Phase 6, lot 2 : la sante de nos mods. Lecture seule ; les empreintes
  // deja prises sont gardees tant que le fichier n'a pas change.
  const empreintesConnues = new Map();
  // Lot 3 : ce qui ne va pas est note, avec un code et un incident.
  const journalDesMods = creerJournalDesMods({ dossierDonnees: donnees });
  function diagnostiquerTout(installations) {
    try {
      const paquets = installeur.paquets();
      const sante = installations.map((installation) => diagnostiquer(installation, paquets, { cache: empreintesConnues }));
      journalDesMods.constater(sante);
      return sante;
    } catch (erreur) {
      journal(`wot: diagnostic des mods impossible (${erreur?.code || "erreur"})`);
      return [];
    }
  }

  // Phase 10 : le garage ecrit par le mod Garage Insight. Lecture seule,
  // refaite seulement quand le fichier a change.
  const lireLeGarage = creerLecteurDuGarage(fichierDuGarage(process.env.APPDATA));

  const photographier = (installations = installationsDuGameCenter()) =>
    instantane({
      pack: installeur.resume(),
      reglages: reglagesActuels(),
      etatAgent,
      installations,
      mods: installations.map((installation) => releverMods(installation)),
      sante: diagnostiquerTout(installations),
      journalMods: journalDesMods.entrees(),
      garage: lireLeGarage(),
      sessions: lireHistorique(cheminHistorique),
      bilans: lireRegistre(cheminBilans).bilans,
      demarrageWindows: app.getLoginItemSettings(inscription(reglagesActuels())).openAtLogin,
    });

  function inscription(reglages) {
    return demarrageWindows({
      reglages,
      executable: process.execPath,
      dossierApplication: app.isPackaged ? null : app.getAppPath(),
    });
  }

  const prevenirLaPage = () => {
    const cible = fenetre();
    if (!cible || cible.isDestroyed() || cible.webContents.isDestroyed()) return;
    try {
      cible.webContents.send("rift:wot-changement", photographier());
    } catch (erreur) {
      journal(`wot: page non prevenue : ${erreur?.message || erreur}`);
    }
  };

  /** @param {{ reduite?: boolean }} [options] */
  function activerSection(options = {}) {
    const cible = fenetre();
    if (!cible || cible.isDestroyed()) return;
    const attente = typeof premierChargement === "function" ? premierChargement() : premierChargement;
    Promise.resolve(attente)
      .then(() => {
        if (cible.isDestroyed()) return;
        const adresse = `${urlCible}${CHEMIN_SECTION}`;
        // Deja sur l'ecran, ou sur la page de connexion qui y ramene :
        // un rechargement effacerait ce que le joueur regarde ou saisit.
        if (!dejaSurLaSection(cible.webContents.getURL(), adresse)) {
          journal("wot: navigation vers l'ecran compagnon");
          return cible.loadURL(adresse);
        }
        return undefined;
      })
      .then(() => {
        if (cible.isDestroyed() || options.reduite) return;
        if (cible.isMinimized()) cible.restore();
        cible.show();
      })
      .catch((erreur) => journal(`wot: navigation echouee : ${erreur?.message || erreur}`));
  }

  function surEtat(etat) {
    const avant = etatAgent ? etatAgent.jeu : dernierJeuConnu;
    etatAgent = etat;
    dernierJeuConnu = etat.jeu;
    const reglages = reglagesActuels();
    // Lancee par l'agent, l'application est DEJA en route vers l'ecran :
    // le premier etat recu ne doit pas declencher une seconde navigation.
    const action = avant === null && ouverteParLAgent
      ? null
      : actionSurChangement({ avant, apres: etat.jeu, reglages, ouverteParLAgent });
    if (action === "activer-section") activerSection({ reduite: reglages.ouverture === "reduite" });
    if (action === "quitter") {
      journal("wot: jeu ferme, fermeture demandee par les reglages");
      app.quit();
      return;
    }
    prevenirLaPage();
  }

  function planifierReessai() {
    if (reessai) return;
    reessai = setTimeout(() => {
      reessai = null;
      rejoindreAgent();
    }, REESSAI_MS);
    reessai.unref?.();
  }

  function rejoindreAgent() {
    if (connexion) return;
    if (!reglagesActuels().surveillance) return;
    const tentative = net.connect(nomDuCanal(donnees));
    connexion = tentative;
    tentative.on("connect", () => journal("wot: agent joint"));
    tentative.on("data", creerLecteur(surEtat));
    tentative.on("error", () => {});
    tentative.on("close", (avecErreur) => {
      connexion = null;
      const etaitJoint = etatAgent !== null;
      etatAgent = null;
      if (etaitJoint) {
        journal("wot: agent perdu");
        prevenirLaPage();
      }
      if (!reglagesActuels().surveillance) return;
      // Injoignable alors qu'il devrait tourner : jamais lance, ou
      // plante. On le lance, mais pas plus d'une fois par periode : un
      // agent qui plante au demarrage serait sinon relance en boucle.
      if (avecErreur && Date.now() - dernierLancement > DELAI_ENTRE_LANCEMENTS_MS) {
        dernierLancement = Date.now();
        lancerAgent(app, journal);
        setTimeout(rejoindreAgent, DELAI_APRES_LANCEMENT_MS).unref?.();
        return;
      }
      planifierReessai();
    });
  }

  const appelAutorise = (evenement) => {
    const url = evenement?.senderFrame?.url;
    if (origineAutorisee(url, estHoteAutorise, app.isPackaged)) return true;
    // Seuls le protocole et l'hote sont notes : assez pour comprendre un
    // refus, sans recopier une adresse complete dans le journal.
    let origine = "inconnue";
    try {
      origine = new URL(String(url)).origin;
    } catch {
      // Adresse absente ou illisible : « inconnue » suffit.
    }
    journal(`wot: appel refuse, origine ${origine}`);
    return false;
  };

  ipcMain.handle("rift:wot-obtenir", (evenement) => {
    if (!appelAutorise(evenement)) return null;
    return photographier();
  });

  ipcMain.handle("rift:wot-modifier-reglages", (evenement, modification) => {
    if (!appelAutorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const resultat = appliquerModification(reglagesActuels(), modification);
    if (!resultat.ok) return resultat;
    try {
      ecrireReglages(cheminReglages, resultat.reglages);
    } catch (erreur) {
      journal(`wot: reglages non enregistres : ${erreur?.message || erreur}`);
      return { ok: false, motif: "ecriture-impossible" };
    }
    // L'entree de demarrage Windows suit les reglages, dans les deux
    // sens : couper la surveillance la retire.
    try {
      app.setLoginItemSettings(inscription(resultat.reglages));
    } catch (erreur) {
      journal(`wot: demarrage Windows non applique : ${erreur?.message || erreur}`);
    }
    // Surveillance activee : l'agent demarre tout de suite. Coupee : il
    // le lit dans le fichier et s'arrete de lui-meme.
    dernierLancement = 0;
    rejoindreAgent();
    journal(`wot: reglages modifies (${Object.keys(modification).join(", ")})`);
    return { ok: true, instantane: photographier() };
  });

  // Le joueur doit pouvoir effacer ce que le poste a retenu de lui.
  // Couper le suivi masque l'historique ; ceci le supprime.
  // Phase 5, lot 3 : poser, retirer, sauvegarder, restaurer NOS mods.
  // La page nomme une action d'une liste fermee, le rang d'une
  // installation et un identifiant : jamais un chemin.
  ipcMain.handle("rift:wot-mods", (evenement, demande) => {
    if (!appelAutorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const { action, rang, id } = demande && typeof demande === "object" ? demande : {};
    const actions = {
      installer: (installation) => installeur.installer(installation, id),
      retirer: (installation) => installeur.retirer(installation, id),
      // Phase 6, lot 4 : reposer le paquet d'origine, verifier, revenir en arriere si echec.
      reparer: (installation) => installeur.reparer(installation, id),
      sauvegarder: (installation) => installeur.sauvegarder(installation),
      restaurer: (installation) => installeur.restaurer(installation, id),
      reinitialiser: (installation) => installeur.reinitialiser(installation),
    };
    if (typeof action !== "string" || !Object.hasOwn(actions, action)) return { ok: false, motif: "action-inconnue" };
    // Le jeu charge ses mods au demarrage et garde ses fichiers ouverts :
    // on ne change rien pendant qu'il tourne.
    // Phase 6, lot 3 : un refus qui est une anomalie recoit un code et un
    // incident, notes au journal des mods et rendus a la page en plus du motif.
    const modNomme = typeof id === "string" && /^[a-z0-9_]{1,40}$/.test(id) && action !== "restaurer" ? id : null;
    const refuser = (motif) => {
      const note = journalDesMods.noterRefus({ operation: action, motif, mod: modNomme });
      return note ? { ok: false, motif, code: note.code, incident: note.incident } : { ok: false, motif };
    };
    if (etatAgent?.jeu === "present") return refuser("jeu-en-cours");
    const installations = installationsDuGameCenter();
    const installation = Number.isInteger(rang) ? installations[rang] : undefined;
    if (!installation) return refuser("aucune-installation");
    const resultat = actions[action](installation);
    journal(`wot: mods, ${action}${typeof id === "string" && /^[a-z0-9_-]{1,40}$/.test(id) ? ` ${id}` : ""} : ${resultat.ok ? "fait" : resultat.motif}`);
    if (!resultat.ok) return refuser(resultat.motif);
    prevenirLaPage();
    return { ok: true, instantane: photographier(installations) };
  });

  ipcMain.handle("rift:wot-effacer-sessions", (evenement) => {
    if (!appelAutorise(evenement)) return { ok: false, motif: "origine-refusee" };
    try {
      ecrireHistorique(cheminHistorique, []);
    } catch (erreur) {
      journal(`wot: historique non efface : ${erreur?.message || erreur}`);
      return { ok: false, motif: "ecriture-impossible" };
    }
    journal("wot: historique des sessions efface");
    return { ok: true, instantane: photographier() };
  });

  // Meme droit pour les bilans de bataille. Les replays, eux, restent
  // dans le dossier du jeu, que l'on ne touche pas : le registre retient
  // l'instant de l'effacement, et l'agent ne relit rien d'anterieur.
  ipcMain.handle("rift:wot-effacer-bilans", (evenement) => {
    if (!appelAutorise(evenement)) return { ok: false, motif: "origine-refusee" };
    try {
      ecrireRegistre(cheminBilans, registreEfface(Date.now()));
    } catch (erreur) {
      journal(`wot: bilans non effaces : ${erreur?.code || "erreur"}`);
      return { ok: false, motif: "ecriture-impossible" };
    }
    journal("wot: bilans de bataille effaces");
    return { ok: true, instantane: photographier() };
  });

  // Import demande par le joueur : les replays deja presents dans les
  // installations que le Game Center declare, sans attendre le jeu.
  // ⚠️ Le reglage doit etre allume : sans lui, rien n'est lu.
  // La page ne recoit que des nombres — ni chemin, ni nom de fichier.
  ipcMain.handle("rift:wot-importer-bilans", (evenement) => {
    if (!appelAutorise(evenement)) return { ok: false, motif: "origine-refusee" };
    if (!reglagesActuels().bilansDeBataille) return { ok: false, motif: "bilans-coupes" };
    const dossiers = installationsDuGameCenter().map((installation) => path.join(installation.racine, "replays"));
    if (dossiers.length === 0) return { ok: false, motif: "aucune-installation" };
    try {
      const lecture = lireRegistreDetaille(cheminBilans);
      // Illisible n'est pas vide : on n'ecrase pas un registre mal lu.
      if (lecture.etat === "illisible") return { ok: false, motif: "registre-illisible" };
      const { registre, rapport } = importerBilans({ dossiers, bilans: lecture.registre.bilans, maintenant: Date.now() });
      ecrireRegistre(cheminBilans, registre);
      journal(
        `wot: import des replays : ${rapport.dossiers} dossier(s), ${rapport.nouveaux} de plus, ${rapport.completes} completes, ${rapport.refus} inexploitables, ${rapport.gardes} gardes`,
      );
      prevenirLaPage();
      return { ok: true, instantane: photographier(), rapport };
    } catch (erreur) {
      journal(`wot: import des replays echoue : ${erreur?.code || "erreur"}`);
      return { ok: false, motif: "ecriture-impossible" };
    }
  });

  app.on("second-instance", (_evenement, argv) => {
    const drapeaux = lireDrapeaux(argv);
    if (drapeaux.sectionWot) activerSection({ reduite: drapeaux.reduite });
  });

  rejoindreAgent();
  if (ouverteParLAgent) activerSection({ reduite: lireDrapeaux(process.argv).reduite });

  return { activerSection, ouverteParLAgent };
}

module.exports = { CHEMIN_SECTION, brancherWot, relayerAgent };
