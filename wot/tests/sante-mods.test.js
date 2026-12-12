const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { CODES_MOD, FORME_DE_CODE } = require("../codes-mods");
const { instantane } = require("../decisions");
const { empreinte } = require("../installeur-mods");
const { REGLAGES_PAR_DEFAUT } = require("../reglages");
const { FIN_DU_JOURNAL, diagnostiquer, lireJournal, lireLigne, pastilleDe } = require("../sante-mods");

// ⚠️ Tout se passe dans de FAUX dossiers d'installation, sous le dossier
// temporaire du systeme : aucun test ne touche un vrai jeu.

const AVEC_CODE = Buffer.from("PK res/scripts/client/gui/mods/mod_draftelyx_reticule.pyc ...");
const SANS_CODE = Buffer.from("PK res/audioww/sixthSense.mp3 ...");
const PAQUETS = [
  { id: "reticules", version: "0.1.0", sha256: empreinte(AVEC_CODE) },
  { id: "sixieme_sens_son", version: "0.1.0", sha256: empreinte(SANS_CODE) },
  { id: "battle_report", version: "0.2.0", sha256: empreinte(AVEC_CODE) },
];
const POSE = Date.UTC(2026, 11, 11, 10, 0, 0) / 1000;
const APRES = POSE + 3600;
const AVANT = POSE - 3600;

function monde({ version = "2.4.2.1" } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-sante-"));
  const racine = path.join(base, "World_of_Tanks_EU");
  fs.mkdirSync(path.join(racine, "mods", version), { recursive: true });
  fs.writeFileSync(path.join(racine, "paths.xml"), `<root><Paths><Path>./mods/${version}</Path></Paths></root>`);
  const installation = { racine, version, royaume: "EU" };
  const poser = (id, v, contenu, dossier = version) => {
    const chemin = path.join(racine, "mods", dossier, `fr.draftelyx.${id}_${v}.wotmod`);
    fs.mkdirSync(path.dirname(chemin), { recursive: true });
    fs.writeFileSync(chemin, contenu);
    fs.utimesSync(chemin, POSE, POSE);
  };
  const journal = (lignes, { fichier = "game.log", quand = APRES } = {}) => {
    const chemin = path.join(racine, fichier);
    fs.writeFileSync(chemin, lignes.join("\r\n") + "\r\n");
    fs.utimesSync(chemin, quand, quand);
  };
  const tout = () => fs.readdirSync(base, { recursive: true }).sort();
  return { base, racine, installation, poser, journal, tout, version };
}
const nettoyer = (m) => fs.rmSync(m.base, { recursive: true, force: true });
const leMod = (diagnostic, id) => diagnostic.mods.find((mod) => mod.id === id);
const controle = (mod, id) => mod.controles.find((c) => c.id === id);

test("lireLigne : ne reconnait que nos lignes, et n'en rend jamais le texte", () => {
  assert.equal(lireLigne("2026-12-11 10:00:00.000: INFO: [PY_DEBUG] Mod package 'c:/jeu/mods/aslain.x.wotmod' loaded"), null);
  assert.equal(lireLigne("[com.autre.mod 1.0.0] pret"), null);
  assert.deepEqual(lireLigne("2026-12-11 10:00:00.000: INFO: [fr.draftelyx.reticules 0.1.0] pret (essai : True)"), {
    id: "reticules",
    version: "0.1.0",
    genre: "pret",
  });
  assert.deepEqual(lireLigne("[fr.draftelyx.reticules 0.1.0] chargement abandonne, le jeu garde son viseur : ImportError('x',)"), {
    id: "reticules",
    version: "0.1.0",
    genre: "abandon",
  });
  assert.equal(lireLigne("[fr.draftelyx.reticules 0.1.0] geste active introuvable : le mod ne fait rien").genre, "abandon");
  assert.equal(lireLigne("[fr.draftelyx.reticules 0.1.0] dessiner : AttributeError('C:\\\\Users\\\\kevin',)").genre, "erreur");
  assert.equal(lireLigne("[fr.draftelyx.reticules 0.1.0] viseur du jeu a l'ecran : True").genre, "info");
  assert.equal(lireLigne("[fr.draftelyx.reticules 0.1.0] images creees (37)").genre, "info");
  assert.deepEqual(lireLigne("[DRAFTELYX Battle Report] charge, version 0.2.0"), { id: "battle_report", version: "0.2.0", genre: "pret" });
  assert.equal(lireLigne("[DRAFTELYX Battle Report] chargement impossible, mod inactif").genre, "abandon");
  assert.equal(lireLigne("[DRAFTELYX Battle Report] message : erreur ignoree").genre, "erreur");
  assert.equal(lireLigne("[DRAFTELYX Battle Report] canal des messages branche").genre, "info");
});

