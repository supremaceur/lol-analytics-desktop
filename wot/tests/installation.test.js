const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  examinerInstallation,
  installationsDuGameCenter,
  lireVersion,
  racineDepuisExecutable,
  reconnaitreExecutable,
} = require("../installation");

/** Contenu releve sur un client EU reel, le 9 decembre 2026. */
const VERSION_XML_REEL = `<version.xml>
  <appname> #menu:login/version </appname>
  <version> v.2.4.2.1 #1011 </version>
  <showLicense> 42 </showLicense>
  <meta>
    <client> 2672068 </client>
    <localization> 1252854 RU </localization>
    <realm> EU </realm>
    <branch> v2.4.2 </branch>
  </meta>
</version.xml>`;

function dossierTemporaire() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dfx-installation-"));
}

/** Fabrique un faux dossier du jeu. Chaque temoin peut etre retire. */
function fabriquerInstallation(racine, options = {}) {
  const { executable = true, chemins = true, version = "racine", xml = VERSION_XML_REEL } = options;
  fs.mkdirSync(path.join(racine, "win64"), { recursive: true });
  fs.mkdirSync(path.join(racine, "res"), { recursive: true });
  if (executable) {
    fs.writeFileSync(path.join(racine, "WorldOfTanks.exe"), "");
    fs.writeFileSync(path.join(racine, "win64", "WorldOfTanks.exe"), "");
  }
  if (chemins) fs.writeFileSync(path.join(racine, "paths.xml"), "<root><Paths/></root>");
  if (version === "racine") fs.writeFileSync(path.join(racine, "version.xml"), xml);
  if (version === "res") fs.writeFileSync(path.join(racine, "res", "version.xml"), xml);
  return racine;
}

test("la version, le build et le royaume se lisent dans un fichier reel", () => {
  assert.deepEqual(lireVersion(VERSION_XML_REEL), { version: "2.4.2.1", build: "1011", royaume: "EU" });
});

test("la balise racine <version.xml> n'est pas prise pour la balise <version>", () => {
  assert.equal(lireVersion("<version.xml> v.9.9.9 #1 </version.xml>"), null);
});

test("un build ou un royaume absent n'empeche pas de lire la version", () => {
  assert.deepEqual(lireVersion("<version> v.1.20.0 </version>"), {
    version: "1.20.0",
    build: null,
    royaume: null,
  });
});

test("un contenu sans numero de version rend null", () => {
  for (const contenu of ["", "<version> bientot </version>", "<realm> EU </realm>", null, 42]) {
    assert.equal(lireVersion(contenu), null);
  }
});

test("un dossier complet est reconnu comme une installation", () => {
  const racine = fabriquerInstallation(dossierTemporaire());

  assert.deepEqual(examinerInstallation(racine), {
    racine: path.normalize(racine),
    version: "2.4.2.1",
    build: "1011",
    royaume: "EU",
  });
});

test("le fichier de version est accepte a la racine comme sous res", () => {
  const racine = fabriquerInstallation(dossierTemporaire(), { version: "res" });

  assert.equal(examinerInstallation(racine)?.version, "2.4.2.1");
});

test("il manque un temoin : le dossier n'est pas une installation", () => {
  const sansExecutable = fabriquerInstallation(dossierTemporaire(), { executable: false });
  const sansChemins = fabriquerInstallation(dossierTemporaire(), { chemins: false });
  const sansVersion = fabriquerInstallation(dossierTemporaire(), { version: "aucune" });
  const versionIllisible = fabriquerInstallation(dossierTemporaire(), { xml: "<version/>" });

  for (const racine of [sansExecutable, sansChemins, sansVersion, versionIllisible]) {
    assert.equal(examinerInstallation(racine), null);
  }
});

test("un chemin relatif, absent ou d'un mauvais type n'est jamais une installation", () => {
  for (const racine of ["jeu", "", null, undefined, 42, path.join(os.tmpdir(), "dfx-absent-xyz")]) {
    assert.equal(examinerInstallation(racine), null);
  }
});

test("l'executable de win64 est le jeu, celui de la racine le lanceur", () => {
  const racine = path.join(os.tmpdir(), "Jeux", "World_of_Tanks_EU");

  assert.deepEqual(racineDepuisExecutable(path.join(racine, "win64", "WorldOfTanks.exe")), {
    racine,
    role: "jeu",
  });
  assert.deepEqual(racineDepuisExecutable(path.join(racine, "WorldOfTanks.exe")), {
    racine,
    role: "lanceur",
  });
});

