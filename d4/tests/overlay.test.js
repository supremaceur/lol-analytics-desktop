// Essais de l'overlay Diablo 4 (Phase 3) : réglages (liste fermée),
// avertissement d'abord, fenêtre et raccourcis. Sans Electron : fausses
// fenêtres, faux raccourcis, faux écrans, dossiers temporaires.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  FICHIER_REGLAGES_OVERLAY,
  REGLAGES_OVERLAY_DEFAUT,
  controlerOpacite,
  controlerVolet,
  normaliserReglagesOverlay,
  positionVisible,
} = require("../overlay-reglages");
const {
  RACCOURCI_BASCULER,
  RACCOURCI_VERROUILLER,
  RACCOURCI_NOTER,
  TEXTE_AVERTISSEMENT,
  brancherOverlayD4,
} = require("../overlay");
const { squeletteSaison } = require("../outils/nouvelle-saison");

function dossierTemporaire(prefixe) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefixe));
}

/** La même saison minimale que les essais du pont. */
function poserSaison(dossier) {
  const saison = squeletteSaison(16, "Saison 16", "2026-12-01");
  saison.saison.courante = true;
  saison.competences.push({
    id: "barbare-tourbillon",
    classe: "barbare",
    nom: "Tourbillon",
    nomEn: "Whirlwind",
  });
  saison.affixes.push({
    id: "chance-de-coups-critiques",
    nom: "Chance de coups critiques",
    nomEn: "Critical Strike Chance",
  });
  saison.builds.push({
    id: "barbare-tourbillon-s16",
    classe: "barbare",
    nom: "Barbare Tourbillon",
    tier: "S",
    source: "https://exemple.test/b",
    competences: [{ id: "barbare-tourbillon" }],
    affixes: [{ id: "chance-de-coups-critiques", poids: 1 }],
  });
  fs.writeFileSync(path.join(dossier, "saison-16.json"), JSON.stringify(saison), "utf8");
}

// ---------------------------------------------------------------------
// Réglages : normalisation (répare), contrôles (refusent).
// ---------------------------------------------------------------------

test("réglages d'overlay : un fichier abîmé retombe sur les défauts, champ par champ", () => {
  assert.deepEqual(normaliserReglagesOverlay("n'importe quoi"), REGLAGES_OVERLAY_DEFAUT);
  const repare = normaliserReglagesOverlay({
    avertissementAccepte: true,
    verrouille: "oui", // pas un booléen → défaut
    opacite: 7, // hors bornes → défaut
    position: { x: 100, y: 50 },
    taille: { largeur: 10, hauteur: 10 }, // trop petit → défaut
    intrus: "ignoré",
  });
  assert.equal(repare.avertissementAccepte, true);
  assert.equal(repare.verrouille, false);
  assert.equal(repare.opacite, REGLAGES_OVERLAY_DEFAUT.opacite);
  assert.deepEqual(repare.position, { x: 100, y: 50 });
  assert.deepEqual(repare.taille, REGLAGES_OVERLAY_DEFAUT.taille);
  assert.equal("intrus" in repare, false);
});

test("l'opacité demandée par le rendu est REFUSÉE hors bornes, jamais corrigée", () => {
  assert.equal(controlerOpacite("0.5").motif, "valeur-invalide");
  assert.equal(controlerOpacite(Number.NaN).motif, "valeur-invalide");
  assert.equal(controlerOpacite(0.1).motif, "hors-bornes");
  assert.equal(controlerOpacite(1.2).motif, "hors-bornes");
  assert.deepEqual(controlerOpacite(0.8), { ok: true, opacite: 0.8 });
});

test("le volet demandé par le rendu est REFUSÉ hors liste, mémorisé sinon (DD10)", async () => {
  assert.equal(controlerVolet("eternel").motif, "volet-inconnu");
  assert.equal(controlerVolet(42).motif, "volet-inconnu");
  assert.deepEqual(controlerVolet("histoire"), { ok: true, volet: "histoire" });
  // Un fichier au volet inconnu retombe sur « saison ».
  assert.equal(normaliserReglagesOverlay({ volet: "campagne" }).volet, "saison");
  assert.equal(normaliserReglagesOverlay({ volet: "histoire" }).volet, "histoire");

  const { canaux, utilisateur } = brancherFaux();
  fs.writeFileSync(
    path.join(utilisateur, FICHIER_REGLAGES_OVERLAY),
    JSON.stringify({ ...REGLAGES_OVERLAY_DEFAUT, avertissementAccepte: true }),
    "utf8"
  );
  await canaux.get("rift:d4-overlay-basculer")(SITE);
  const rendu = { sender: FausseFenetre.creees[0].webContents };

  assert.equal((await canaux.get("rift:d4-overlay-volet")(rendu, { volet: "eternel" })).motif, "volet-inconnu");
  assert.deepEqual(await canaux.get("rift:d4-overlay-volet")(rendu, { volet: "histoire" }), {
    ok: true,
    volet: "histoire",
  });
  const memorise = JSON.parse(
    fs.readFileSync(path.join(utilisateur, FICHIER_REGLAGES_OVERLAY), "utf8")
  );
  assert.equal(memorise.volet, "histoire");
  const donnees = await canaux.get("rift:d4-overlay-donnees")(rendu);
  assert.equal(donnees.volet, "histoire");
});

