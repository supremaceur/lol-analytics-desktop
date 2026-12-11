const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { comparerVersions, dossierCourant, releverMods } = require("../mods");
const { instantane } = require("../decisions");

const RACINE = path.join("C:", "Jeux", "World_of_Tanks_EU");
const PATHS = `<root><Paths>
  <Path mode="recursive" mask="*.wotmod" root="res">./mods/2.4.2.1</Path>
  <Path>./res_mods/2.4.2.1</Path>
</Paths></root>`;

/** Un faux disque : dossier -> entrees. */
function disque(arbre, paths = PATHS) {
  return {
    lister: (dossier) => arbre[path.relative(RACINE, dossier).replaceAll("\\", "/")] ?? [],
    lire: (chemin) => (chemin.endsWith("paths.xml") ? paths : null),
  };
}
const dossier = (nom) => ({ nom, estDossier: true, octets: null });
const fichier = (nom, octets = 1000) => ({ nom, estDossier: false, octets });
const INSTALLATION = { racine: RACINE, version: "2.4.2.1", royaume: "EU" };

test("le dossier courant se lit dans paths.xml", () => {
  assert.equal(dossierCourant(PATHS), "2.4.2.1");
  assert.equal(dossierCourant("<Path>.\\mods\\2.5.0.0</Path>"), "2.5.0.0");
  assert.equal(dossierCourant("<Path>./mods/../../Windows</Path>"), null);
  assert.equal(dossierCourant("<Path>./res_mods/2.4.2.1</Path>"), null);
  assert.equal(dossierCourant(null), null);
});

test("les versions se comparent nombre par nombre", () => {
  assert.ok(comparerVersions("2.4.10", "2.4.9") > 0);
  assert.ok(comparerVersions("0.1.1", "0.2.0") < 0);
  assert.equal(comparerVersions("2.4", "2.4.0"), 0);
});

test("un mod Draftelyx du dossier courant est releve, les autres mods sont seulement comptes", () => {
  const lu = releverMods(
    INSTALLATION,
    disque({
      mods: [dossier("2.4.2.1"), dossier("configs"), fichier("lisezmoi.txt")],
      "mods/2.4.2.1": [
        fichier("fr.draftelyx.battle_report_0.1.1.wotmod", 21260),
        fichier("com.autre.super_mod_3.0.wotmod"),
        fichier("autre.wotmod"),
        fichier("notes.txt"),
        dossier("sous-dossier"),
      ],
    }),
  );
  assert.deepEqual(lu, {
    version: "2.4.2.1",
    royaume: "EU",
    dossier: "2.4.2.1",
    draftelyx: [{ id: "battle_report", version: "0.1.1", courant: true, octets: 21260 }],
    autres: 2,
  });
  assert.ok(!JSON.stringify(lu).includes("super_mod"));
  assert.ok(!JSON.stringify(lu).includes("Jeux"));
});

test("apres une mise a jour du jeu, le mod reste dans l'ancien dossier : il n'est plus courant", () => {
  const lu = releverMods(
    { ...INSTALLATION, version: "2.5.0.0" },
    disque(
      {
        mods: [dossier("2.4.2.1"), dossier("2.5.0.0")],
        "mods/2.4.2.1": [fichier("fr.draftelyx.battle_report_0.1.1.wotmod")],
        "mods/2.5.0.0": [],
      },
      PATHS.replaceAll("2.4.2.1", "2.5.0.0"),
    ),
  );
  assert.equal(lu.dossier, "2.5.0.0");
  assert.deepEqual(lu.draftelyx, [{ id: "battle_report", version: "0.1.1", courant: false, octets: 1000 }]);
});

test("le dossier courant l'emporte sur un ancien, et la version la plus haute sur une plus basse", () => {
  const lu = releverMods(
    INSTALLATION,
    disque({
      mods: [dossier("2.4.1.0"), dossier("2.4.2.1")],
      "mods/2.4.1.0": [fichier("fr.draftelyx.battle_report_0.9.0.wotmod")],
      "mods/2.4.2.1": [
        fichier("fr.draftelyx.battle_report_0.2.0.wotmod"),
        fichier("fr.draftelyx.battle_report_0.1.1.wotmod"),
        fichier("fr.draftelyx.sixieme_sens_son_1.0.0.wotmod"),
      ],
    }),
  );
  assert.deepEqual(
    lu.draftelyx.map((m) => [m.id, m.version, m.courant]),
    [
      ["battle_report", "0.2.0", true],
      ["sixieme_sens_son", "1.0.0", true],
    ],
  );
});

