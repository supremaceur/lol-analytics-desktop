const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { TAILLE_MAX_LIGNE, creerLecteur, encoder, nomDuCanal, normaliserEtat } = require("../canal");
const {
  commandeAgent,
  commandeApplication,
  demarrageWindows,
  environnement,
  lireDrapeaux,
} = require("../lancement");
const { INTERVALLE_PAR_DEFAUT_MS, lireArguments } = require("../agent");

const ETAT = {
  type: "etat",
  jeu: "present",
  depuis: "2026-12-09T20:00:00.000Z",
  version: "2.4.2.1",
  royaume: "EU",
  verifie: true,
  agentDepuis: "2026-12-09T19:00:00.000Z",
  installations: [{ version: "2.4.2.1", royaume: "EU" }],
};

test("le nom du canal depend du dossier de donnees, sans tenir compte de la casse", () => {
  const installe = nomDuCanal("C:\\Users\\A\\AppData\\Roaming\\DRAFTELYX");

  assert.match(installe, /^\\\\\.\\pipe\\draftelyx-wot-agent-[0-9a-f]{16}$/);
  assert.equal(nomDuCanal("c:\\users\\a\\appdata\\roaming\\draftelyx"), installe);
  assert.notEqual(nomDuCanal("C:\\Users\\B\\AppData\\Roaming\\DRAFTELYX"), installe);
});

test("un etat encode puis relu est identique", () => {
  const recus = [];
  const lire = creerLecteur((etat) => recus.push(etat));

  lire(encoder(ETAT));

  assert.deepEqual(recus, [ETAT]);
});

test("un etat coupe en morceaux, ou colle au suivant, est relu en entier", () => {
  const recus = [];
  const lire = creerLecteur((etat) => recus.push(etat));
  const flux = encoder(ETAT) + encoder({ ...ETAT, jeu: "absent" });

  lire(Buffer.from(flux.slice(0, 10)));
  lire(flux.slice(10, 90));
  lire(flux.slice(90));

  assert.equal(recus.length, 2);
  assert.equal(recus[1].jeu, "absent");
  assert.equal(recus[1].depuis, null);
});

test("un etat recu est reconstruit champ par champ : rien d'inattendu ne passe", () => {
  const etat = normaliserEtat({
    ...ETAT,
    version: "<script>",
    royaume: "eu",
    verifie: "oui",
    depuis: "hier",
    racine: "C:\\Users\\A\\Jeux",
    commande: "calc.exe",
    installations: [{ version: "2.4.2.1", royaume: "EU", racine: "C:\\Users\\A" }, null, "x"],
  });

  assert.deepEqual(etat, {
    type: "etat",
    jeu: "present",
    depuis: null,
    version: null,
    royaume: null,
    verifie: false,
    agentDepuis: "2026-12-09T19:00:00.000Z",
    installations: [{ version: "2.4.2.1", royaume: "EU" }],
  });
});

test("ce qui n'est pas un etat est ignore, et la ligne suivante reste lisible", () => {
  const recus = [];
  const lire = creerLecteur((etat) => recus.push(etat));

  lire('pas du json\n{"type":"ordre","commande":"arreter"}\nnull\n42\n');
  lire(`${"x".repeat(TAILLE_MAX_LIGNE + 1)}\n`);
  lire("y".repeat(TAILLE_MAX_LIGNE * 3));
  lire(`\n${encoder(ETAT)}`);

  assert.equal(recus.length, 1);
});

test("les drapeaux de ligne de commande sont lus, quel que soit leur rang", () => {
  assert.deepEqual(lireDrapeaux(["DRAFTELYX.exe", "--wot", "--reduite"]), {
    agent: false,
    sectionWot: true,
    reduite: true,
    jeuSurEcranSecondaire: false,
  });
  assert.equal(lireDrapeaux(["DRAFTELYX.exe", "--wot", "--jeu-ecran-secondaire"]).jeuSurEcranSecondaire, true);
  assert.deepEqual(lireDrapeaux(["electron.exe", "D:\\app", "--agent-wot"]), {
    agent: true,
    sectionWot: false,
    reduite: false,
    jeuSurEcranSecondaire: false,
  });
  assert.deepEqual(lireDrapeaux(undefined), {
    agent: false,
    sectionWot: false,
    reduite: false,
    jeuSurEcranSecondaire: false,
  });
});