test("le nom de l'executable se compare sans tenir compte de la casse", () => {
  const chemin = path.join(os.tmpdir(), "Jeu", "WIN64", "worldoftanks.EXE");

  assert.equal(racineDepuisExecutable(chemin)?.role, "jeu");
});

test("un autre programme n'est pas World of Tanks, meme dans le bon dossier", () => {
  const racine = fabriquerInstallation(dossierTemporaire());
  fs.writeFileSync(path.join(racine, "win64", "WorldOfTanksLauncher.exe"), "");

  assert.equal(reconnaitreExecutable(path.join(racine, "win64", "WorldOfTanksLauncher.exe")), null);
  assert.equal(reconnaitreExecutable(path.join(racine, "wgc_api.exe")), null);
  assert.equal(reconnaitreExecutable("WorldOfTanks.exe"), null);
});

test("FAUX POSITIF : un WorldOfTanks.exe hors d'une installation est refuse", () => {
  const dossier = dossierTemporaire();
  fs.writeFileSync(path.join(dossier, "WorldOfTanks.exe"), "");
  fs.mkdirSync(path.join(dossier, "win64"));
  fs.writeFileSync(path.join(dossier, "win64", "WorldOfTanks.exe"), "");

  assert.equal(reconnaitreExecutable(path.join(dossier, "WorldOfTanks.exe")), null);
  assert.equal(reconnaitreExecutable(path.join(dossier, "win64", "WorldOfTanks.exe")), null);
});

test("un processus du jeu est reconnu avec son role et sa version", () => {
  const racine = fabriquerInstallation(dossierTemporaire());

  const jeu = reconnaitreExecutable(path.join(racine, "win64", "WorldOfTanks.exe"));
  const lanceur = reconnaitreExecutable(path.join(racine, "WorldOfTanks.exe"));

  assert.equal(jeu?.role, "jeu");
  assert.equal(jeu?.version, "2.4.2.1");
  assert.equal(jeu?.royaume, "EU");
  assert.equal(lanceur?.role, "lanceur");
  assert.equal(lanceur?.racine, jeu?.racine);
});

test("le Game Center absent rend une liste vide, sans jeter", () => {
  assert.deepEqual(installationsDuGameCenter(path.join(os.tmpdir(), "dfx-pas-de-game-center")), []);
});

test("le Game Center rend les installations de World of Tanks, et elles seules", () => {
  const apps = dossierTemporaire();
  const eu = fabriquerInstallation(path.join(dossierTemporaire(), "World_of_Tanks_EU"));
  const essai = fabriquerInstallation(path.join(dossierTemporaire(), "World_of_Tanks_CT"), {
    xml: "<version> v.2.5.0.0 #7 </version><realm> CT </realm>",
  });
  const navires = fabriquerInstallation(path.join(dossierTemporaire(), "World_of_Warships"));
  const pointeur = "a".repeat(64);
  for (const [nom, cible] of [
    ["wot.eu.production", eu],
    ["wot.ct.production", essai],
    ["wows.ww.production", navires],
  ]) {
    fs.mkdirSync(path.join(apps, nom));
    fs.writeFileSync(path.join(apps, nom, pointeur), cible);
  }

  const trouvees = installationsDuGameCenter(apps);

  assert.deepEqual(trouvees.map((i) => i.royaume).sort(), ["CT", "EU"]);
});

test("un pointeur perime, vide ou en double ne produit pas d'installation fantome", () => {
  const apps = dossierTemporaire();
  const eu = fabriquerInstallation(path.join(dossierTemporaire(), "World_of_Tanks_EU"));
  fs.mkdirSync(path.join(apps, "wot.eu.production"));
  fs.mkdirSync(path.join(apps, "wot.ru.production"));
  fs.mkdirSync(path.join(apps, "wot.na.production"));
  fs.writeFileSync(path.join(apps, "wot.eu.production", "a".repeat(64)), `${eu}\r\n`);
  fs.writeFileSync(path.join(apps, "wot.eu.production", "b".repeat(64)), eu.toUpperCase());
  fs.writeFileSync(path.join(apps, "wot.ru.production", "c".repeat(64)), path.join(os.tmpdir(), "dfx-desinstalle"));
  fs.writeFileSync(path.join(apps, "wot.na.production", "d".repeat(64)), "");
  fs.writeFileSync(path.join(apps, "wot.txt"), eu);

  const trouvees = installationsDuGameCenter(apps);

  assert.equal(trouvees.length, 1);
  assert.equal(trouvees[0].version, "2.4.2.1");
});
