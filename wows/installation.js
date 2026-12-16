// =====================================================================
// DRAFTELYX — World of Warships : reconnaitre une installation du jeu
// =====================================================================
//
// Constate le 16 decembre 2026 sur un client EU 15.11 : le Game Center
// tient un pointeur `apps\wows.<region>.<branche>\`, comme pour World of
// Tanks. Les temoins, eux, different : ni `paths.xml` ni `version.xml`,
// mais `game_info.xml`, qui nomme le jeu et sa version.
//
// Une installation Steam n'est pas cherchee : jamais observee.
//
// ⚠️ LECTURE SEULE dans le dossier du jeu.

const path = require("node:path");

const { estFichier, installationsDuGameCenter, lirePetitFichier } = require("../wot/installation");

const NOM_EXECUTABLE = "WorldOfWarships.exe";
const FICHIER_JEU = "game_info.xml";
const MOTIF_GAME_CENTER = /^wows\./i;

/**
 * @param {string | null} xml contenu de `game_info.xml`
 * @returns {{ version: string } | null} `null` si ce n'est pas ce jeu
 */
function lireVersion(xml) {
  if (typeof xml !== "string" || !/<id>\s*WOWS\.[A-Z.]+\s*<\/id>/i.test(xml)) return null;
  const client = /<version\s+name="client"\s+installed="(\d+(?:\.\d+){1,4})"/i.exec(xml);
  return client ? { version: client[1] } : null;
}

/**
 * @param {string} racine chemin absolu
 * @returns {{ racine: string, version: string } | null}
 */
function examinerInstallation(racine) {
  if (typeof racine !== "string" || !path.isAbsolute(racine)) return null;
  const dossier = path.normalize(racine);
  if (!estFichier(path.join(dossier, NOM_EXECUTABLE))) return null;
  const version = lireVersion(lirePetitFichier(path.join(dossier, FICHIER_JEU)));
  return version ? { racine: dossier, ...version } : null;
}

/** @param {string} [dossierApps] */
function installationsWows(dossierApps) {
  return installationsDuGameCenter(dossierApps, { motif: MOTIF_GAME_CENTER, examiner: examinerInstallation });
}

module.exports = { examinerInstallation, installationsWows, lireVersion };