test("pastilleDe : le plus grave l'emporte, les etats neutres ne comptent pas", () => {
  const de = (...etats) => pastilleDe(etats.map((etat) => ({ etat })));
  assert.equal(de("vert", "vert", "sans-objet", "non-verifie", "sans-code"), "vert");
  assert.equal(de("vert", "gris"), "gris");
  assert.equal(de("gris", "orange", "vert"), "orange");
  assert.equal(de("orange", "rouge", "gris"), "rouge");
  // Rien de verifie : jamais de vert par defaut.
  assert.equal(de("sans-objet", "non-verifie"), "gris");
});

test("mod sain : pose, intact, charge par le jeu depuis sa pose -> vert", () => {
  const m = monde();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)", "[fr.draftelyx.reticules 0.1.0] images creees (37)"]);
  const diagnostic = diagnostiquer(m.installation, PAQUETS);
  assert.equal(diagnostic.dossier, "2.4.2.1");
  assert.equal(diagnostic.journal.fichier, "game.log");
  const mod = leMod(diagnostic, "reticules");
  assert.equal(mod.pastille, "vert");
  assert.deepEqual(mod.codes, []);
  assert.deepEqual(
    mod.controles.map((c) => [c.id, c.etat]),
    [
      ["presence", "vert"],
      ["version", "vert"],
      ["integrite", "vert"],
      ["doublon", "vert"],
      ["acces", "vert"],
      ["chargement", "vert"],
      ["dependances", "sans-objet"],
      ["conflit", "non-verifie"],
    ],
  );
  nettoyer(m);
});

test("jamais de vert sans preuve de chargement : pas de journal, pas de ligne, jeu pas relance", () => {
  const m = monde();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  let mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  assert.deepEqual([mod.pastille, controle(mod, "chargement").motif], ["gris", "pas-de-journal"]);

  m.journal(["2026-12-11 10:00:00.000: INFO: autre chose", "[com.autre.mod 1.0.0] pret"]);
  mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  assert.deepEqual([mod.pastille, controle(mod, "chargement").motif], ["gris", "pas-de-ligne"]);

  // Le journal date d'avant la pose : il parle d'un autre lancement.
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)"], { quand: AVANT });
  mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  assert.deepEqual([mod.pastille, controle(mod, "chargement").motif], ["gris", "jeu-pas-relance"]);

  // La ligne est celle d'une autre version du mod.
  m.journal(["[fr.draftelyx.reticules 0.0.9] pret (essai : True)"]);
  mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  assert.deepEqual([mod.pastille, controle(mod, "chargement").motif], ["gris", "jeu-pas-relance"]);
  nettoyer(m);
});

test("paquet altere dans le jeu -> rouge, code d'integrite", () => {
  const m = monde();
  m.poser("reticules", "0.1.0", Buffer.concat([AVEC_CODE, Buffer.from("x")]));
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)"]);
  const mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  assert.equal(mod.pastille, "rouge");
  assert.deepEqual(controle(mod, "integrite"), { id: "integrite", etat: "rouge", motif: "differente", code: CODES_MOD.PAQUET_POSE_DIFFERENT });
  assert.deepEqual(mod.codes, [CODES_MOD.PAQUET_POSE_DIFFERENT]);
  nettoyer(m);
});

