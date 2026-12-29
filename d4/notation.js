// Diablo 4 — lot 3 de la Phase 4 : notation d'un objet contre le build actif.
//
// Entrée : les lignes de texte lues par l'OCR sur l'infobulle d'un objet
// (OCR Windows, décision DD3), le build actif et le jeu de données de la
// saison. Sortie : un verdict S/A/B/C, ou un refus explicite.
//
// Règles de la roadmap (Phase 4, lot 3) :
// - objet illisible → LE DIRE, ne jamais deviner ;
// - un build dont la pondération d'affixes n'est pas saisie → le dire
//   aussi (« indisponible »), pas de verdict inventé ;
// - la correspondance se fait sur le nom français de l'affixe, ou son
//   nom anglais (décision DD4 : français d'abord, anglais si le pack
//   OCR est présent). Aucune correspondance floue : un affixe est
//   reconnu si son nom entier, normalisé, figure dans une ligne lue.
//
// La normalisation est volontairement limitée à l'orthographe de
// surface (casse, accents, pluriels en -s/-x, ponctuation) : elle
// absorbe les variations d'affichage du jeu, pas le sens. Deviner
// serait pire que refuser.
//
// Le texte OCR vient de l'écran : c'est une entrée externe. Le module
// la borne (nombre et longueur de lignes) et ne lève jamais d'exception
// sur une entrée difforme — il répond « illisible ».

"use strict";

/** Les verdicts possibles, du meilleur au refus. Liste fermée. */
const VERDICTS = Object.freeze(["S", "A", "B", "C", "illisible", "indisponible"]);

/** Bornes de l'entrée externe (texte venu de l'écran). */
const MAX_LIGNES = 200;
const MAX_LONGUEUR_LIGNE = 300;

/** Seuils du barème, sur la part des poids du build retrouvée sur l'objet. */
const SEUIL_S = 0.75;
const SEUIL_A = 0.5;

/**
 * Normalise un texte pour la correspondance : minuscules, accents
 * retirés, chiffres et ponctuation effacés, pluriels de surface (-s,
 * -x) retirés mot à mot, espaces réduits.
 * @param {unknown} texte
 * @returns {string}
 */
function normaliserTexte(texte) {
  if (typeof texte !== "string") return "";
  const sansAccents = texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const mots = sansAccents
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim()
    .split(/ +/)
    .filter((mot) => mot.length > 0)
    .map((mot) => (mot.length > 2 ? mot.replace(/[sx]$/, "") : mot));
  return mots.join(" ");
}

/**
 * Garde au plus MAX_LIGNES lignes de texte exploitables, tronquées à
 * MAX_LONGUEUR_LIGNE. Tout ce qui n'est pas une chaîne est ignoré.
 * @param {unknown} lignes
 * @returns {string[]}
 */
function bornerLignes(lignes) {
  if (!Array.isArray(lignes)) return [];
  const gardees = [];
  for (const ligne of lignes) {
    if (typeof ligne !== "string") continue;
    gardees.push(ligne.slice(0, MAX_LONGUEUR_LIGNE));
    if (gardees.length >= MAX_LIGNES) break;
  }
  return gardees;
}

/**
 * Cherche quels affixes du build figurent dans les lignes lues.
 * Un affixe compte une seule fois, même lu sur plusieurs lignes.
 * @param {string[]} lignes Lignes OCR brutes.
 * @param {Array<{ id: string, poids: number }>} affixesBuild
 * @param {Map<string, { nom: string, nomEn: string }>} catalogue
 * @returns {Array<{ id: string, poids: number, ligne: string }>}
 */
function correspondances(lignes, affixesBuild, catalogue) {
  const lignesNormalisees = lignes
    .map((ligne) => ({ brute: ligne, norme: normaliserTexte(ligne) }))
    .filter((l) => l.norme.length >= 3);
  const trouves = [];
  for (const ref of affixesBuild) {
    const fiche = catalogue.get(ref.id);
    if (!fiche) continue; // affixe inconnu du catalogue : jamais deviné
    const cles = [normaliserTexte(fiche.nom), normaliserTexte(fiche.nomEn)].filter(
      (cle) => cle.length >= 3
    );
    const ligne = lignesNormalisees.find((l) => cles.some((cle) => l.norme.includes(cle)));
    if (ligne) {
      trouves.push({ id: ref.id, poids: ref.poids, ligne: ligne.brute });
    }
  }
  return trouves;
}

/**
 * Note un objet contre un build. Ne lève jamais : toute entrée
 * inexploitable donne un verdict « illisible » ou « indisponible ».
 * @param {unknown} lignesOcr Lignes de texte lues sur l'infobulle.
 * @param {{ affixes?: Array<{ id: string, poids: number }> } | null | undefined} build
 * @param {{ affixes?: Array<{ id: string, nom: string, nomEn: string }> } | null | undefined} saison
 * @returns {{
 *   verdict: string, motif: string,
 *   correspondances: Array<{ id: string, poids: number, ligne: string }>,
 *   poidsTrouve: number, poidsTotal: number,
 * }}
 */
function noterObjet(lignesOcr, build, saison) {
  const vide = { correspondances: [], poidsTrouve: 0, poidsTotal: 0 };

  const affixesBuild =
    build && Array.isArray(build.affixes)
      ? build.affixes.filter(
          (ref) =>
            ref &&
            typeof ref.id === "string" &&
            typeof ref.poids === "number" &&
            Number.isFinite(ref.poids) &&
            ref.poids > 0
        )
      : [];
  if (affixesBuild.length === 0) {
    return {
      verdict: "indisponible",
      motif: "La pondération d'affixes de ce build n'est pas saisie : pas de verdict.",
      ...vide,
    };
  }

  const catalogue = new Map();
  if (saison && Array.isArray(saison.affixes)) {
    for (const affixe of saison.affixes) {
      if (affixe && typeof affixe.id === "string") {
        catalogue.set(affixe.id, {
          nom: typeof affixe.nom === "string" ? affixe.nom : "",
          nomEn: typeof affixe.nomEn === "string" ? affixe.nomEn : "",
        });
      }
    }
  }

  const lignes = bornerLignes(lignesOcr);
  const exploitables = lignes.filter((ligne) => normaliserTexte(ligne).length >= 3);
  if (exploitables.length === 0) {
    return {
      verdict: "illisible",
      motif: "Rien d'exploitable n'a été lu sur l'objet : pas de verdict.",
      ...vide,
    };
  }

  const trouves = correspondances(lignes, affixesBuild, catalogue);
  const poidsTotal = affixesBuild.reduce((somme, ref) => somme + ref.poids, 0);
  const poidsTrouve = trouves.reduce((somme, ref) => somme + ref.poids, 0);
  const part = poidsTrouve / poidsTotal;

  let verdict = "C";
  if (part >= SEUIL_S) verdict = "S";
  else if (part >= SEUIL_A) verdict = "A";
  else if (poidsTrouve > 0) verdict = "B";

  const motif =
    trouves.length === 0
      ? "Aucun affixe du build n'a été lu sur cet objet."
      : `${trouves.length} affixe(s) du build lu(s) sur l'objet (poids ${poidsTrouve}/${poidsTotal}).`;

  return { verdict, motif, correspondances: trouves, poidsTrouve, poidsTotal };
}

module.exports = {
  VERDICTS,
  SEUIL_S,
  SEUIL_A,
  normaliserTexte,
  noterObjet,
};