test("une position sur un écran débranché est abandonnée (recentrage)", () => {
  const taille = { largeur: 380, hauteur: 560 };
  const ecran = [{ x: 0, y: 0, largeur: 1920, hauteur: 1080 }];
  assert.deepEqual(positionVisible({ x: 200, y: 100 }, taille, ecran), { x: 200, y: 100 });
  assert.equal(positionVisible({ x: 5000, y: 100 }, taille, ecran), null); // à droite, hors champ
  assert.equal(positionVisible({ x: 200, y: 2000 }, taille, ecran), null); // sous l'écran
  assert.equal(positionVisible(null, taille, ecran), null);
});

// ---------------------------------------------------------------------
// Branchement complet, sans Electron.
// ---------------------------------------------------------------------

class FausseFenetre {
  constructor(options) {
    this.options = options;
    this.visible = false;
    this.detruite = false;
    this.opacite = null;
    this.ignoreSouris = null;
    this.redimensionnable = true;
    this.auDessus = null;
    this.fichierCharge = null;
    this.cadre = { x: 10, y: 20, width: 380, height: 560 };
    this.ecoutes = new Map();
    this.webContents = {
      envois: [],
      charges: [],
      send: (canal, charge) => {
        this.webContents.envois.push(canal);
        this.webContents.charges.push(charge);
      },
    };
    FausseFenetre.creees.push(this);
  }
  setAlwaysOnTop(actif, niveau) { this.auDessus = { actif, niveau }; }
  setOpacity(valeur) { this.opacite = valeur; }
  setIgnoreMouseEvents(valeur) { this.ignoreSouris = valeur; }
  setResizable(valeur) { this.redimensionnable = valeur; }
  loadFile(chemin) { this.fichierCharge = chemin; }
  on(evenement, rappel) { this.ecoutes.set(evenement, rappel); }
  show() { this.visible = true; }
  hide() { this.visible = false; }
  isVisible() { return this.visible; }
  isDestroyed() { return this.detruite; }
  getBounds() { return this.cadre; }
}
FausseFenetre.creees = [];

function brancherFaux(ocr) {
  const donnees = dossierTemporaire("d4-overlay-donnees-");
  const utilisateur = dossierTemporaire("d4-overlay-user-");
  poserSaison(donnees);
  FausseFenetre.creees = [];
  const raccourcis = new Map();
  const canaux = new Map();
  brancherOverlayD4({
    ...(ocr ? { ocr } : {}),
    app: { isPackaged: false, getPath: () => utilisateur },
    ipcMain: { handle: (canal, fonction) => canaux.set(canal, fonction) },
    journal: () => {},
    estHoteAutorise: (hote) => hote === "localhost:3000",
    electron: {
      BrowserWindow: FausseFenetre,
      globalShortcut: { register: (acc, action) => (raccourcis.set(acc, action), true) },
      screen: {
        getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
      },
    },
    dossierDonnees: donnees,
  });
  return { canaux, raccourcis, utilisateur };
}

const SITE = { senderFrame: { url: "http://localhost:3000/d4" } };
const PIRATE = { senderFrame: { url: "https://pirate.example/" } };

