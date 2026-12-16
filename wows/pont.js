// =====================================================================
// DRAFTELYX — World of Warships : branchement dans l'application
// =====================================================================
//
// Pas d'agent, contrairement a World of Tanks : les replays restent sur
// le disque, et les releves de l'API demandent de toute facon la page
// ouverte. L'application regarde donc le dossier du jeu elle-meme, tant
// qu'elle tourne.
//
// ⚠️ ETEINT PAR DEFAUT. Sans accord du joueur, le dossier des replays
// n'est meme pas liste.
//
// ⚠️ Chaque appel de la page est verifie : emetteur, puis contenu. Elle
// ne recoit ni chemin, ni pseudonyme.

const path = require("node:path");

const { origineAutorisee } = require("../wot/decisions");
const { ecrireJson, lireJsonDetaille } = require("../wot/fichier-json");
const { creerLecteurDesBatailles } = require("./batailles");
const { installationsWows } = require("./installation");

const FICHIER_REGLAGES = "wows-reglages.json";
const INTERVALLE_MS = 10_000;
/** Entre deux replays ouverts jusqu'au bout : l'application reste fluide. */
const ENTRE_DEUX_OUVERTURES_MS = 200;
/** La page est prevenue par paquets, pas a chaque replay. */
const OUVERTURES_PAR_ENVOI = 10;

/**
 * @param {object} contexte
 * @param {import('electron').App} contexte.app
 * @param {import('electron').IpcMain} contexte.ipcMain
 * @param {(message: string) => void} contexte.journal
 * @param {() => import('electron').BrowserWindow | null} contexte.fenetre
 * @param {(hote: string) => boolean} contexte.estHoteAutorise
 * @param {() => { racine: string, version: string }[]} [contexte.installations] remplacable en test
 * @returns {{ observer: () => void, arreter: () => void }}
 */
function brancherWows({ app, ipcMain, journal, fenetre, estHoteAutorise, installations = () => installationsWows() }) {
  const cheminReglages = path.join(app.getPath("userData"), FICHIER_REGLAGES);
  const lecteur = creerLecteurDesBatailles();
  let active = false;
  /** Derniere photographie envoyee ou rendue ; `null` avant la premiere. */
  let derniere = null;
  /** Minuterie de la prochaine ouverture ; `null` au repos. */
  let ouvertures = null;

  /** Un fichier illisible un instant ne coupe pas la lecture : on garde le dernier reglage connu. */
  function relireReglage() {
    const lecture = lireJsonDetaille(cheminReglages);
    if (lecture.etat !== "illisible") active = lecture.etat === "lu" && lecture.valeur?.batailles === true;
  }

  function photographier() {
    const trouvees = installations();
    const instantane = {
      reglages: { batailles: active },
      installations: trouvees.map(({ version }) => ({ version })),
      batailles: active ? lecteur.lire(trouvees.map(({ racine }) => racine), Date.now()) : [],
    };
    derniere = JSON.stringify(instantane);
    if (active) ouvertures ??= setTimeout(ouvrirUnReplay, ENTRE_DEUX_OUVERTURES_MS, 1);
    return instantane;
  }

  /** Ouvre les replays en attente, un par un, puis previent la page. */
  function ouvrirUnReplay(rang) {
    ouvertures = null;
    if (!active) return;
    const ouvert = lecteur.ouvrirSuivant();
    if (ouvert && rang % OUVERTURES_PAR_ENVOI !== 0) {
      ouvertures = setTimeout(ouvrirUnReplay, ENTRE_DEUX_OUVERTURES_MS, rang + 1);
    } else if (ouvert || rang > 1) {
      observer();
    }
  }

  function observer() {
    relireReglage();
    if (!active) return;
    try {
      const avant = derniere;
      const instantane = photographier();
      if (derniere === avant) return;
      const cible = fenetre();
      if (!cible || cible.isDestroyed() || cible.webContents.isDestroyed()) return;
      cible.webContents.send("rift:wows-changement", instantane);
      journal(`wows: ${instantane.batailles.length} bataille(s) lue(s)`);
    } catch (erreur) {
      journal(`wows: lecture impossible (${erreur?.code || "erreur"})`);
    }
  }

  const autorise = (evenement) => {
    const ok = origineAutorisee(evenement?.senderFrame?.url, estHoteAutorise, app.isPackaged);
    if (!ok) journal("wows: appel refuse");
    return ok;
  };

  ipcMain.handle("rift:wows-obtenir", (evenement) => {
    if (!autorise(evenement)) return null;
    relireReglage();
    return photographier();
  });

  ipcMain.handle("rift:wows-lire-batailles", (evenement, valeur) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    if (typeof valeur !== "boolean") return { ok: false, motif: "valeur-invalide" };
    try {
      ecrireJson(cheminReglages, { version: 1, batailles: valeur });
    } catch (erreur) {
      journal(`wows: reglage non enregistre (${erreur?.code || "erreur"})`);
      return { ok: false, motif: "ecriture-impossible" };
    }
    active = valeur;
    journal(`wows: lecture des batailles ${valeur ? "activee" : "coupee"}`);
    return { ok: true, instantane: photographier() };
  });

  const minuterie = setInterval(observer, INTERVALLE_MS);
  minuterie.unref?.();
  return {
    observer,
    arreter: () => {
      clearInterval(minuterie);
      clearTimeout(ouvertures);
    },
  };
}

module.exports = { FICHIER_REGLAGES, brancherWows };
