// =====================================================================
// DRAFTELYX — World of Tanks : reconnaitre une installation du jeu
// =====================================================================
//
// Deux questions, deux chemins.
//
// 1. « Ou le jeu est-il installe ? » — AVANT tout lancement. Le Game
//    Center tient un fichier pointeur par jeu, dont le contenu est le
//    dossier d'installation.
//
// 2. « Ce processus est-il vraiment World of Tanks ? » — PENDANT. On
//    part du chemin de l'executable et on verifie que le dossier a la
//    STRUCTURE d'une installation. C'est ce second chemin qui couvre
//    Steam, que le Game Center ne connait pas.
//
// ⚠️ LE NOM NE SUFFIT PAS. N'importe quel programme peut s'appeler
// `WorldOfTanks.exe`. Et une vraie installation en contient DEUX : celui
// de la racine et celui de `win64\`. Constate le 9 decembre 2026 sur un
// client EU 2.4.2.1.
//
// ⚠️ LECTURE SEULE. Ce module ne cree, ne modifie et ne supprime rien
// dans le dossier du jeu.

const fs = require("node:fs");
const path = require("node:path");

const NOM_EXECUTABLE = "WorldOfTanks.exe";

/** Sous-dossiers ou vit l'executable du jeu proprement dit. */
const DOSSIERS_BINAIRES = Object.freeze(["win64", "win32"]);

/**
 * Le fichier de version est a la racine sur le poste observe ; une
 * documentation communautaire le place sous `res\`. On tolere les deux.
 */
const EMPLACEMENTS_VERSION = Object.freeze(["version.xml", path.join("res", "version.xml")]);

/** Un pointeur ou un fichier de version plus gros n'en est pas un. */
const TAILLE_MAX_PETIT_FICHIER = 16 * 1024;

const DOSSIER_GAME_CENTER = path.join(
  process.env.ProgramData || "C:\\ProgramData",
  "Wargaming.net",
  "GameCenter",
  "apps",
);

/**
 * @typedef {object} VersionWot
 * @property {string} version ex. "2.4.2.1"
 * @property {string | null} build ex. "1011"
 * @property {string | null} royaume ex. "EU"
 */

/**
 * @typedef {VersionWot & { racine: string }} InstallationWot
 */

/**
 * Lit la version dans le contenu de `version.xml`.
 *
 * Forme observee : `<version> v.2.4.2.1 #1011 </version>` et
 * `<realm> EU </realm>`. La balise racine s'appelle `<version.xml>` :
 * le motif exige `<version>` exactement pour ne pas s'y accrocher.
 *
 * @param {string} xml
 * @returns {VersionWot | null} `null` si aucun numero n'est lisible
 */
