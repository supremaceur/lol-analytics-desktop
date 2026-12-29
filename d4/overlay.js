// =====================================================================
// DRAFTELYX — Diablo 4 : overlay en jeu (Phase 3)
// =====================================================================
//
// La fenêtre par-dessus le jeu : toujours au premier plan, déplaçable,
// raccourcis clavier pour l'afficher/masquer et la verrouiller. Elle
// montre le panneau de builds et de tiers de la Phase 2, depuis les
// données embarquées. Depuis la Phase 4, un raccourci dédié capture
// l'écran et note l'objet survolé (OCR Windows, modules `./ocr` et
// `./notation`) — c'est la SEULE lecture, sur demande explicite :
// **jamais** de mémoire du jeu, d'injection ni de modification de son
// interface — décision durable `diablo4-voie-ocr` (dépôt du site).
//
// Trois garde-fous :
// 1. AVERTISSEMENT D'ABORD (DD7). Tant que l'avertissement n'a pas été
//    accepté sur ce poste, l'overlay ne montre que lui — jamais les
//    données. Le texte vit ICI, côté main : le rendu le reçoit, il ne
//    le fabrique pas.
// 2. ÉMETTEUR VÉRIFIÉ. Les canaux de l'overlay ne répondent qu'à la
//    fenêtre d'overlay elle-même (comparaison du webContents) ; les
//    deux canaux offerts au site passent par `origineAutorisee`, comme
//    tout le pont.
// 3. CONSTAT HONNÊTE. Fenêtré ou plein écran sans bordure : l'overlay
//    se superpose. Plein écran EXCLUSIF : Windows affiche le jeu seul,
//    l'overlay ne peut pas le couvrir — c'est dit, pas contourné.
//
// Les API Electron (BrowserWindow, globalShortcut, screen) sont
// injectées : les essais branchent des doublures, sans Electron.

"use strict";

const path = require("node:path");

const { origineAutorisee } = require("../wot/decisions");
const { creerLecteurCatalogue } = require("./catalogue");
const { lireReglages } = require("./build-actif");
const { noterObjet } = require("./notation");
const { FICHIER_REGLAGES } = require("./pont");
const {
  FICHIER_REGLAGES_OVERLAY,
  controlerOpacite,
  controlerVolet,
  ecrireReglagesOverlay,
  lireReglagesOverlay,
  positionVisible,
} = require("./overlay-reglages");

/** Raccourcis globaux, fixes pour cette phase (documentés à l'écran). */
const RACCOURCI_BASCULER = "CommandOrControl+Alt+O";
const RACCOURCI_VERROUILLER = "CommandOrControl+Alt+L";
const RACCOURCI_NOTER = "CommandOrControl+Alt+N";

/** Les trois raccourcis, tels que l'état et le rendu les annoncent. */
const RACCOURCIS = Object.freeze({
  basculer: RACCOURCI_BASCULER,
  verrouiller: RACCOURCI_VERROUILLER,
  noter: RACCOURCI_NOTER,
});

/**
 * Avertissement affiché avant la première activation (DD7). Texte
 * juridique : ne pas le modifier sans accord du propriétaire.
 */
const TEXTE_AVERTISSEMENT = [
  "Cette fenêtre s'affiche par-dessus Diablo IV. Elle est extérieure au jeu :",
  "elle ne lit pas sa mémoire, n'injecte rien et ne modifie pas son interface.",
  "Blizzard n'a pas publié de règle écrite claire sur ce type de superposition :",
  "l'activer reste votre choix et votre responsabilité. En cas de doute, jouez sans.",
].join(" ");

/**
 * @param {object} contexte
 * @param {import('electron').App} contexte.app
 * @param {import('electron').IpcMain} contexte.ipcMain
 * @param {(message: string) => void} contexte.journal
 * @param {(hote: string) => boolean} contexte.estHoteAutorise
 * @param {{ BrowserWindow: typeof import('electron').BrowserWindow,
 *           globalShortcut: import('electron').GlobalShortcut,
 *           screen: import('electron').Screen }} contexte.electron
 * @param {string} [contexte.dossierDonnees] remplaçable en test (saisons)
 * @param {{ lireEcran: typeof import('./ocr').lireEcran }} [contexte.ocr]
 *   remplaçable en test (pas de capture réelle dans les essais)
 */
