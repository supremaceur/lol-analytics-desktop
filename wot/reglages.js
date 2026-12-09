// =====================================================================
// DRAFTELYX — World of Tanks : reglages locaux du compagnon
// =====================================================================
//
// Les reglages vivent dans un fichier du poste, jamais sur le site :
// ils decrivent le comportement de CETTE machine (demarrer avec
// Windows, ouvrir l'application quand le jeu se lance).
//
// ⚠️ TOUT EST ETEINT PAR DEFAUT, sauf ce qui ne fait rien tant que
// l'agent est eteint. Le programme exige une « activation explicite » :
// une installation neuve ne s'inscrit pas au demarrage de Windows et ne
// note aucune session.
//
// ⚠️ LISTE FERMEE. Les reglages arrivent du site, par le pont : c'est
// une entree externe. Toute cle inconnue est refusee, toute valeur d'un
// autre type aussi. On ne recopie jamais un objet recu tel quel.

const { ecrireJson, lireJson, lireJsonDetaille } = require("./fichier-json");

const VERSION_REGLAGES = 1;

/** Facons d'ouvrir l'application quand le jeu demarre. */
const OUVERTURES = Object.freeze(["visible", "reduite"]);

/**
 * @typedef {object} ReglagesWot
 * @property {number} version
 * @property {boolean} surveillance l'agent tourne et guette le jeu — l'interrupteur general
 * @property {boolean} agentAuDemarrage l'agent demarre avec la session Windows
 * @property {boolean} ouvrirAvecLeJeu ouvrir Draftelyx quand le jeu se lance
 * @property {"visible" | "reduite"} ouverture fenetre visible, ou reduite
 * @property {boolean} suiviDeSession noter l'heure de debut et de fin, sur ce poste
 * @property {boolean} fermerApresLeJeu fermer Draftelyx quand le jeu se ferme
 * @property {boolean} bilansDeBataille lire les replays termines et garder les bilans, sur ce poste
 */

/** @type {Readonly<ReglagesWot>} */
const REGLAGES_PAR_DEFAUT = Object.freeze({
  version: VERSION_REGLAGES,
  surveillance: false,
  agentAuDemarrage: false,
  ouvrirAvecLeJeu: true,
  ouverture: "visible",
  suiviDeSession: false,
  fermerApresLeJeu: false,
  bilansDeBataille: false,
});

/** Les cles qu'une modification a le droit de porter, et leur controle. */
const CONTROLES = Object.freeze({
  surveillance: (v) => typeof v === "boolean",
  agentAuDemarrage: (v) => typeof v === "boolean",
  ouvrirAvecLeJeu: (v) => typeof v === "boolean",
  ouverture: (v) => OUVERTURES.includes(v),
  suiviDeSession: (v) => typeof v === "boolean",
  fermerApresLeJeu: (v) => typeof v === "boolean",
  bilansDeBataille: (v) => typeof v === "boolean",
});

function estObjetSimple(valeur) {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur);
}

/**
 * Rend des reglages toujours complets et valides a partir d'un contenu
 * de fichier quelconque. Une valeur absente ou invalide prend sa valeur
 * par defaut ; une cle inconnue est abandonnee.
 *
 * @param {unknown} brut
 * @returns {ReglagesWot}
 */
function normaliserReglages(brut) {
  const source = estObjetSimple(brut) ? brut : {};
  const propres = { ...REGLAGES_PAR_DEFAUT };
  for (const [cle, estValide] of Object.entries(CONTROLES)) {
    if (Object.hasOwn(source, cle) && estValide(source[cle])) {
      propres[cle] = source[cle];
    }
  }
  return propres;
}

/**
 * Applique une modification demandee par l'interface.
 *
 * ⚠️ Contrairement a `normaliserReglages`, on REFUSE au lieu de
 * corriger : un fichier abime se repare en silence, une demande mal
 * formee doit etre signalee a celui qui l'a faite.
 *
 * @param {ReglagesWot} actuels
 * @param {unknown} modification
 * @returns {{ ok: true, reglages: ReglagesWot } | { ok: false, motif: string }}
 */
function appliquerModification(actuels, modification) {
  if (!estObjetSimple(modification)) {
    return { ok: false, motif: "modification-invalide" };
  }
  const cles = Object.keys(modification);
  if (cles.length === 0) return { ok: false, motif: "modification-vide" };
  for (const cle of cles) {
    if (!Object.hasOwn(CONTROLES, cle)) {
      return { ok: false, motif: "cle-inconnue" };
    }
    if (!CONTROLES[cle](modification[cle])) {
      return { ok: false, motif: "valeur-invalide" };
    }
  }
  return { ok: true, reglages: normaliserReglages({ ...actuels, ...modification }) };
}

/**
 * @param {string} chemin
 * @returns {ReglagesWot}
 */
function lireReglages(chemin) {
  return normaliserReglages(lireJson(chemin));
}

/**
 * Lecteur qui se souvient de la derniere lecture reussie.
 *
 * Fichier illisible : il rend les derniers reglages connus, et `null`
 * s'il n'en a jamais lu. Fichier absent : les valeurs par defaut.
 *
 * @param {string} chemin
 * @returns {() => ReglagesWot | null}
 */
function creerLecteurReglages(chemin) {
  /** @type {ReglagesWot | null} */
  let derniers = null;
  return () => {
    const lecture = lireJsonDetaille(chemin);
    if (lecture.etat === "illisible") return derniers;
    derniers = normaliserReglages(lecture.etat === "lu" ? lecture.valeur : null);
    return derniers;
  };
}

/**
 * @param {string} chemin
 * @param {ReglagesWot} reglages
 * @returns {void}
 */
function ecrireReglages(chemin, reglages) {
  ecrireJson(chemin, normaliserReglages(reglages));
}

module.exports = {
  OUVERTURES,
  REGLAGES_PAR_DEFAUT,
  VERSION_REGLAGES,
  appliquerModification,
  creerLecteurReglages,
  ecrireReglages,
  lireReglages,
  normaliserReglages,
};