function lireVersion(xml) {
  if (typeof xml !== "string") return null;
  const numero = /<version>\s*v\.(\d+(?:\.\d+){1,4})(?:\s*#(\d+))?\s*<\/version>/i.exec(xml);
  if (!numero) return null;
  const royaume = /<realm>\s*([A-Za-z]{2,8})\s*<\/realm>/i.exec(xml);
  return {
    version: numero[1],
    build: numero[2] ?? null,
    royaume: royaume ? royaume[1].toUpperCase() : null,
  };
}

function lirePetitFichier(chemin) {
  try {
    const etat = fs.statSync(chemin);
    if (!etat.isFile() || etat.size > TAILLE_MAX_PETIT_FICHIER) return null;
    return fs.readFileSync(chemin, "utf8");
  } catch {
    return null;
  }
}

function estFichier(chemin) {
  try {
    return fs.statSync(chemin).isFile();
  } catch {
    return false;
  }
}

/**
 * Dit si un dossier a la structure d'une installation du jeu.
 *
 * Trois temoins, tous exiges : l'executable, `paths.xml` (la liste des
 * dossiers de ressources, propre au moteur du jeu) et un fichier de
 * version lisible.
 *
 * @param {string} racine chemin absolu
 * @returns {InstallationWot | null}
 */
function examinerInstallation(racine) {
  if (typeof racine !== "string" || !path.isAbsolute(racine)) return null;
  const dossier = path.normalize(racine);
  if (!estFichier(path.join(dossier, NOM_EXECUTABLE))) return null;
  if (!estFichier(path.join(dossier, "paths.xml"))) return null;
  for (const emplacement of EMPLACEMENTS_VERSION) {
    const version = lireVersion(lirePetitFichier(path.join(dossier, emplacement)));
    if (version) return { racine: dossier, ...version };
  }
  return null;
}

/**
 * Remonte du chemin d'un executable au dossier d'installation suppose.
 *
 * @param {string} cheminExecutable
 * @returns {{ racine: string, role: "jeu" | "lanceur" } | null} `null`
 *   si ce n'est pas un `WorldOfTanks.exe`
 */
function racineDepuisExecutable(cheminExecutable) {
  if (typeof cheminExecutable !== "string" || !path.isAbsolute(cheminExecutable)) return null;
  const chemin = path.normalize(cheminExecutable);
  if (path.basename(chemin).toLowerCase() !== NOM_EXECUTABLE.toLowerCase()) return null;
  const parent = path.dirname(chemin);
  if (DOSSIERS_BINAIRES.includes(path.basename(parent).toLowerCase())) {
    return { racine: path.dirname(parent), role: "jeu" };
  }
  return { racine: parent, role: "lanceur" };
}

/**
 * « Ce processus est-il vraiment World of Tanks ? »
 *
 * @param {string} cheminExecutable chemin complet de l'executable
 * @returns {(InstallationWot & { role: "jeu" | "lanceur" }) | null}
 */
function reconnaitreExecutable(cheminExecutable) {
  const origine = racineDepuisExecutable(cheminExecutable);
  if (!origine) return null;
  const installation = examinerInstallation(origine.racine);
  return installation ? { ...installation, role: origine.role } : null;
}

/**
 * Installations declarees par le Game Center.
 *
 * Chaque jeu a un dossier `wot.<region>.<branche>` qui contient un
 * fichier sans extension ; son contenu est le dossier d'installation.
 * Un pointeur vers un dossier disparu ou qui n'a pas la structure du
 * jeu est ignore : desinstaller le jeu ne nettoie pas toujours le
 * pointeur.
 *
 * @param {string} [dossierApps]
 * @param {object} [jeu] autre jeu Wargaming (`wows/installation.js`) ; World of Tanks par defaut
 * @param {RegExp} [jeu.motif] nom des dossiers du jeu chez le Game Center
 * @param {(racine: string) => object | null} [jeu.examiner]
 * @returns {InstallationWot[]} sans doublon, liste vide si le Game
 *   Center est absent
 */
function installationsDuGameCenter(
  dossierApps = DOSSIER_GAME_CENTER,
  { motif = /^wot\./i, examiner = examinerInstallation } = {},
) {
  let entrees;
  try {
    entrees = fs.readdirSync(dossierApps, { withFileTypes: true });
  } catch {
    return [];
  }
  const trouvees = new Map();
  for (const entree of entrees) {
    if (!entree.isDirectory() || !motif.test(entree.name)) continue;
    const dossier = path.join(dossierApps, entree.name);
    let fichiers;
    try {
      fichiers = fs.readdirSync(dossier);
    } catch {
      continue;
    }
    for (const fichier of fichiers) {
      const contenu = lirePetitFichier(path.join(dossier, fichier));
      if (!contenu) continue;
      const installation = examiner(contenu.trim());
      if (installation) trouvees.set(installation.racine.toLowerCase(), installation);
    }
  }
  return [...trouvees.values()];
}

module.exports = {
  DOSSIER_GAME_CENTER,
  NOM_EXECUTABLE,
  estFichier,
  examinerInstallation,
  installationsDuGameCenter,
  lirePetitFichier,
  lireVersion,
  racineDepuisExecutable,
  reconnaitreExecutable,
};