function brancherOverlayD4({ app, ipcMain, journal, estHoteAutorise, electron, dossierDonnees, ocr }) {
  const { BrowserWindow, globalShortcut, screen } = electron;
  const lireEcran = ocr && ocr.lireEcran ? ocr.lireEcran : require("./ocr").lireEcran;
  const lireCatalogue = creerLecteurCatalogue(...(dossierDonnees ? [dossierDonnees] : []));
  const cheminReglagesOverlay = path.join(app.getPath("userData"), FICHIER_REGLAGES_OVERLAY);
  const cheminReglagesD4 = path.join(app.getPath("userData"), FICHIER_REGLAGES);

  /** @type {import('electron').BrowserWindow | null} */
  let fenetre = null;

  const lireOverlay = () => lireReglagesOverlay(cheminReglagesOverlay);
  const ecrireOverlay = (reglages) => {
    try {
      ecrireReglagesOverlay(cheminReglagesOverlay, reglages);
      return true;
    } catch {
      journal("[d4] réglages d'overlay inécrivibles — valeur non retenue");
      return false;
    }
  };

  /** Zones de travail des écrans présents, au format du module de réglages. */
  function zonesDeTravail() {
    return screen.getAllDisplays().map((ecran) => ({
      x: ecran.workArea.x,
      y: ecran.workArea.y,
      largeur: ecran.workArea.width,
      hauteur: ecran.workArea.height,
    }));
  }

  function creerFenetre(reglages) {
    const position = positionVisible(reglages.position, reglages.taille, zonesDeTravail());
    const creation = new BrowserWindow({
      width: reglages.taille.largeur,
      height: reglages.taille.hauteur,
      ...(position ? { x: position.x, y: position.y } : {}),
      frame: false,
      show: false,
      resizable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      backgroundColor: "#141210",
      webPreferences: {
        preload: path.join(__dirname, "overlay", "preload.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    // « screen-saver » : au-dessus d'un jeu fenêtré ou sans bordure. Le
    // plein écran exclusif, lui, reste hors de portée (voir l'en-tête).
    creation.setAlwaysOnTop(true, "screen-saver");
    creation.setOpacity(reglages.opacite);
    if (reglages.verrouille) creation.setIgnoreMouseEvents(true);
    creation.loadFile(path.join(__dirname, "overlay", "overlay.html"));

    const memoriserCadre = () => {
      if (!fenetre || fenetre.isDestroyed()) return;
      const cadre = fenetre.getBounds();
      ecrireOverlay({
        ...lireOverlay(),
        position: { x: cadre.x, y: cadre.y },
        taille: { largeur: cadre.width, hauteur: cadre.height },
      });
    };
    creation.on("moved", memoriserCadre);
    creation.on("resized", memoriserCadre);
    creation.on("closed", () => {
      fenetre = null;
    });
    return creation;
  }

  /** L'état rendu au site et au rendu de l'overlay — jamais plus. */
  function etat() {
    const reglages = lireOverlay();
    return {
      ok: true,
      visible: Boolean(fenetre && !fenetre.isDestroyed() && fenetre.isVisible()),
      avertissementAccepte: reglages.avertissementAccepte,
      verrouille: reglages.verrouille,
      raccourcis: RACCOURCIS,
    };
  }

  function basculer() {
    if (fenetre && !fenetre.isDestroyed() && fenetre.isVisible()) {
      fenetre.hide();
      journal("[d4] overlay masqué");
      return etat();
    }
    const reglages = lireOverlay();
    if (!fenetre || fenetre.isDestroyed()) {
      fenetre = creerFenetre(reglages);
    }
    fenetre.show();
    // Le rendu redemande ses données à chaque affichage : un build actif
    // changé depuis le site entre deux affichages est ainsi rattrapé.
    fenetre.webContents.send("d4-overlay-actualiser");
    journal("[d4] overlay affiché");
    return etat();
  }

  function verrouiller(valeur) {
    if (typeof valeur !== "boolean") return { ok: false, motif: "valeur-invalide" };
    const reglages = lireOverlay();
    if (!ecrireOverlay({ ...reglages, verrouille: valeur })) {
      return { ok: false, motif: "ecriture-impossible" };
    }
    if (fenetre && !fenetre.isDestroyed()) {
      fenetre.setIgnoreMouseEvents(valeur);
      fenetre.setResizable(!valeur);
      fenetre.webContents.send("d4-overlay-actualiser");
    }
    journal(`[d4] overlay ${valeur ? "verrouillé (clics traversants)" : "déverrouillé"}`);
    return { ok: true, verrouille: valeur };
  }

  /** Les données servies au rendu — rien avant l'avertissement accepté. */
  function donneesPourRendu() {
    const reglages = lireOverlay();
    if (!reglages.avertissementAccepte) {
      return {
        ok: true,
        avertissementAccepte: false,
        texteAvertissement: TEXTE_AVERTISSEMENT,
        raccourcis: RACCOURCIS,
      };
    }
    const catalogue = lireCatalogue();
    const buildActif = catalogue.ok
      ? lireReglages(cheminReglagesD4, new Set(catalogue.saison.builds.map((b) => b.id))).buildActif
      : null;
    return {
      ok: true,
      avertissementAccepte: true,
      verrouille: reglages.verrouille,
      opacite: reglages.opacite,
      volet: reglages.volet,
      raccourcis: RACCOURCIS,
      catalogue: catalogue.ok ? { ok: true, saison: catalogue.saison } : { ok: false, motif: catalogue.motif },
      buildActif,
    };
  }

  // ------------------------------------------------------------------
  // Notation de l'objet survolé (Phase 4) : capture d'écran + OCR sur
  // demande explicite (raccourci), verdict poussé au rendu. L'overlay
  // devient invisible le temps de la capture pour ne pas se lire
  // lui-même. Tout échec donne un verdict « illisible » ou
  // « indisponible » motivé — jamais d'exception, jamais deviné.
  // ------------------------------------------------------------------
  let notationEnCours = false;

  /** Traduit un refus de lecture en motif lisible à l'écran. */
  function motifLecture(lecture) {
    const motif = lecture && typeof lecture.motif === "string" ? lecture.motif : "";
    if (motif === "aucun-pack-ocr") {
      return "Aucun pack de langue OCR Windows sur ce poste : rien ne peut être lu.";
    }
    if (motif === "delai-depasse") return "La lecture de l'écran a dépassé le délai.";
    return "Rien d'exploitable n'a été lu à l'écran.";
  }

  /** Construit le verdict complet à partir d'une lecture d'écran. */
  function construireVerdict(lecture) {
    const vide = { correspondances: [], poidsTrouve: 0, poidsTotal: 0 };
    if (!lecture || lecture.ok !== true) {
      return { verdict: "illisible", motif: motifLecture(lecture), ...vide };
    }
    const catalogue = lireCatalogue();
    if (!catalogue.ok) {
      return { verdict: "indisponible", motif: "La saison embarquée est illisible.", ...vide };
    }
    const buildActif = lireReglages(
      cheminReglagesD4,
      new Set(catalogue.saison.builds.map((b) => b.id))
    ).buildActif;
    const build = buildActif
      ? catalogue.saison.builds.find((b) => b.id === buildActif) ?? null
      : null;
    if (!build) {
      return {
        verdict: "indisponible",
        motif: "Aucun build suivi — choisis-le dans l'application, écran Diablo 4.",
        ...vide,
      };
    }
    return noterObjet(lecture.lignes, build, catalogue.saison);
  }

  async function noterObjetVise() {
    const reglages = lireOverlay();
    if (!reglages.avertissementAccepte) return;
    if (notationEnCours) return;
    notationEnCours = true;
    try {
      if (!fenetre || fenetre.isDestroyed() || !fenetre.isVisible()) basculer();
      let lecture;
      // Invisible pendant la capture : l'overlay ne doit pas se lire lui-même.
      if (fenetre && !fenetre.isDestroyed()) fenetre.setOpacity(0);
      try {
        lecture = await lireEcran();
      } finally {
        if (fenetre && !fenetre.isDestroyed()) fenetre.setOpacity(lireOverlay().opacite);
      }
      const verdict = construireVerdict(lecture);
      if (fenetre && !fenetre.isDestroyed()) {
        fenetre.webContents.send("d4-overlay-verdict", verdict);
      }
      journal(`[d4] objet noté : ${verdict.verdict} (${verdict.motif})`);
    } finally {
      notationEnCours = false;
    }
  }

  // ------------------------------------------------------------------
  // Canaux du RENDU DE L'OVERLAY : seul l'émetteur de notre fenêtre
  // locale est servi. Le site ne les atteint pas, et réciproquement.
  // ------------------------------------------------------------------
  const estRenduOverlay = (evenement) =>
    Boolean(fenetre && !fenetre.isDestroyed() && evenement.sender === fenetre.webContents);

  ipcMain.handle("rift:d4-overlay-donnees", (evenement) => {
    if (!estRenduOverlay(evenement)) return null;
    return donneesPourRendu();
  });

  ipcMain.handle("rift:d4-overlay-accepter", (evenement) => {
    if (!estRenduOverlay(evenement)) return null;
    if (!ecrireOverlay({ ...lireOverlay(), avertissementAccepte: true })) {
      return { ok: false, motif: "ecriture-impossible" };
    }
    journal("[d4] avertissement d'overlay accepté sur ce poste");
    return donneesPourRendu();
  });

  ipcMain.handle("rift:d4-overlay-refuser", (evenement) => {
    if (!estRenduOverlay(evenement)) return null;
    // Rien n'est mémorisé : l'avertissement se représentera.
    if (fenetre && !fenetre.isDestroyed()) fenetre.hide();
    journal("[d4] avertissement d'overlay refusé — overlay masqué");
    return { ok: true };
  });

  ipcMain.handle("rift:d4-overlay-verrouiller", (evenement, demande) => {
    if (!estRenduOverlay(evenement)) return null;
    return verrouiller(demande?.verrouille);
  });

  ipcMain.handle("rift:d4-overlay-opacite", (evenement, demande) => {
    if (!estRenduOverlay(evenement)) return null;
    const controle = controlerOpacite(demande?.valeur);
    if (!controle.ok) return controle;
    if (!ecrireOverlay({ ...lireOverlay(), opacite: controle.opacite })) {
      return { ok: false, motif: "ecriture-impossible" };
    }
    if (fenetre && !fenetre.isDestroyed()) fenetre.setOpacity(controle.opacite);
    return { ok: true, opacite: controle.opacite };
  });

  ipcMain.handle("rift:d4-overlay-volet", (evenement, demande) => {
    if (!estRenduOverlay(evenement)) return null;
    const controle = controlerVolet(demande?.volet);
    if (!controle.ok) return controle;
    if (!ecrireOverlay({ ...lireOverlay(), volet: controle.volet })) {
      return { ok: false, motif: "ecriture-impossible" };
    }
    journal(`[d4] overlay sur le volet « ${controle.volet} »`);
    return { ok: true, volet: controle.volet };
  });

  ipcMain.handle("rift:d4-overlay-masquer", (evenement) => {
    if (!estRenduOverlay(evenement)) return null;
    if (fenetre && !fenetre.isDestroyed()) fenetre.hide();
    journal("[d4] overlay masqué");
    return { ok: true };
  });

  // ------------------------------------------------------------------
  // Canaux du SITE : état et bascule, vérifiés comme tout le pont.
  // ------------------------------------------------------------------
  const autorise = (evenement) =>
    origineAutorisee(evenement?.senderFrame?.url, estHoteAutorise, app.isPackaged);

  ipcMain.handle("rift:d4-overlay-etat", (evenement) => {
    if (!autorise(evenement)) return null;
    return etat();
  });

  ipcMain.handle("rift:d4-overlay-basculer", (evenement) => {
    if (!autorise(evenement)) return null;
    return basculer();
  });

  // ------------------------------------------------------------------
  // Raccourcis globaux. Le branchement se fait app prête (main.js).
  // Un échec d'enregistrement (raccourci pris par un autre programme)
  // est journalisé, jamais silencieux.
  // ------------------------------------------------------------------
  for (const [raccourci, action] of [
    [RACCOURCI_BASCULER, () => basculer()],
    [
      RACCOURCI_VERROUILLER,
      () => {
        const reglages = lireOverlay();
        if (!reglages.avertissementAccepte) return;
        verrouiller(!reglages.verrouille);
      },
    ],
    [
      RACCOURCI_NOTER,
      () =>
        noterObjetVise().catch(() => {
          journal("[d4] notation interrompue par une erreur inattendue");
        }),
    ],
  ]) {
    let pris = false;
    try {
      pris = globalShortcut.register(raccourci, action);
    } catch {
      pris = false;
    }
    if (!pris) journal(`[d4] raccourci ${raccourci} indisponible (pris par un autre programme ?)`);
  }

  return { basculer, etat, verrouiller };
}

module.exports = {
  RACCOURCI_BASCULER,
  RACCOURCI_VERROUILLER,
  RACCOURCI_NOTER,
  TEXTE_AVERTISSEMENT,
  brancherOverlayD4,
};
