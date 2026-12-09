// =====================================================================
// DRAFTELYX — World of Tanks : ou ouvrir la fenetre que le jeu fait naitre
// =====================================================================
//
// Demande du proprietaire, a l'essai reel du 9 decembre 2026 : ouverte
// par le lancement du jeu, l'application ne doit pas apparaitre sur
// l'ecran principal des qu'un autre ecran existe -- le jeu y tourne.
//
// ⚠️ Ce fichier SUPPOSE le jeu sur l'ecran principal : c'est le cas
// courant, et le repli quand on ne sait pas. Quand l'agent a vu la
// fenetre du jeu sur un autre ecran (`argumentsLectureEcran`, dans
// `processus.js`), l'appelant n'utilise pas ces fonctions et laisse la
// fenetre s'ouvrir sur l'ecran principal.
//
// Fonctions pures : la liste des ecrans vient de l'appelant, ce qui les
// rend testables sans Electron ni second ecran.

/**
 * @typedef {object} Rectangle
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/** @param {unknown} r @returns {r is Rectangle} */
function rectangleValide(r) {
  if (!r || typeof r !== "object") return false;
  const { x, y, width, height } = /** @type {Record<string, unknown>} */ (r);
  return [x, y, width, height].every(Number.isFinite) && Number(width) > 0 && Number(height) > 0;
}

/**
 * L'ecran ou ouvrir la fenetre : le plus grand de ceux qui ne sont pas
 * l'ecran principal.
 *
 * `null` s'il n'y a qu'un ecran, ou si l'ecran principal n'est pas dans
 * la liste : sans savoir lequel eviter, mieux vaut ne rien deplacer.
 *
 * ⚠️ Un ecran qui ne peut pas contenir la fenetre a sa taille MINIMALE
 * est ecarte : Electron agrandirait la fenetre apres coup, et elle
 * deborderait -- peut-etre sur l'ecran principal, qu'on veut eviter.
 *
 * @param {Array<{ id: number, workArea: Rectangle }>} ecrans
 * @param {number} idPrincipal
 * @param {{ width: number, height: number }} [minimum] taille minimale de la fenetre
 * @returns {{ id: number, workArea: Rectangle } | null}
 */
function choisirEcranSecondaire(ecrans, idPrincipal, minimum = { width: 0, height: 0 }) {
  if (!Array.isArray(ecrans) || !ecrans.some((e) => e?.id === idPrincipal)) return null;
  const surface = (e) => e.workArea.width * e.workArea.height;
  const assezGrand = (e) => e.workArea.width >= minimum.width && e.workArea.height >= minimum.height;
  const candidats = ecrans.filter(
    (e) => e && e.id !== idPrincipal && rectangleValide(e.workArea) && assezGrand(e),
  );
  if (candidats.length === 0) return null;
  return candidats.reduce((meilleur, e) => (surface(e) > surface(meilleur) ? e : meilleur));
}

/**
 * Position et taille de la fenetre, centree sur un ecran secondaire et
 * jamais plus grande que lui.
 *
 * @param {Array<{ id: number, workArea: Rectangle }>} ecrans
 * @param {number} idPrincipal
 * @param {{ width: number, height: number }} taille taille souhaitee
 * @param {{ width: number, height: number }} [minimum] taille minimale de la fenetre
 * @returns {Rectangle | null} `null` : laisser la fenetre ou elle s'ouvre d'ordinaire
 */
function cadreHorsEcranPrincipal(ecrans, idPrincipal, taille, minimum = { width: 0, height: 0 }) {
  if (!rectangleValide({ x: 0, y: 0, ...taille })) return null;
  if (![minimum?.width, minimum?.height].every((n) => Number.isFinite(n) && n >= 0)) return null;
  const ecran = choisirEcranSecondaire(ecrans, idPrincipal, minimum);
  if (!ecran) return null;
  const zone = ecran.workArea;
  const width = Math.min(Math.round(taille.width), Math.round(zone.width));
  const height = Math.min(Math.round(taille.height), Math.round(zone.height));
  return {
    x: Math.round(zone.x + (zone.width - width) / 2),
    y: Math.round(zone.y + (zone.height - height) / 2),
    width,
    height,
  };
}

module.exports = { cadreHorsEcranPrincipal, choisirEcranSecondaire };
