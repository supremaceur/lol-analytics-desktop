// =====================================================================
// DRAFTELYX — F1 Manager 2024 : branchement dans l'application
// =====================================================================
//
// Neuf canaux : l'etat (installation detectee, mods et leur etat),
// l'action sur un mod (poser, retirer), la lecture de la derniere
// sauvegarde carriere (editeur), son ecriture (phase 2 : copie de
// secours obligatoire, refus jeu ouvert), le pilotage du Race
// Engineer vocal (etat + lancer/arreter/regler), celui du dashboard
// temps reel (etat + lancer/arreter, lancement auto a l'ouverture de
// la page /f1m/dashboard, 1.2.65+), et l'analyse du
// dossier Paks complet (mods tiers compris, quarantaine reversible,
// 1.2.59+). Chaque appel de la
// page est verifie : emetteur d'abord, contenu ensuite. La page ne
// recoit ni chemin, ni empreinte, ni pid — l'etat du jeu, les mods,
// les donnees de la sauvegarde et le journal du vocal, rien d'autre.
// Toute ecriture refuse quand le jeu tourne (`f1m/mods.js`).

const path = require("node:path");

const { origineAutorisee } = require("../wot/decisions");
const { creerPiloteDashboard } = require("./dashboard");
const { installationsF1m } = require("./installation");
const { agir, estUnMod, resumerMods } = require("./mods");
const { analyserPaks, bougerPak } = require("./paks");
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
  // Dashboard temps réel : même projet, processus séparé (port 8123).
  const dash = creerPiloteDashboard({ dossierDonnees: app.getPath("userData"), journal });
  app.on("will-quit", () => {
    vocal.arreter();
    dash.arreter();
  });

  // Lancement AUTOMATIQUE du dashboard à l'ouverture de la page
  // /f1m/dashboard (constat du 28/12/2026 : la page disait « ne répond
  // pas » sans aucun bouton pour le lancer — la sonde de la page déjà
  // déployée le trouve dès qu'il tourne, aucun changement du site requis).
  // Au plus une tentative toutes les 30 s : si un dashboard externe
  // occupe déjà le port, le nôtre s'éteint tout seul et on ne spamme pas.
  let derniereTentativeAuto = 0;
  function lancerAuto(url) {
    if (!origineAutorisee(url, estHoteAutorise, app.isPackaged)) return;
    let chemin;
    try {
      chemin = new URL(url).pathname;
    } catch {
      return;
    }
    if (!chemin.startsWith("/f1m/dashboard")) return;
    const instantane = dash.photographier();
    if (instantane.etat === "lance" || instantane.projet !== "present") return;
    const maintenant = Date.now();
    if (maintenant - derniereTentativeAuto < 30_000) return;
    derniereTentativeAuto = maintenant;
    const resultat = dash.lancer();
    if (resultat.ok) journal("[f1m-dash] lancement auto (page dashboard ouverte)");
  }
  app.on("web-contents-created", (_evenement, contenu) => {
    contenu.on("did-navigate", (_e, url) => lancerAuto(url));
    contenu.on("did-navigate-in-page", (_e, url) => lancerAuto(url));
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

  ipcMain.handle("rift:f1m-dash-obtenir", (evenement) => {
    if (!autorise(evenement)) return null;
    return dash.photographier();
  });

  ipcMain.handle("rift:f1m-dash", (evenement, demande) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const action = demande?.action;
    let resultat;
    if (action === "lancer") resultat = dash.lancer();
    else if (action === "arreter") resultat = dash.arreter();
    else resultat = { ok: false, motif: "valeur-invalide" };
    return { ...resultat, instantane: dash.photographier() };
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

  // Analyse du dossier des paks (tous mods confondus) et quarantaine
  // reversible des mods tiers. Vanilla et Draftelyx sont proteges.
  ipcMain.handle("rift:f1m-paks", async (evenement, demande) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const dossierQuarantaine = path.join(app.getPath("userData"), "f1m-paks-retires");
    const action = demande?.action;
    if (action === "analyser") {
      return analyserPaks({ installations: installations(), dossierQuarantaine });
    }
    if (action === "retirer" || action === "restaurer") {
      const resultat = await bougerPak({
        action,
        nom: demande?.nom,
        installations: installations(),
        dossierQuarantaine,
        ...(jeuOuvert ? { ouvert: jeuOuvert } : {}),
      });
      if (resultat.ok) journal(`[f1m-paks] ${action} ${demande.nom} (${resultat.deplaces.length} fichiers)`);
      return { ...resultat, instantane: analyserPaks({ installations: installations(), dossierQuarantaine }) };
    }
    return { ok: false, motif: "valeur-invalide" };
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
