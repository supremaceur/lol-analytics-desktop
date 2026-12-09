// =====================================================================
// DRAFTELYX — World of Tanks : lecture et ecriture d'un fichier JSON local
// =====================================================================
//
// Deux processus lisent et ecrivent les memes fichiers : l'application
// et l'agent de surveillance. D'ou deux precautions.
//
// 1. ECRITURE ATOMIQUE. On ecrit un fichier voisin, puis on le renomme.
//    Un plantage ou une coupure pendant l'ecriture laisse l'ancien
//    fichier intact, jamais un fichier tronque.
//
// 2. LECTURE QUI NE JETTE PAS. Un fichier absent, illisible ou abime
//    rend `null` : l'appelant retombe sur ses valeurs par defaut. Des
//    reglages casses ne doivent jamais empecher l'application de
//    demarrer.

const fs = require("node:fs");
const path = require("node:path");

/** Au-dela, ce n'est pas un de nos fichiers : on ne le charge pas. */
const TAILLE_MAX_OCTETS = 256 * 1024;

/**
 * Lecture qui distingue « absent » de « illisible ».
 *
 * ⚠️ La difference compte. Un fichier ABSENT veut dire « rien n'a ete
 * regle » : les valeurs par defaut s'appliquent. Un fichier ILLISIBLE
 * peut l'etre pour un instant seulement (antivirus, ecriture en cours
 * par l'autre processus) : en conclure « surveillance coupee » arretait
 * l'agent pour de bon. Constate a la relecture du 9 decembre 2026.
 *
 * @param {string} chemin
 * @returns {{ etat: "lu", valeur: unknown } | { etat: "absent" } | { etat: "illisible" }}
 */
function lireJsonDetaille(chemin) {
  try {
    if (fs.statSync(chemin).size > TAILLE_MAX_OCTETS) return { etat: "illisible" };
    return { etat: "lu", valeur: JSON.parse(fs.readFileSync(chemin, "utf8")) };
  } catch (erreur) {
    return { etat: erreur?.code === "ENOENT" ? "absent" : "illisible" };
  }
}

/**
 * @param {string} chemin
 * @returns {unknown | null} le contenu decode, ou `null` s'il est absent
 *   ou inutilisable
 */
function lireJson(chemin) {
  const lecture = lireJsonDetaille(chemin);
  return lecture.etat === "lu" ? lecture.valeur : null;
}

/**
 * @param {string} chemin
 * @param {unknown} valeur
 * @returns {void}
 * @throws si le dossier n'est pas inscriptible : l'appelant decide quoi
 *   en dire, un reglage perdu en silence serait pire.
 */
function ecrireJson(chemin, valeur) {
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  // Le numero de processus evite que l'application et l'agent ecrivent
  // le meme fichier temporaire au meme instant.
  const temporaire = `${chemin}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporaire, `${JSON.stringify(valeur, null, 2)}\n`, "utf8");
    fs.renameSync(temporaire, chemin);
  } catch (erreur) {
    fs.rmSync(temporaire, { force: true });
    throw erreur;
  }
}

module.exports = { lireJson, lireJsonDetaille, ecrireJson, TAILLE_MAX_OCTETS };