test("mod reste dans l'ancien dossier du jeu -> orange, et rien sur son chargement", () => {
  const m = monde({ version: "2.5.0.0" });
  m.poser("reticules", "0.1.0", AVEC_CODE, "2.4.2.1");
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)"]);
  const mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  assert.equal(mod.pastille, "orange");
  assert.equal(controle(mod, "presence").motif, "ancien-dossier");
  assert.equal(controle(mod, "integrite").etat, "vert");
  assert.deepEqual(controle(mod, "chargement"), { id: "chargement", etat: "gris", motif: "ancien-dossier", code: null });
  assert.deepEqual(mod.codes, [CODES_MOD.ANCIEN_DOSSIER]);
  nettoyer(m);
});

test("version plus ancienne que l'embarquee, et version inconnue de l'application -> orange", () => {
  const m = monde();
  m.poser("battle_report", "0.1.1", AVEC_CODE);
  m.poser("inconnu", "1.0.0", AVEC_CODE);
  const diagnostic = diagnostiquer(m.installation, PAQUETS);
  const ancien = leMod(diagnostic, "battle_report");
  assert.deepEqual([controle(ancien, "version").motif, controle(ancien, "integrite").motif], ["depassee", "version-inconnue"]);
  const inconnu = leMod(diagnostic, "inconnu");
  assert.deepEqual([controle(inconnu, "version").motif, controle(inconnu, "integrite").etat], ["inconnue", "orange"]);
  assert.equal(inconnu.pastille, "orange");
  nettoyer(m);
});

test("deux versions du meme mod dans le dossier charge -> orange, la plus haute est jugee", () => {
  const m = monde();
  m.poser("battle_report", "0.1.1", Buffer.from("ancien"));
  m.poser("battle_report", "0.2.0", AVEC_CODE);
  m.journal(["[DRAFTELYX Battle Report] charge, version 0.2.0"]);
  const mod = leMod(diagnostiquer(m.installation, PAQUETS), "battle_report");
  assert.equal(mod.version, "0.2.0");
  assert.equal(mod.pastille, "orange");
  assert.equal(controle(mod, "doublon").motif, "plusieurs");
  assert.equal(controle(mod, "integrite").etat, "vert");
  assert.equal(controle(mod, "chargement").etat, "vert");
  assert.deepEqual(mod.codes, [CODES_MOD.DOUBLON]);
  nettoyer(m);
});

test("le journal du jeu : abandon -> rouge, erreur apres le chargement -> orange", () => {
  const m = monde();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)", "[fr.draftelyx.reticules 0.1.0] chargement abandonne, le jeu garde son viseur : KeyError('x',)"]);
  let mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  assert.deepEqual([mod.pastille, controle(mod, "chargement").motif, mod.codes], ["rouge", "abandon", [CODES_MOD.ERREUR_AU_JOURNAL]]);

  m.journal(["[fr.draftelyx.reticules 0.1.0] dessiner : ValueError('avant',)", "[fr.draftelyx.reticules 0.1.0] pret (essai : True)"]);
  mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  // Une erreur d'AVANT le dernier chargement ne compte plus.
  assert.equal(mod.pastille, "vert");

  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)", "[fr.draftelyx.reticules 0.1.0] dessiner : ValueError('apres',)"]);
  mod = leMod(diagnostiquer(m.installation, PAQUETS), "reticules");
  assert.deepEqual([mod.pastille, controle(mod, "chargement").motif, mod.codes], ["orange", "erreurs", [CODES_MOD.ERREUR_AU_JOURNAL]]);
  nettoyer(m);
});

test("le son n'a pas de code : son chargement n'est pas lisible, et ne l'empeche pas d'etre vert", () => {
  const m = monde();
  m.poser("sixieme_sens_son", "0.1.0", SANS_CODE);
  const mod = leMod(diagnostiquer(m.installation, PAQUETS), "sixieme_sens_son");
  assert.deepEqual(controle(mod, "chargement"), { id: "chargement", etat: "sans-code", motif: "sans-code", code: null });
  assert.equal(controle(mod, "conflit").etat, "non-verifie");
  assert.equal(mod.pastille, "vert");
  nettoyer(m);
});