test("overlay : avertissement d'abord, données seulement après acceptation", async () => {
  const { canaux, utilisateur } = brancherFaux();

  // Le site voit l'état et bascule ; un intrus ne voit rien.
  assert.equal(await canaux.get("rift:d4-overlay-etat")(PIRATE), null);
  const avant = await canaux.get("rift:d4-overlay-etat")(SITE);
  assert.deepEqual(
    { visible: avant.visible, accepte: avant.avertissementAccepte },
    { visible: false, accepte: false }
  );

  const apresBascule = await canaux.get("rift:d4-overlay-basculer")(SITE);
  assert.equal(apresBascule.visible, true);
  const fenetre = FausseFenetre.creees[0];
  assert.equal(fenetre.options.frame, false);
  assert.equal(fenetre.options.skipTaskbar, true);
  assert.equal(fenetre.options.fullscreenable, false);
  assert.deepEqual(fenetre.auDessus, { actif: true, niveau: "screen-saver" });
  assert.match(fenetre.fichierCharge, /overlay\.html$/);
  assert.match(fenetre.options.webPreferences.preload, /preload\.js$/);
  assert.equal(fenetre.options.webPreferences.contextIsolation, true);

  // Le rendu de la fenêtre est servi ; tout autre émetteur est refusé.
  const rendu = { sender: fenetre.webContents };
  assert.equal(await canaux.get("rift:d4-overlay-donnees")({ sender: {} }), null);
  const voile = await canaux.get("rift:d4-overlay-donnees")(rendu);
  assert.equal(voile.avertissementAccepte, false);
  assert.equal(voile.texteAvertissement, TEXTE_AVERTISSEMENT);
  assert.equal("catalogue" in voile, false); // rien du jeu de données avant accord

  // Refuser masque sans rien mémoriser.
  await canaux.get("rift:d4-overlay-refuser")(rendu);
  assert.equal(fenetre.visible, false);
  assert.equal(
    fs.existsSync(path.join(utilisateur, FICHIER_REGLAGES_OVERLAY)) &&
      JSON.parse(fs.readFileSync(path.join(utilisateur, FICHIER_REGLAGES_OVERLAY), "utf8"))
        .avertissementAccepte,
    false
  );

  // Accepter ouvre les données, et c'est mémorisé sur le poste.
  const ouvert = await canaux.get("rift:d4-overlay-accepter")(rendu);
  assert.equal(ouvert.avertissementAccepte, true);
  assert.equal(ouvert.catalogue.ok, true);
  assert.equal(ouvert.catalogue.saison.saison.numero, 16);
  const memorise = JSON.parse(
    fs.readFileSync(path.join(utilisateur, FICHIER_REGLAGES_OVERLAY), "utf8")
  );
  assert.equal(memorise.avertissementAccepte, true);
});

test("overlay : build actif lu, verrou, opacité, cadre mémorisé, raccourcis", async () => {
  const { canaux, raccourcis, utilisateur } = brancherFaux();

  // Avertissement déjà accepté, build actif choisi depuis l'écran /d4.
  fs.writeFileSync(
    path.join(utilisateur, FICHIER_REGLAGES_OVERLAY),
    JSON.stringify({ ...REGLAGES_OVERLAY_DEFAUT, avertissementAccepte: true }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(utilisateur, "d4-reglages.json"),
    JSON.stringify({ version: 1, buildActif: "barbare-tourbillon-s16" }),
    "utf8"
  );

  await canaux.get("rift:d4-overlay-basculer")(SITE);
  const fenetre = FausseFenetre.creees[0];
  const rendu = { sender: fenetre.webContents };
  assert.deepEqual(fenetre.webContents.envois, ["d4-overlay-actualiser"]);

  const donnees = await canaux.get("rift:d4-overlay-donnees")(rendu);
  assert.equal(donnees.buildActif, "barbare-tourbillon-s16");
  assert.deepEqual(donnees.raccourcis, {
    basculer: RACCOURCI_BASCULER,
    verrouiller: RACCOURCI_VERROUILLER,
    noter: RACCOURCI_NOTER,
  });

  // Verrou : clics traversants, plus de redimensionnement, mémorisé.
  assert.equal((await canaux.get("rift:d4-overlay-verrouiller")(rendu, { verrouille: "oui" })).motif, "valeur-invalide");
  const verrouille = await canaux.get("rift:d4-overlay-verrouiller")(rendu, { verrouille: true });
  assert.equal(verrouille.ok, true);
  assert.equal(fenetre.ignoreSouris, true);
  assert.equal(fenetre.redimensionnable, false);

  // Opacité : refus hors bornes, appliquée et mémorisée sinon.
  assert.equal((await canaux.get("rift:d4-overlay-opacite")(rendu, { valeur: 3 })).motif, "hors-bornes");
  await canaux.get("rift:d4-overlay-opacite")(rendu, { valeur: 0.6 });
  assert.equal(fenetre.opacite, 0.6);

  // Déplacement : le cadre est mémorisé pour la prochaine session.
  fenetre.cadre = { x: 640, y: 320, width: 400, height: 600 };
  fenetre.ecoutes.get("moved")();
  const ecrit = JSON.parse(fs.readFileSync(path.join(utilisateur, FICHIER_REGLAGES_OVERLAY), "utf8"));
  assert.deepEqual(ecrit.position, { x: 640, y: 320 });
  assert.deepEqual(ecrit.taille, { largeur: 400, hauteur: 600 });
  assert.equal(ecrit.opacite, 0.6);
  assert.equal(ecrit.verrouille, true);

  // Les trois raccourcis sont enregistrés ; celui de bascule masque puis remontre.
  assert.deepEqual([...raccourcis.keys()], [RACCOURCI_BASCULER, RACCOURCI_VERROUILLER, RACCOURCI_NOTER]);
  raccourcis.get(RACCOURCI_BASCULER)();
  assert.equal(fenetre.visible, false);
  raccourcis.get(RACCOURCI_BASCULER)();
  assert.equal(fenetre.visible, true);
  // Celui du verrou bascule l'état mémorisé.
  raccourcis.get(RACCOURCI_VERROUILLER)();
  assert.equal(fenetre.ignoreSouris, false);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(utilisateur, FICHIER_REGLAGES_OVERLAY), "utf8")).verrouille,
    false
  );
});

