// Diablo 4 — Phase 3 : les réglages de l'overlay, mémorisés sur CE poste.
//
// Fichier séparé de `d4-reglages.json` (le build actif de la Phase 2) :
// ce module-ci est nouveau, et un fichier à part évite de toucher un
// réglage déjà validé. Liste fermée (règle du dépôt) : tout ce qui
// arrive du rendu de l'overlay est une entrée externe — une valeur hors
// bornes est REFUSÉE, jamais corrigée en silence ; un fichier abîmé
// retombe sur les valeurs par défaut.
//
// L'avertissement (DD7) se mémorise ici : tant qu'il n'est pas accepté,
// l'overlay ne montre que l'avertissement, jamais les données.

"use strict";

const { ecrireJson, lireJson } = require("../wot/fichier-json");

/** Nom du fichier de réglages de l'overlay, dans le dossier de données. */
const FICHIER_REGLAGES_OVERLAY = "d4-overlay.json";

const VERSION_REGLAGES_OVERLAY = 1;

/** Bornes d'opacité : en dessous de 0,4 l'overlay devient illisible. */
const OPACITE_MIN = 0.4;
const OPACITE_MAX = 1;

/** Bornes de taille, en pixels : de « panneau étroit » à « grand écran ». */
const TAILLE_MIN = Object.freeze({ largeur: 260, hauteur: 300 });
const TAILLE_MAX = Object.freeze({ largeur: 900, hauteur: 1200 });

/**
 * Volets affichables (DD10) : tier list saisonnière ou builds de montée
 * pour les joueurs hors saison. Même liste fermée que `d4/saison.js`.
 */
const VOLETS_OVERLAY = Object.freeze(["saison", "histoire"]);

/**
 * @typedef {{
 *   version: number,
 *   avertissementAccepte: boolean,
 *   verrouille: boolean,
 *   opacite: number,
 *   volet: string,
 *   position: { x: number, y: number } | null,
 *   taille: { largeur: number, hauteur: number },
 * }} ReglagesOverlayD4
 */

/** @type {Readonly<ReglagesOverlayD4>} */
const REGLAGES_OVERLAY_DEFAUT = Object.freeze({
  version: VERSION_REGLAGES_OVERLAY,
  avertissementAccepte: false,
  verrouille: false,
  opacite: 0.92,
  volet: "saison",
  position: null, // null : centré sur l'écran principal au premier affichage
  taille: Object.freeze({ largeur: 380, hauteur: 560 }),
});

function estObjetSimple(valeur) {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur);
}

function estEntier(valeur) {
  return Number.isInteger(valeur);
}

/**
 * Rend des réglages complets et valides depuis un contenu de fichier
 * quelconque. Chaque champ inattendu ou hors bornes retombe sur sa
 * valeur par défaut — le fichier vient du disque, pas du rendu : ici on
 * répare, c'est `controlerOpacite` et consorts qui refusent.
 *
 * @param {unknown} brut
 * @returns {ReglagesOverlayD4}
 */
function normaliserReglagesOverlay(brut) {
  const source = estObjetSimple(brut) ? brut : {};
  const defaut = REGLAGES_OVERLAY_DEFAUT;

  const opacite =
    typeof source.opacite === "number" &&
    Number.isFinite(source.opacite) &&
    source.opacite >= OPACITE_MIN &&
    source.opacite <= OPACITE_MAX
      ? source.opacite
      : defaut.opacite;

  const position =
    estObjetSimple(source.position) && estEntier(source.position.x) && estEntier(source.position.y)
      ? { x: source.position.x, y: source.position.y }
      : null;

  const taille =
    estObjetSimple(source.taille) &&
    estEntier(source.taille.largeur) &&
    estEntier(source.taille.hauteur) &&
    source.taille.largeur >= TAILLE_MIN.largeur &&
    source.taille.largeur <= TAILLE_MAX.largeur &&
    source.taille.hauteur >= TAILLE_MIN.hauteur &&
    source.taille.hauteur <= TAILLE_MAX.hauteur
      ? { largeur: source.taille.largeur, hauteur: source.taille.hauteur }
      : { ...defaut.taille };

  return {
    version: VERSION_REGLAGES_OVERLAY,
    avertissementAccepte: source.avertissementAccepte === true,
    verrouille: source.verrouille === true,
    opacite,
    volet: VOLETS_OVERLAY.includes(source.volet) ? source.volet : defaut.volet,
    position,
    taille,
  };
}

/**
 * Contrôle une demande de volet venue du rendu. REFUS hors liste.
 *
 * @param {unknown} valeur
 * @returns {{ ok: true, volet: string } | { ok: false, motif: string }}
 */
function controlerVolet(valeur) {
  if (!VOLETS_OVERLAY.includes(valeur)) {
    return { ok: false, motif: "volet-inconnu" };
  }
  return { ok: true, volet: /** @type {string} */ (valeur) };
}

/**
 * Contrôle une demande d'opacité venue du rendu. REFUS hors bornes :
 * une demande mal formée doit être signalée à qui l'a faite.
 *
 * @param {unknown} valeur
 * @returns {{ ok: true, opacite: number } | { ok: false, motif: string }}
 */
function controlerOpacite(valeur) {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) {
    return { ok: false, motif: "valeur-invalide" };
  }
  if (valeur < OPACITE_MIN || valeur > OPACITE_MAX) {
    return { ok: false, motif: "hors-bornes" };
  }
  return { ok: true, opacite: valeur };
}

/**
 * Vérifie qu'une position mémorisée reste visible sur les écrans
 * actuels : au moins un coin haut de la fenêtre (sa barre de prise)
 * doit tomber dans la zone de travail d'un écran. Un écran débranché
 * depuis la dernière session rend la position inutilisable → `null`,
 * et l'appelant recentre.
 *
 * @param {{ x: number, y: number } | null} position
 * @param {{ largeur: number, hauteur: number }} taille
 * @param {Array<{ x: number, y: number, largeur: number, hauteur: number }>} zones
 *   zones de travail des écrans présents
 * @returns {{ x: number, y: number } | null}
 */
function positionVisible(position, taille, zones) {
  if (!position) return null;
  const PRISE = 40; // hauteur de la barre de prise, en pixels
  for (const zone of zones) {
    const barreDansZone =
      position.x + taille.largeur > zone.x + 8 &&
      position.x < zone.x + zone.largeur - 8 &&
      position.y >= zone.y - 4 &&
      position.y + PRISE < zone.y + zone.hauteur;
    if (barreDansZone) return position;
  }
  return null;
}

/**
 * @param {string} chemin
 * @returns {ReglagesOverlayD4}
 */
function lireReglagesOverlay(chemin) {
  return normaliserReglagesOverlay(lireJson(chemin));
}

/**
 * @param {string} chemin
 * @param {ReglagesOverlayD4} reglages
 */
function ecrireReglagesOverlay(chemin, reglages) {
  ecrireJson(chemin, normaliserReglagesOverlay(reglages));
}

module.exports = {
  FICHIER_REGLAGES_OVERLAY,
  OPACITE_MAX,
  OPACITE_MIN,
  REGLAGES_OVERLAY_DEFAUT,
  TAILLE_MAX,
  TAILLE_MIN,
  VERSION_REGLAGES_OVERLAY,
  VOLETS_OVERLAY,
  controlerOpacite,
  controlerVolet,
  ecrireReglagesOverlay,
  lireReglagesOverlay,
  normaliserReglagesOverlay,
  positionVisible,
};