test("les deux journaux sont lus : un game.log plus recent ne cache pas nos lignes de python.log", () => {
  const m = monde();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)"], { fichier: "python.log" });
  assert.equal(diagnostiquer(m.installation, PAQUETS).journal.fichier, "python.log");
  // Constat du 12 dec. 2026 : le jeu ecrit sans cesse dans game.log, nos mods ailleurs.
  m.journal(["rien de nous"], { fichier: "game.log", quand: APRES + 60 });
  const diagnostic = diagnostiquer(m.installation, PAQUETS);
  assert.equal(diagnostic.journal.fichier, "python.log");
  assert.equal(controle(leMod(diagnostic, "reticules"), "chargement").etat, "vert");
  // Les deux parlent : le plus recent a le dernier mot.
  m.journal(["[fr.draftelyx.reticules 0.1.0] chargement abandonne, le jeu garde son viseur"], { fichier: "game.log", quand: APRES + 120 });
  const apres = diagnostiquer(m.installation, PAQUETS);
  assert.equal(apres.journal.fichier, "game.log");
  assert.equal(controle(leMod(apres, "reticules"), "chargement").motif, "abandon");
  nettoyer(m);
});

test("un long journal : la ligne de chargement du debut de seance est retrouvee", () => {
  const m = monde();
  const remplissage = "x".repeat(199);
  // Trois mega-octets de jeu apres le chargement : l'ancienne lecture (512 Ko) ne voyait plus rien.
  const milieu = Array.from({ length: 15000 }, () => remplissage);
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)", ...milieu, "[DRAFTELYX Battle Report] charge, version 0.2.0"]);
  const lu = lireJournal(m.racine);
  assert.deepEqual(lu.lignes, [
    { id: "reticules", version: "0.1.0", genre: "pret" },
    { id: "battle_report", version: "0.2.0", genre: "pret" },
  ]);
  assert.ok(FIN_DU_JOURNAL >= 32 * 1024 * 1024);
  nettoyer(m);
});

test("le journal n'est relu que s'il a change", () => {
  const m = monde();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)"]);
  const cache = new Map();
  const premier = lireJournal(m.racine, cache);
  assert.equal(lireJournal(m.racine, cache).lignes[0], premier.lignes[0]);
  m.journal(["[fr.draftelyx.reticules 0.1.0] chargement abandonne"], { quand: APRES + 5 });
  assert.equal(lireJournal(m.racine, cache).lignes[0].genre, "abandon");
  nettoyer(m);
});

test("installation sans dossier de mods, ou dossier courant absent : rien de vert, rien ne casse", () => {
  const m = monde();
  fs.rmSync(path.join(m.racine, "mods"), { recursive: true });
  assert.deepEqual(diagnostiquer(m.installation, PAQUETS), { dossier: null, journal: null, mods: [] });
  assert.deepEqual(diagnostiquer({ racine: "relatif" }, PAQUETS), { dossier: null, journal: null, mods: [] });
  assert.deepEqual(diagnostiquer(null, PAQUETS), { dossier: null, journal: null, mods: [] });

  // paths.xml nomme un dossier qui n'existe pas ; le mod est reste ailleurs.
  const n = monde({ version: "2.5.0.0" });
  n.poser("reticules", "0.1.0", AVEC_CODE, "2.4.2.1");
  fs.rmdirSync(path.join(n.racine, "mods", "2.5.0.0"));
  const diagnostic = diagnostiquer(n.installation, PAQUETS);
  assert.equal(diagnostic.dossier, null);
  const mod = leMod(diagnostic, "reticules");
  assert.equal(mod.pastille, "rouge");
  assert.deepEqual(mod.codes, [CODES_MOD.DOSSIER_ABSENT, CODES_MOD.ANCIEN_DOSSIER]);
  nettoyer(m);
  nettoyer(n);
});

