// =====================================================================
// DRAFTELYX — World of Tanks : historique local des sessions
// =====================================================================
//
// Ce que ce fichier garde : l'heure de debut et de fin de chaque
// session, la version et le royaume du client. RIEN D'AUTRE — ni pseudo,
// ni resultat de bataille, ni contenu du jeu.
//
// Ou : sur le poste, dans le dossier de donnees de l'application. Rien
// n'est envoye au site.
//
// Quand : seulement si le joueur a active le suivi de session dans les
// reglages. C'est l'appelant qui verifie le reglage ; ce module ne fait
// que tenir la liste.
//
// La liste est BORNEE : une machine allumee des annees ne doit pas
// faire grossir un fichier sans fin.

const { lireJson, ecrireJson } = require("./fichier-json");

const SESSIONS_MAX = 50;

/**
 * @typedef {object} SessionPassee
 * @property {string} debut date ISO 8601
 * @property {string} fin date ISO 8601
 * @property {string | null} version
 * @property {string | null} royaume
 */

function dateIso(valeur) {
  const instant = typeof valeur === "number" ? valeur : Date.parse(valeur);
  return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
}

/**
 * @param {unknown} brut
 * @returns {SessionPassee | null} `null` si l'entree n'est pas une session
 */
function normaliserSession(brut) {
  if (typeof brut !== "object" || brut === null) return null;
  const debut = dateIso(brut.debut);
  const fin = dateIso(brut.fin);
  if (!debut || !fin || fin < debut) return null;
  const version = typeof brut.version === "string" && /^\d+(\.\d+){1,4}$/.test(brut.version) ? brut.version : null;
  const royaume = typeof brut.royaume === "string" && /^[A-Z]{2,8}$/.test(brut.royaume) ? brut.royaume : null;
  return { debut, fin, version, royaume };
}

/**
 * @param {unknown} brut contenu du fichier
 * @returns {SessionPassee[]} sessions valides, de la plus recente a la plus ancienne
 */
function normaliserHistorique(brut) {
  if (!Array.isArray(brut)) return [];
  return brut
    .map(normaliserSession)
    .filter((session) => session !== null)
    .sort((a, b) => (a.debut < b.debut ? 1 : a.debut > b.debut ? -1 : 0))
    .slice(0, SESSIONS_MAX);
}

/**
 * @param {SessionPassee[]} historique
 * @param {unknown} session
 * @returns {SessionPassee[]} une NOUVELLE liste ; l'ancienne n'est pas modifiee
 */
function ajouterSession(historique, session) {
  const propre = normaliserSession(session);
  return propre ? normaliserHistorique([propre, ...historique]) : normaliserHistorique(historique);
}

/** @param {string} chemin */
function lireHistorique(chemin) {
  return normaliserHistorique(lireJson(chemin));
}

/**
 * @param {string} chemin
 * @param {SessionPassee[]} historique
 */
function ecrireHistorique(chemin, historique) {
  ecrireJson(chemin, normaliserHistorique(historique));
}

module.exports = {
  SESSIONS_MAX,
  ajouterSession,
  ecrireHistorique,
  lireHistorique,
  normaliserHistorique,
  normaliserSession,
};