test("l'environnement de l'application lancee par l'agent perd le mode Node", () => {
  const env = { PATH: "C:\\Windows", ELECTRON_RUN_AS_NODE: "1" };

  assert.deepEqual(environnement(env, false), { PATH: "C:\\Windows" });
  assert.deepEqual(environnement({ PATH: "C:\\Windows" }, true), { PATH: "C:\\Windows", ELECTRON_RUN_AS_NODE: "1" });
  assert.equal(env.ELECTRON_RUN_AS_NODE, "1");
});

test("la commande de l'agent pointe sur son script, dans l'archive une fois empaquetee", () => {
  const empaquetee = commandeAgent({
    executable: "C:\\App\\DRAFTELYX.exe",
    dossierCode: "C:\\App\\resources\\app.asar",
    dossierDonnees: "C:\\Donnees",
    empaquetee: true,
  });
  const sources = commandeAgent({
    executable: "D:\\depot\\node_modules\\electron\\dist\\electron.exe",
    dossierCode: "D:\\depot",
    dossierDonnees: "C:\\Donnees",
    empaquetee: false,
  });

  assert.deepEqual(empaquetee.arguments, [path.join("C:\\App\\resources\\app.asar", "wot", "agent.js"), "--donnees=C:\\Donnees"]);
  assert.deepEqual(sources.arguments.at(-1), "--application=D:\\depot");
});

test("l'application s'ouvre sur World of Tanks, reduite si le reglage le demande", () => {
  assert.deepEqual(commandeApplication({ executable: "A.exe", dossierApplication: null, reduite: false }).arguments, ["--wot"]);
  assert.deepEqual(commandeApplication({ executable: "e.exe", dossierApplication: "D:\\depot", reduite: true }).arguments, [
    "D:\\depot",
    "--wot",
    "--reduite",
  ]);
});

test("le demarrage Windows exige la surveillance ET l'option de demarrage", () => {
  const base = { executable: "C:\\App\\DRAFTELYX.exe", dossierApplication: null };
  const voulu = (surveillance, agentAuDemarrage) =>
    demarrageWindows({ ...base, reglages: { surveillance, agentAuDemarrage } }).openAtLogin;

  assert.equal(voulu(true, true), true);
  assert.equal(voulu(true, false), false);
  assert.equal(voulu(false, true), false);
  assert.equal(voulu(false, false), false);
  assert.deepEqual(demarrageWindows({ ...base, reglages: { surveillance: true, agentAuDemarrage: true } }).args, ["--agent-wot"]);
});

test("l'agent refuse un dossier de donnees absent ou relatif, et borne son intervalle", () => {
  assert.equal(lireArguments([]).donnees, null);
  assert.equal(lireArguments(["--donnees=relatif"]).donnees, null);
  assert.equal(lireArguments(["--donnees=C:\\Donnees"]).donnees, "C:\\Donnees");
  assert.equal(lireArguments(["--donnees=C:\\D"]).intervalle, INTERVALLE_PAR_DEFAUT_MS);
  assert.equal(lireArguments(["--intervalle=1"]).intervalle, 250);
  assert.equal(lireArguments(["--intervalle=9999999"]).intervalle, 60000);
  assert.equal(lireArguments(["--intervalle=abc"]).intervalle, INTERVALLE_PAR_DEFAUT_MS);
  assert.equal(lireArguments(["--application=relatif"]).application, null);
});

test("l'ecran du jeu n'ajoute un drapeau que s'il est secondaire", () => {
  const base = { executable: "A.exe", dossierApplication: null, reduite: false };

  assert.deepEqual(commandeApplication({ ...base, ecranDuJeu: "secondaire" }).arguments, ["--wot", "--jeu-ecran-secondaire"]);
  assert.deepEqual(commandeApplication({ ...base, ecranDuJeu: "principal" }).arguments, ["--wot"]);
  assert.deepEqual(commandeApplication({ ...base, ecranDuJeu: null }).arguments, ["--wot"]);
  assert.deepEqual(commandeApplication({ ...base, ecranDuJeu: "--agent-wot" }).arguments, ["--wot"]);
});