test("lecture seule : le diagnostic ne cree, ne modifie et ne supprime aucun fichier", () => {
  const m = monde();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  m.poser("battle_report", "0.1.1", Buffer.from("ancien"), "2.3.0.1");
  fs.writeFileSync(path.join(m.racine, "mods", m.version, "com.autre.mod_1.0.wotmod"), "tiers");
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)"]);
  const photo = () => m.tout().map((nom) => {
    const etat = fs.statSync(path.join(m.base, nom));
    return [nom, etat.isFile() ? etat.size : null, etat.isFile() ? etat.mtimeMs : null];
  });
  const avant = photo();
  const cache = new Map();
  diagnostiquer(m.installation, PAQUETS, { cache });
  diagnostiquer(m.installation, PAQUETS, { cache });
  assert.deepEqual(photo(), avant);
  nettoyer(m);
});

test("les mods des autres auteurs n'apparaissent nulle part dans le diagnostic", () => {
  const m = monde();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  fs.writeFileSync(path.join(m.racine, "mods", m.version, "com.autre.secret_1.0.wotmod"), AVEC_CODE);
  m.journal(["[com.autre.secret 1.0.0] pret", "ERROR: c:/Users/kevin/secret.txt", "[fr.draftelyx.reticules 0.1.0] dessiner : IOError('c:/Users/kevin/x',)"]);
  const texte = JSON.stringify(diagnostiquer(m.installation, PAQUETS));
  assert.equal(/secret|kevin|Users|autre/i.test(texte), false);
  assert.equal(texte.includes(m.base), false);
  nettoyer(m);
});

test("le cache des empreintes suit le fichier : un paquet modifie est relu", () => {
  const m = monde();
  const cache = new Map();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  assert.equal(controle(leMod(diagnostiquer(m.installation, PAQUETS, { cache }), "reticules"), "integrite").etat, "vert");
  const chemin = path.join(m.racine, "mods", m.version, "fr.draftelyx.reticules_0.1.0.wotmod");
  fs.writeFileSync(chemin, Buffer.concat([AVEC_CODE, Buffer.from("!")]));
  fs.utimesSync(chemin, POSE + 5, POSE + 5);
  assert.equal(controle(leMod(diagnostiquer(m.installation, PAQUETS, { cache }), "reticules"), "integrite").etat, "rouge");
  nettoyer(m);
});

test("codes : forme du catalogue, aucun doublon", () => {
  const codes = Object.values(CODES_MOD);
  assert.equal(codes.length, 12);
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) assert.match(code, FORME_DE_CODE);
});

test("instantane : la sante passe au crible, champ par champ", () => {
  const base = { reglages: REGLAGES_PAR_DEFAUT, etatAgent: null, installations: [], sessions: [], demarrageWindows: false };
  assert.deepEqual(instantane(base).santeMods, []);
  const m = monde();
  m.poser("reticules", "0.1.0", AVEC_CODE);
  m.journal(["[fr.draftelyx.reticules 0.1.0] pret (essai : True)"]);
  const vrai = diagnostiquer(m.installation, PAQUETS);
  assert.deepEqual(instantane({ ...base, sante: [vrai] }).santeMods, [vrai]);
  nettoyer(m);

  const sale = {
    dossier: "2.4.2.1",
    chemin: "C:\\Games\\World_of_Tanks_EU",
    journal: { fichier: "C:\\Games\\game.log", quand: "2026-12-11T10:00:00.000Z" },
    mods: [
      { id: "reticules", version: "0.1.0", pastille: "vert", secret: 1, codes: ["DFX-MOD-004", "AUTRE-1", 7], controles: [
        { id: "integrite", etat: "vert", motif: "identique", ligne: "texte du journal" },
        { id: "chargement", etat: "vert", motif: "C:\\Users\\kevin" },
      ] },
      { id: "reticules", version: "0.1.0", pastille: "bleu", codes: [], controles: [] },
      { id: "../x", version: "0.1.0", pastille: "vert", codes: [], controles: [] },
    ],
  };
  assert.deepEqual(instantane({ ...base, sante: [sale, null] }).santeMods, [
    {
      dossier: "2.4.2.1",
      journal: null,
      mods: [{ id: "reticules", version: "0.1.0", pastille: "vert", codes: ["DFX-MOD-004"], controles: [{ id: "integrite", etat: "vert", motif: "identique", code: null }] }],
    },
    { dossier: null, journal: null, mods: [] },
  ]);
});
