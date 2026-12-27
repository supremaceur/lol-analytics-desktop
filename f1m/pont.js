// =====================================================================
// DRAFTELYX — F1 Manager 2024 : branchement dans l'application
// =====================================================================
//
// Six canaux : l'etat (installation detectee, mods et leur etat),
// l'action sur un mod (poser, retirer), la lecture de la derniere
// sauvegarde carriere (editeur), son ecriture (phase 2 : copie de
// secours obligatoire, refus jeu ouvert), et le pilotage du Race
// Engineer vocal (etat + lancer/arreter/regler). Chaque appel de la
// page est verifie : emetteur d'abord, contenu ensuite. La page ne
// recoit ni chemin, ni empreinte, ni pid — l'etat du jeu, les mods,
// les donnees de la sauvegarde et le journal du vocal, rien d'autre.
// Toute ecriture refuse quand le jeu tourne (`f1m/mods.js`).

const path = require("node:path");

const { origineAutorisee } = require("../wot/decisions");
const { installationsF1m } = require("./installation");
const { agir, estUnMod, resumerMods } = require("./mods");
const { ecrireSauvegarde, lireSauvegarde } = require("./sauvegarde");
const { creerPiloteVocal } = require("./vocal");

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

  // Pilotage du Race Engineer vocal (projet Python du poste).
  const vocal = creerPiloteVocal({ dossierDonnees: app.getPath("userData"), journal });
  app.on("will-quit", () => {
    vocal.arreter();
  });

  ipcMain.handle("rift:f1m-vocal-obtenir", (evenement) => {
    if (!autorise(evenement)) return null;
    return vocal.photographier();
  });

  ipcMain.handle("rift:f1m-vocal", (evenement, demande) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const action = demande?.action;
    let resultat;
    if (action === "regler") resultat = vocal.regler(demande?.chemin);
    else if (action === "lancer") resultat = vocal.lancer();
    else if (action === "arreter") resultat = vocal.arreter();
    else if (action === "installer") resultat = vocal.installer();
    else resultat = { ok: false, motif: "valeur-invalide" };
    return { ...resultat, instantane: vocal.photographier() };
  });

  // Ecriture de la sauvegarde (editeur, phase 2) : copie de secours
  // obligatoire dans le dossier de donnees, refus jeu ouvert (sauvegarde.js).
  ipcMain.handle("rift:f1m-sauvegarde-ecrire", async (evenement, demande) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    try {
      return await ecrireSauvegarde({
        modifications: demande?.modifications,
        dossierBackups: path.join(app.getPath("userData"), "f1m-backups"),
        journal,
      });
    } catch {
      return { ok: false, motif: "sauvegarde-illisible" };
    }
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
