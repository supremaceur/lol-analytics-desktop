const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { CHARS_ENVOYES_MAX, construireGarage, creerLecteurDuGarage, fichierDuGarage, lireGarage } = require("../garage");
const { instantane } = require("../decisions");
const { normaliserReglages } = require("../reglages");

// La fiche d'exemple est ecrite par le mod lui-meme : ses propres essais
// (`mod/garage-insight/tests/test_mod.py`, classe Contrat) verifient
// qu'elle est bien ce qu'il produit. ⚠️ Jamais produite par le vrai jeu.
const EXEMPLE = path.join(__dirname, "..", "..", "mod", "garage-insight", "tests", "fiche-exemple.json");
const exemple = () => JSON.parse(fs.readFileSync(EXEMPLE, "utf8"));

function dossierTemporaire(t) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "dfx-garage-"));
  t.after(() => fs.rmSync(dossier, { recursive: true, force: true }));
  return dossier;
}

test("la fiche du mod est lue : chars, modules, equipements, equipage", () => {
  const garage = construireGarage(exemple());
  assert.equal(garage.version, "0.1.1");
  assert.equal(garage.quand, new Date(1797000000 * 1000).toISOString());
  assert.equal(garage.tronque, false);
  assert.deepEqual(garage.chars.map((c) => c.id), [3329, 14881]);
  const tigre = garage.chars[1];
  assert.equal(tigre.nom, "germany:G04_PzVI_Tiger_I");
  assert.equal(tigre.rang, 7);
  assert.equal(tigre.classe, "heavyTank");
  assert.deepEqual(tigre.modules.gun, { id: 2068, nom: "_88mm_KwK_43_L71" });
  assert.deepEqual(tigre.equipements, [
    { id: 1273, nom: "improvedVentilation_tier2" },
    null,
    { id: 2553, nom: "rammer_tier2" },
  ]);
  assert.deepEqual(tigre.obus[0], { id: 1034, nom: "_88mm_Pzgr_39", nombre: 60 });
  assert.deepEqual(tigre.directives, [null]);
  assert.deepEqual(tigre.modifications, { avancement: "partial", actives: [12, 31] });
  assert.equal(tigre.equipage.length, 3);
  assert.deepEqual(tigre.equipage[0], {
    role: "commander",
    niveau: 100,
    competences: [
      { nom: "commander_sixthSense", niveau: 100 },
      { nom: "brotherhood", niveau: 62 },
    ],
  });
  assert.equal(tigre.equipage[1], null);
  assert.equal(tigre.elite, true);
  assert.equal(tigre.favori, true);
  assert.equal(tigre.equipageComplet, false);
});

test("la liste des champs rendus est fermee", () => {
  const garage = construireGarage(exemple());
  assert.deepEqual(Object.keys(garage).sort(), ["chars", "quand", "tronque", "version"]);
  assert.deepEqual(Object.keys(garage.chars[0]).sort(), [
    "classe", "consommables", "directives", "elite", "equipage", "equipageComplet", "equipements",
    "favori", "id", "loue", "modifications", "modules", "nom", "obus", "premium", "rang",
  ]);
});

test("un champ ajoute par un tiers ne passe pas", () => {
  const brut = exemple();
  brut.pseudonyme = "UnJoueur";
  brut.chars[0].credits = 9999999;
  brut.chars[0].equipage = [{ role: "commander", niveau: 100, competences: [], prenom: "Jean" }];
  brut.chars[0].equipements = [{ id: 5, nom: "x", chemin: "C:\\Users\\kevin" }];
  const texte = JSON.stringify(construireGarage(brut));
  for (const interdit of ["UnJoueur", "9999999", "Jean", "kevin", "credits", "prenom", "chemin"]) {
    assert.equal(texte.includes(interdit), false, interdit);
  }
});

test("ce qui n'est pas une fiche du mod est refuse", () => {
  const bon = exemple();
  for (const mauvais of [
    null,
    [],
    "garage",
    { ...bon, format: 2 },
    { ...bon, mod: "fr.draftelyx.battle_report" },
    { ...bon, version: "0.1" },
    { ...bon, version: 1 },
    { ...bon, ecritLe: "hier" },
    { ...bon, ecritLe: 12 },
    { ...bon, chars: {} },
  ]) {
    assert.equal(construireGarage(mauvais), null);
  }
});

test("une valeur d'un mauvais genre devient inconnue, sans faire tomber le char", () => {
  const brut = exemple();
  Object.assign(brut.chars[0], {
    nom: "<script>",
    niveau: "7",
    classe: "avion",
    isPremium: 1,
    modules: "aucun",
    equipements: "aucun",
    obus: [{ id: 5, nom: "x", nombre: -3 }],
    modifications: { avancement: 3, actives: [1, "deux"] },
    equipage: [{ role: 12, niveau: 1000, competences: [{ nom: "ok", niveau: 50 }, { nom: "<b>", niveau: 1 }, "x"] }],
  });
  const lu = construireGarage(brut).chars.find((c) => c.id === brut.chars[0].id);
  assert.equal(lu.nom, null);
  assert.equal(lu.rang, null);
  assert.equal(lu.classe, null);
  assert.equal(lu.premium, null);
  assert.deepEqual(lu.modules, { gun: null, turret: null, engine: null, chassis: null, radio: null });
  assert.equal(lu.equipements, null);
  assert.deepEqual(lu.obus, [{ id: 5, nom: "x", nombre: null }]);
  assert.deepEqual(lu.modifications, { avancement: null, actives: null });
  assert.deepEqual(lu.equipage, [{ role: null, niveau: null, competences: [{ nom: "ok", niveau: 50 }] }]);
});

