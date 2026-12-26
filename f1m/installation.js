// =====================================================================
// DRAFTELYX — F1 Manager 2024 : reconnaitre l'installation du jeu
// =====================================================================
//
// Le jeu n'existe que sur Steam. On lit les bibliotheques declarees par
// `steamapps/libraryfolders.vdf` de chaque racine Steam connue, puis le
// manifeste du jeu (`appmanifest_2591280.acf`) dans chacune. LECTURE
// SEULE : rien n'est ecrit ici, et aucun chemin ne sort vers la page.
//
// Temoins d'une installation : l'executable du jeu et le dossier des
// paks, ou nos mods se posent (`f1m/mods.js`).

const fs = require("node:fs");
const path = require("node:path");

const { estFichier, lirePetitFichier } = require("../wot/installation");

/** Identifiant Steam de F1 Manager 2024 (releve le 26 decembre 2026). */
const APP_STEAM = "2591280";
/** Racines Steam cherchees quand aucune n'est donnee. */
const RACINES_STEAM = () => {
  const x86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const x64 = process.env.ProgramFiles || "C:\\Program Files";
  return [path.join(x86, "Steam"), path.join(x64, "Steam")];
};
/** Sous la racine du jeu : l'executable et le dossier des paks. */
const EXECUTABLE = path.join("F1Manager24", "Binaries", "Win64", "F1Manager24.exe");
const DOSSIER_PAKS = path.join("F1Manager24", "Content", "Paks");

function estVraiDossier(chemin) {
  try {
    return fs.lstatSync(chemin).isDirectory();
  } catch {
    return false;
  }
}

/** Les chemins de bibliotheque d'un `libraryfolders.vdf`, sans en interpreter plus. */
function bibliothequesDuFichier(cheminVdf) {
  const texte = lirePetitFichier(cheminVdf);
  if (texte === null) return [];
  const chemins = [];
  for (const lu of texte.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/g)) {
    const brut = lu[1].replace(/\\\\/g, "\\");
    if (path.isAbsolute(brut)) chemins.push(path.normalize(brut));
  }
  return chemins;
}

/** Le dossier du jeu d'une bibliotheque Steam, ou `null`. */
function examinerBibliotheque(bibliotheque) {
  const steamapps = path.join(bibliotheque, "steamapps");
  const manifeste = lirePetitFichier(path.join(steamapps, `appmanifest_${APP_STEAM}.acf`));
  if (manifeste === null) return null;
  const dossier = /"installdir"\s+"((?:[^"\\]|\\.)*)"/.exec(manifeste)?.[1]?.replace(/\\\\/g, "\\");
  if (!dossier || dossier.includes("\\") || dossier.includes("/") || dossier.includes("..")) return null;
  const build = /"buildid"\s+"(\d{1,12})"/.exec(manifeste)?.[1] ?? null;
  const racine = path.join(steamapps, "common", dossier);
  return examinerInstallation(racine, build);
}

/**
 * Une racine est une installation si l'executable et le dossier des
 * paks y sont. Rend `{ racine, build }` ou `null`.
 * @param {string} racine
 * @param {string | null} [build] numero de build Steam, quand il est connu
 */
function examinerInstallation(racine, build = null) {
  if (typeof racine !== "string" || !path.isAbsolute(racine)) return null;
  const normalisee = path.normalize(racine);
  if (!estFichier(path.join(normalisee, EXECUTABLE))) return null;
  if (!estVraiDossier(path.join(normalisee, DOSSIER_PAKS))) return null;
  return { racine: normalisee, build };
}

/**
 * Les installations du poste, sans doublon. `racines` est remplacable
 * pour les essais : de faux dossiers, jamais le vrai Steam.
 * @param {string[]} [racines]
 * @returns {{ racine: string, build: string | null }[]}
 */
function installationsF1m(racines = RACINES_STEAM()) {
  const bibliotheques = new Set();
  for (const racineSteam of racines) {
    bibliotheques.add(path.normalize(racineSteam));
    for (const chemin of bibliothequesDuFichier(path.join(racineSteam, "steamapps", "libraryfolders.vdf"))) {
      bibliotheques.add(chemin);
    }
  }
  const vues = new Set();
  const installations = [];
  for (const bibliotheque of bibliotheques) {
    const installation = examinerBibliotheque(bibliotheque);
    if (installation === null) continue;
    const cle = installation.racine.toLowerCase();
    if (vues.has(cle)) continue;
    vues.add(cle);
    installations.push(installation);
  }
  return installations;
}

module.exports = { APP_STEAM, DOSSIER_PAKS, EXECUTABLE, bibliothequesDuFichier, examinerInstallation, installationsF1m };
