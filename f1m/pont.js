// =====================================================================
// DRAFTELYX — F1 Manager 2024 : branchement dans l'application
// =====================================================================
//
// Trois canaux : l'etat (installation detectee, mods et leur etat),
// l'action sur un mod (poser, retirer) et la lecture de la derniere
// sauvegarde carriere (editeur, phase 1 — lecture seule). Chaque appel
// de la page est verifie : emetteur d'abord, contenu ensuite. La page
// ne recoit ni chemin, ni empreinte — l'etat du jeu, les mods et les
// donnees de la sauvegarde, rien d'autre. L'ecriture refuse quand le
// jeu tourne (`f1m/mods.js`).

const { origineAutorisee } = require("../wot/decisions");
const { installationsF1m } = require("./installation");
const { agir, estUnMod, resumerMods } = require("./mods");
const { lireSauvegarde } = require("./sauvegarde");

/**
 * @param {object} contexte
 * @param {import('electron').App} contexte.app
 * @param {import('electron').IpcMain} contexte.ipcMain
 * @param {(message: string) => void} contexte.journal
 * @param {(hote: string) => boolean} contexte.estHoteAutorise
 * @param {() => { racine: string, build: string | null }[]} [contexte.installations] remplacable en test
 * @param {() => Promise<boolean>} [contexte.jeuOuvert] remplacable en test
 */
function brancherF1m({ app, ipcMain, journal, estHoteAutorise, installations = installationsF1m, jeuOuvert }) {
  const autorise = (evenement) => origineAutorisee(evenement?.senderFrame?.url, estHoteAutorise, app.isPackaged);
  let modEnCours = false;

  function photographier() {
    const presentes = installations();
    return {
      jeu: presentes.length > 0 ? "present" : "absent",
      builds: presentes.map(({ build }) => build),
      mods: resumerMods(presentes),
    };
  }

  ipcMain.handle("rift:f1m-obtenir", (evenement) => {
    if (!autorise(evenement)) return null;
    return photographier();
  });

  ipcMain.handle("rift:f1m-sauvegarde", async (evenement) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    try {
      return await lireSauvegarde();
    } catch {
      return { ok: false, motif: "sauvegarde-illisible" };
    }
  });

  ipcMain.handle("rift:f1m-mods", async (evenement, demande) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const action = demande?.action;
    if (!["installer", "retirer"].includes(action) || !estUnMod(demande?.id)) {
      return { ok: false, motif: "valeur-invalide" };
    }
    if (modEnCours) return { ok: false, motif: "deja-en-cours" };
    modEnCours = true;
    try {
      const resultat = await agir({ id: demande.id, action, installations: installations(), journal, ouvert: jeuOuvert });
      return { ...resultat, instantane: photographier() };
    } finally {
      modEnCours = false;
    }
  });
}

module.exports = { brancherF1m };
