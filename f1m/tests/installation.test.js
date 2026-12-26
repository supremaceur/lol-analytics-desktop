const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { APP_STEAM, bibliothequesDuFichier, examinerInstallation, installationsF1m } = require("../installation");

/** Une fausse bibliotheque Steam avec le jeu installe. Rend sa racine. */
function fausseBibliotheque(dossier, { manifeste = true, executable = true, paks = true } = {}) {
  const steamapps = path.join(dossier, "steamapps");
  const racineJeu = path.join(steamapps, "common", "F1 Manager 2024");
  fs.mkdirSync(steamapps, { recursive: true });
  if (manifeste) {
    fs.writeFileSync(
      path.join(steamapps, `appmanifest_${APP_STEAM}.acf`),
      `"AppState"\n{\n\t"appid"\t\t"${APP_STEAM}"\n\t"installdir"\t\t"F1 Manager 2024"\n\t"buildid"\t\t"17356935"\n}\n`,
    );
  }
  if (executable) {
    const binaires = path.join(racineJeu, "F1Manager24", "Binaries", "Win64");
    fs.mkdirSync(binaires, { recursive: true });
    fs.writeFileSync(path.join(binaires, "F1Manager24.exe"), "exe");
  }
  if (paks) fs.mkdirSync(path.join(racineJeu, "F1Manager24", "Content", "Paks"), { recursive: true });
  return racineJeu;
}

test("bibliothequesDuFichier lit les chemins d'un libraryfolders.vdf", () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-"));
  const vdf = path.join(dossier, "libraryfolders.vdf");
  fs.writeFileSync(vdf, '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"C:\\\\Jeux\\\\Steam"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"D:\\\\SteamLibrary"\n\t}\n}\n');
  assert.deepEqual(bibliothequesDuFichier(vdf), ["C:\\Jeux\\Steam", "D:\\SteamLibrary"]);
  assert.deepEqual(bibliothequesDuFichier(path.join(dossier, "absent.vdf")), []);
});

test("examinerInstallation exige l'executable et le dossier des paks", () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-"));
  const racineJeu = fausseBibliotheque(dossier);
  assert.deepEqual(examinerInstallation(racineJeu, "17356935"), { racine: racineJeu, build: "17356935" });
  assert.equal(examinerInstallation(racineJeu + "-ailleurs"), null);
  assert.equal(examinerInstallation("relatif/pas/absolu"), null);

  const sansExe = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-"));
  const racineSansExe = fausseBibliotheque(sansExe, { executable: false });
  assert.equal(examinerInstallation(racineSansExe), null);
});

test("installationsF1m trouve le jeu par la racine Steam et ses bibliotheques, sans doublon", () => {
  const racineSteam = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-steam-"));
  const autreBibliotheque = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-lib-"));
  const racineJeu = fausseBibliotheque(autreBibliotheque);
  fs.mkdirSync(path.join(racineSteam, "steamapps"), { recursive: true });
  fs.writeFileSync(
    path.join(racineSteam, "steamapps", "libraryfolders.vdf"),
    `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${autreBibliotheque.replace(/\\/g, "\\\\")}"\n\t}\n}\n`,
  );
  // La meme bibliotheque donnee deux fois ne rend qu'une installation.
  const lues = installationsF1m([racineSteam, autreBibliotheque]);
  assert.deepEqual(lues, [{ racine: racineJeu, build: "17356935" }]);
  // Sans le jeu : rien, sans erreur.
  assert.deepEqual(installationsF1m([fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-vide-"))]), []);
});