test("sans paths.xml lisible, le dossier qui porte la version du jeu sert de dossier courant", () => {
  const arbre = { mods: [dossier("2.4.2.1")], "mods/2.4.2.1": [fichier("fr.draftelyx.battle_report_0.1.1.wotmod")] };
  assert.equal(releverMods(INSTALLATION, disque(arbre, null)).dossier, "2.4.2.1");
  const inconnu = releverMods({ ...INSTALLATION, version: "9.9.9" }, disque(arbre, null));
  assert.equal(inconnu.dossier, null);
  assert.equal(inconnu.draftelyx[0].courant, false);
});

test("un nom de paquet qui n'a pas exactement notre forme n'est pas un mod Draftelyx", () => {
  const lu = releverMods(
    INSTALLATION,
    disque({
      mods: [dossier("2.4.2.1")],
      "mods/2.4.2.1": [
        fichier("fr.draftelyx.Battle Report_0.1.1.wotmod"),
        fichier("fr.draftelyx.battle_report_0.1.wotmod"),
        fichier("x.fr.draftelyx.battle_report_0.1.1.wotmod"),
        fichier("fr.draftelyx.battle_report_0.1.1.wotmod.bak"),
      ],
    }),
  );
  assert.deepEqual(lu.draftelyx, []);
  assert.equal(lu.autres, 3);
});

test("pas de dossier mods : rien, sans erreur", () => {
  assert.deepEqual(releverMods(INSTALLATION, disque({}, null)), {
    version: "2.4.2.1",
    royaume: "EU",
    dossier: null,
    draftelyx: [],
    autres: 0,
  });
});

test("l'instantane ne laisse passer des mods que les champs nommes", () => {
  const base = { reglages: { version: 1 }, etatAgent: null, installations: [], sessions: [], demarrageWindows: false };
  const lu = instantane({
    ...base,
    mods: [
      {
        version: "2.4.2.1",
        royaume: "EU",
        dossier: "2.4.2.1",
        racine: "C:\\Jeux",
        draftelyx: [{ id: "battle_report", version: "0.1.1", courant: true, octets: 5, chemin: "C:\\Jeux\\x" }],
        autres: 4,
      },
    ],
  }).mods;
  assert.deepEqual(lu, [
    {
      version: "2.4.2.1",
      royaume: "EU",
      dossier: "2.4.2.1",
      draftelyx: [{ id: "battle_report", version: "0.1.1", courant: true, octets: 5 }],
      autres: 4,
    },
  ]);
  assert.deepEqual(instantane(base).mods, []);
});

test("l'instantane ne laisse passer du pack que les champs nommes", () => {
  const base = { reglages: { version: 1 }, etatAgent: null, installations: [], sessions: [], demarrageWindows: false };
  assert.equal(instantane(base).packMods, null);
  const lu = instantane({
    ...base,
    pack: {
      paquets: [{ id: "battle_report", version: "0.2.0", octets: 5, sha256: "x", fichier: "y" }],
      sauvegardes: [{ id: "20261211-100000", quand: "q", automatique: true, jeu: "2.4.2.1", dossier: "C:\\x", mods: [{ id: "battle_report", version: "0.1.1", sha256: "x" }] }],
      historique: [{ quand: "q", action: "installer", mod: "battle_report", version: "0.2.0", autre: 1 }],
    },
  }).packMods;
  assert.deepEqual(lu, {
    paquets: [{ id: "battle_report", version: "0.2.0", octets: 5 }],
    sauvegardes: [{ id: "20261211-100000", quand: "q", automatique: true, jeu: "2.4.2.1", mods: [{ id: "battle_report", version: "0.1.1" }] }],
    historique: [{ quand: "q", action: "installer", mod: "battle_report", version: "0.2.0" }],
  });
});