test("overlay : une position hors des écrans présents n'est pas réutilisée", async () => {
  const { canaux, utilisateur } = brancherFaux();
  fs.writeFileSync(
    path.join(utilisateur, FICHIER_REGLAGES_OVERLAY),
    JSON.stringify({
      ...REGLAGES_OVERLAY_DEFAUT,
      avertissementAccepte: true,
      position: { x: 5000, y: 100 }, // écran débranché depuis
    }),
    "utf8"
  );
  await canaux.get("rift:d4-overlay-basculer")(SITE);
  const fenetre = FausseFenetre.creees[0];
  assert.equal("x" in fenetre.options, false); // recentrage laissé à Electron
  assert.equal("y" in fenetre.options, false);
});

test("notation (Phase 4) : capture sur raccourci, overlay invisible pendant, verdict poussé", async () => {
  const lectures = [];
  const ocr = {
    lireEcran: async () => {
      // Au moment de la capture, l'overlay doit être invisible (opacité 0).
      lectures.push(FausseFenetre.creees[0].opacite);
      return { ok: true, langue: "fr-FR", lignes: ["+ 7,5 % de chances de coups critiques"] };
    },
  };
  const { raccourcis, utilisateur } = brancherFaux(ocr);
  fs.writeFileSync(
    path.join(utilisateur, FICHIER_REGLAGES_OVERLAY),
    JSON.stringify({ ...REGLAGES_OVERLAY_DEFAUT, avertissementAccepte: true }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(utilisateur, "d4-reglages.json"),
    JSON.stringify({ version: 1, buildActif: "barbare-tourbillon-s16" }),
    "utf8"
  );

  // Le raccourci affiche l'overlay si besoin, capture, note, pousse.
  await raccourcis.get(RACCOURCI_NOTER)();
  const fenetre = FausseFenetre.creees[0];
  assert.deepEqual(lectures, [0]); // invisible pendant la capture
  assert.equal(fenetre.opacite, REGLAGES_OVERLAY_DEFAUT.opacite); // restaurée après
  assert.equal(fenetre.webContents.envois.includes("d4-overlay-verdict"), true);
  const verdict = fenetre.webContents.charges.at(-1);
  assert.equal(verdict.verdict, "S"); // poids 1/1 retrouvé
  assert.equal(verdict.poidsTrouve, 1);
  assert.deepEqual(verdict.correspondances.map((c) => c.id), ["chance-de-coups-critiques"]);
});

test("notation : échec d'OCR et build absent donnent des refus motivés, jamais devinés", async () => {
  // OCR indisponible → « illisible » avec le motif du pack manquant.
  {
    const ocr = { lireEcran: async () => ({ ok: false, motif: "aucun-pack-ocr" }) };
    const { raccourcis, utilisateur } = brancherFaux(ocr);
    fs.writeFileSync(
      path.join(utilisateur, FICHIER_REGLAGES_OVERLAY),
      JSON.stringify({ ...REGLAGES_OVERLAY_DEFAUT, avertissementAccepte: true }),
      "utf8"
    );
    await raccourcis.get(RACCOURCI_NOTER)();
    const verdict = FausseFenetre.creees[0].webContents.charges.at(-1);
    assert.equal(verdict.verdict, "illisible");
    assert.match(verdict.motif, /pack de langue OCR/);
  }
  // Pas de build suivi → « indisponible ».
  {
    const ocr = { lireEcran: async () => ({ ok: true, langue: "fr-FR", lignes: ["texte"] }) };
    const { raccourcis, utilisateur } = brancherFaux(ocr);
    fs.writeFileSync(
      path.join(utilisateur, FICHIER_REGLAGES_OVERLAY),
      JSON.stringify({ ...REGLAGES_OVERLAY_DEFAUT, avertissementAccepte: true }),
      "utf8"
    );
    await raccourcis.get(RACCOURCI_NOTER)();
    const verdict = FausseFenetre.creees[0].webContents.charges.at(-1);
    assert.equal(verdict.verdict, "indisponible");
    assert.match(verdict.motif, /Aucun build suivi/);
  }
  // Avertissement pas accepté → rien : ni capture, ni verdict.
  {
    let capture = 0;
    const ocr = { lireEcran: async () => (capture++, { ok: true, langue: "fr", lignes: [] }) };
    const { raccourcis } = brancherFaux(ocr);
    await raccourcis.get(RACCOURCI_NOTER)();
    assert.equal(capture, 0);
    assert.equal(FausseFenetre.creees.length, 0);
  }
});