test("un char sans identifiant, ou en double, est ecarte", () => {
  const brut = exemple();
  brut.chars.push({ nom: "sans-id" }, { id: 0 }, { id: -4 }, { id: 1.5 }, "char", { ...brut.chars[0], nom: "double" });
  const garage = construireGarage(brut);
  assert.equal(garage.chars.length, 2);
  assert.equal(garage.chars.some((c) => c.nom === "double"), false);
});

test("des listes trop longues sont refusees en bloc", () => {
  const brut = exemple();
  brut.chars[0].equipements = Array.from({ length: 13 }, (_, i) => ({ id: i + 1, nom: "x" }));
  brut.chars[0].equipage = Array.from({ length: 11 }, () => null);
  const lu = construireGarage(brut).chars.find((c) => c.id === brut.chars[0].id);
  assert.equal(lu.equipements, null);
  assert.equal(lu.equipage, null);
});

test("un tres grand garage est borne, et le dit", () => {
  const brut = exemple();
  brut.chars = Array.from({ length: CHARS_ENVOYES_MAX + 5 }, (_, i) => ({ id: i + 1 }));
  const garage = construireGarage(brut);
  assert.equal(garage.chars.length, CHARS_ENVOYES_MAX);
  assert.equal(garage.tronque, true);
  assert.equal(construireGarage({ ...exemple(), tronque: true }).tronque, true);
});

test("le fichier se cherche sous les preferences du jeu, jamais ailleurs", () => {
  assert.equal(
    fichierDuGarage("C:\\Users\\x\\AppData\\Roaming"),
    path.join("C:\\Users\\x\\AppData\\Roaming", "Wargaming.net", "WorldOfTanks", "mods", "draftelyx", "garage", "garage.json"),
  );
  for (const mauvais of [undefined, null, "", "relatif\\chemin", 12]) assert.equal(fichierDuGarage(mauvais), null);
});

test("lecture : absent, illisible, d'une autre forme, lu", (t) => {
  const dossier = dossierTemporaire(t);
  const chemin = path.join(dossier, "garage.json");
  assert.deepEqual(lireGarage(chemin), { etat: "absent" });
  fs.writeFileSync(chemin, "{ pas du json");
  assert.deepEqual(lireGarage(chemin), { etat: "illisible" });
  fs.writeFileSync(chemin, JSON.stringify({ format: 1 }));
  assert.deepEqual(lireGarage(chemin), { etat: "forme" });
  fs.copyFileSync(EXEMPLE, chemin);
  assert.equal(lireGarage(chemin).etat, "lu");
});

test("le lecteur ne relit que si le fichier a change", (t) => {
  const dossier = dossierTemporaire(t);
  const chemin = path.join(dossier, "garage.json");
  const lire = creerLecteurDuGarage(chemin);
  assert.equal(lire(), null);

  fs.copyFileSync(EXEMPLE, chemin);
  const premier = lire();
  assert.equal(premier.chars.length, 2);
  assert.equal(lire(), premier, "meme objet : pas de relecture");

  const brut = exemple();
  brut.chars.pop();
  fs.writeFileSync(chemin, JSON.stringify(brut));
  fs.utimesSync(chemin, new Date(), new Date(Date.now() + 5000));
  assert.equal(lire().chars.length, 1);
});

test("un fichier illisible un instant ne fait pas oublier le garage ; un fichier retire, si", (t) => {
  const dossier = dossierTemporaire(t);
  const chemin = path.join(dossier, "garage.json");
  const lire = creerLecteurDuGarage(chemin);
  fs.copyFileSync(EXEMPLE, chemin);
  const garage = lire();

  fs.writeFileSync(chemin, '{ "format": 1, "mod": ');
  fs.utimesSync(chemin, new Date(), new Date(Date.now() + 5000));
  assert.equal(lire(), garage);

  fs.writeFileSync(chemin, JSON.stringify({ format: 99 }));
  fs.utimesSync(chemin, new Date(), new Date(Date.now() + 10000));
  assert.equal(lire(), null, "une autre forme : plus de garage");

  fs.copyFileSync(EXEMPLE, chemin);
  fs.utimesSync(chemin, new Date(), new Date(Date.now() + 15000));
  assert.notEqual(lire(), null);
  fs.rmSync(chemin);
  assert.equal(lire(), null);
});

test("sans dossier de preferences, le lecteur ne rend rien", () => {
  assert.equal(creerLecteurDuGarage(null)(), null);
});

test("l'instantane porte le garage, ou null", () => {
  const base = {
    reglages: normaliserReglages(null),
    etatAgent: null,
    installations: [],
    sessions: [],
    demarrageWindows: false,
    bilans: [],
  };
  assert.equal(instantane(base).garage, null);
  assert.equal(instantane({ ...base, garage: { n: 1 } }).garage, null);
  const garage = construireGarage(exemple());
  assert.equal(instantane({ ...base, garage }).garage, garage);
});
