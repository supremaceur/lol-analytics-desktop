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

const { creerLecteur, nomDuCanal } = require("./canal");
const { actionSurChangement, instantane, origineAutorisee } = require("./decisions");
const { lireHistorique } = require("./historique");
const { installationsDuGameCenter } = require("./installation");
const { FICHIERS, commandeAgent, demarrageWindows, environnement, lireDrapeaux } = require("./lancement");
const { appliquerModification, ecrireReglages, lireReglages } = require("./reglages");

/** Entre deux tentatives de connexion a l'agent. */
const REESSAI_MS = 10000;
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
  if (lireReglages(path.join(app.getPath("userData"), FICHIERS.reglages)).surveillance) {
    lancerAgent(app, () => {});
  }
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
  const ouverteParLAgent = lireDrapeaux(process.argv).sectionWot;

  /** Dernier etat annonce par l'agent ; `null` tant qu'il est injoignable. */
  let etatAgent = null;
  let connexion = null;
  let reessai = null;
  let agentLanceParNous = false;

  const photographier = () =>
    instantane({
      reglages: lireReglages(cheminReglages),
      etatAgent,
      installations: installationsDuGameCenter(),
      sessions: lireHistorique(cheminHistorique),
      demarrageWindows: app.getLoginItemSettings(inscription(lireReglages(cheminReglages))).openAtLogin,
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
        // Deja sur l'ecran : un rechargement effacerait ce que le
        // joueur regarde, pour rien.
        if (!cible.webContents.getURL().startsWith(adresse)) {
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
    const avant = etatAgent ? etatAgent.jeu : null;
    etatAgent = etat;
    const reglages = lireReglages(cheminReglages);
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
    if (!lireReglages(cheminReglages).surveillance) return;
    const tentative = net.connect(nomDuCanal(donnees));
    connexion = tentative;
    tentative.on("connect", () => {
      agentLanceParNous = false;
      journal("wot: agent joint");
    });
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
      if (!lireReglages(cheminReglages).surveillance) return;
      // Injoignable alors qu'il devrait tourner : jamais lance, ou
      // plante. On le lance UNE fois, puis on se contente de reessayer —
      // sans cela un agent qui plante au demarrage serait relance en
      // boucle.
      if (avecErreur && !agentLanceParNous) {
        agentLanceParNous = true;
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
    const resultat = appliquerModification(lireReglages(cheminReglages), modification);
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
    agentLanceParNous = false;
    rejoindreAgent();
    journal(`wot: reglages modifies (${Object.keys(modification).join(", ")})`);
    return { ok: true, instantane: photographier() };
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
