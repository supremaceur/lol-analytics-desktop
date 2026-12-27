// Diablo 4 — Phase 2 : le build actif, mémorisé sur CE poste.
//
// Un seul réglage : l'identifiant du build que le joueur suit. Il vit
// dans un fichier du dossier de données de l'application, jamais sur le
// site. Liste fermée (règle du dépôt) : la demande arrive du site par
// le pont, c'est une entrée externe — un identifiant est accepté
// seulement s'il désigne un build de la saison courante, ou `null`
// pour ne plus en suivre aucun.

"use strict";

const { ecrireJson, lireJson } = require("../wot/fichier-json");

const VERSION_REGLAGES = 1;

/** @typedef {{ version: number, buildActif: string | null }} ReglagesD4 */

/** @type {Readonly<ReglagesD4>} */
const REGLAGES_PAR_DEFAUT = Object.freeze({
  version: VERSION_REGLAGES,
  buildActif: null,
});

function estObjetSimple(valeur) {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur);
}

/**
 * Rend des réglages complets et valides depuis un contenu de fichier
 * quelconque. `idsConnus` est la liste fermée des builds de la saison
 * courante : un build actif qui n'en fait plus partie (changement de
 * saison) retombe à `null` plutôt que de pointer dans le vide.
 *
 * @param {unknown} brut
 * @param {ReadonlySet<string>} idsConnus
 * @returns {ReglagesD4}
 */
function normaliserReglages(brut, idsConnus) {
  const source = estObjetSimple(brut) ? brut : {};
  const buildActif =
    typeof source.buildActif === "string" && idsConnus.has(source.buildActif)
      ? source.buildActif
      : null;
  return { version: VERSION_REGLAGES, buildActif };
}

/**
 * Applique la demande de la page. REFUS (pas de correction silencieuse) :
 * une demande mal formée doit être signalée à qui l'a faite.
 *
 * @param {unknown} id
 * @param {ReadonlySet<string>} idsConnus
 * @returns {{ ok: true, buildActif: string | null } | { ok: false, motif: string }}
 */
function controlerDemande(id, idsConnus) {
  if (id === null) return { ok: true, buildActif: null };
  if (typeof id !== "string") return { ok: false, motif: "valeur-invalide" };
  if (!idsConnus.has(id)) return { ok: false, motif: "build-inconnu" };
  return { ok: true, buildActif: id };
}

/**
 * @param {string} chemin
 * @param {ReadonlySet<string>} idsConnus
 * @returns {ReglagesD4}
 */
function lireReglages(chemin, idsConnus) {
  return normaliserReglages(lireJson(chemin), idsConnus);
}

/**
 * @param {string} chemin
 * @param {ReglagesD4} reglages
 */
function ecrireReglages(chemin, reglages) {
  ecrireJson(chemin, { version: VERSION_REGLAGES, buildActif: reglages.buildActif });
}

module.exports = {
  REGLAGES_PAR_DEFAUT,
  VERSION_REGLAGES,
  controlerDemande,
  ecrireReglages,
  lireReglages,
  normaliserReglages,
};
