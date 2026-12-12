"use strict";

/**
 * Complement d'un bilan de bataille — Phase 7 bis, lot 3.
 *
 * Ce que le mod DRAFTELYX Battle Report ecrit depuis sa version 0.2.0 en
 * plus des chiffres d'un replay : marques d'excellence, detail du combat,
 * quelques lignes d'economie. Toujours les seuls chiffres du joueur du
 * poste ; rien d'un autre joueur.
 *
 * ============================================================
 * NIVEAU DE PREUVE (releve du 12 decembre 2026, scripts du client 2.4.2)
 * ============================================================
 *
 * - Marques : `marksOnGun` va de 0 a 3, `markOfMastery` de 0 a 4 (relu).
 *   ⚠️ `damageRating` : le resultat de bataille remet un pourcentage
 *   ENTIER (fiches reelles du 12 decembre 2026 : 65 avec une marque, 53
 *   sans), pas des centiemes comme la fiche du char. Le nom rendu,
 *   `centiemesDePourcent`, est donc FAUX ; il est garde pour ne pas
 *   casser le site en ligne. A renommer a la prochaine version.
 * - Economie, vu sur une fiche reelle : `autoRepairCost` est un cout
 *   POSITIF ; `credits` est le total recu, prime et evenements compris.
 * - Combat : des compteurs entiers, sans echelle a interpreter.
 * - Economie : les valeurs sont gardees TELLES QUE LE CLIENT LES REMET,
 *   signe compris. ⚠️ Le signe de `autoRepairCost` et le lien entre
 *   `credits` et `originalCredits` n'ont PAS ete etablis : ce module ne
 *   calcule donc aucun gain net, et personne ne doit le faire a partir de
 *   ces champs sans une fiche reelle sous les yeux.
 * - `percentFromTotalTeamDamage` : echelle inconnue, non repris.
 * - `achievements` : numeros sans table relue ; seul leur NOMBRE sort.
 *
 * Ce module ne lit aucun fichier : il valide un objet deja lu.
 */

const { estObjet } = require("./replay");

/** Au-dela, ce n'est pas un compteur de bataille. */
const NOMBRE_MAX = 100_000_000;
const MEDAILLES_MAX = 100;

/** nom rendu -> [champ du client, minimum, maximum] */
const MARQUES = Object.freeze({
  marques: ["marksOnGun", 0, 3],
  // Nom FAUX, garde pour le site deja en ligne : voir l'en-tete.
  centiemesDePourcent: ["damageRating", 0, 10_000],
  // Le meme champ sous son vrai sens : un pourcentage entier.
  pourcentage: ["damageRating", 0, 100],
  moyenneMobile: ["movingAvgDamage", 0, 100_000],
  maitrise: ["markOfMastery", 0, 4],
  maitrisePrecedente: ["prevMarkOfMastery", 0, 4],
});

const COMBAT = Object.freeze({
  degatsDeLoin: "sniperDamageDealt",
  degatsRecusSansVoir: "damageReceivedFromInvisibles",
  coupsRecus: "directHitsReceived",
  coupsRecusSansDegat: "noDamageDirectHitsReceived",
  penetrationsRecues: "piercingsReceived",
  explosionsRecues: "explosionHitsReceived",
  assistanceFumee: "damageAssistedSmoke",
  assistanceInspiration: "damageAssistedInspire",
  etourdissements: "stunNum",
  degatsAuxAllies: "tdamageDealt",
  alliesDetruits: "tkills",
});

/** Valeurs BRUTES du client, signe compris. Voir l'avertissement en tete. */
const ECONOMIE = Object.freeze({
  creditsDeBase: "originalCredits",
  reparation: "autoRepairCost",
  penalite: "creditsPenalty",
  compensationRecue: "creditsContributionIn",
  compensationVersee: "creditsContributionOut",
  experienceDeBase: "originalXP",
  experienceLibre: "freeXP",
  obligations: "crystal",
});

/**
 * Couts que le client remet en LISTES : [credits, or] pour les
 * munitions, trois nombres pour les deux autres. Seul le PREMIER element,
 * les credits, est repris (fiche reelle du 12 decembre 2026 : munitions
 * [54000, 0]). ⚠️ Le sens des elements suivants n'est pas etabli.
 */
const COUTS = Object.freeze({
  munitions: "autoLoadCost",
  consommables: "autoEquipCost",
  directives: "autoEquipBoostersCost",
});
const ECONOMIE_GARDEE = Object.freeze({ ...ECONOMIE, ...COUTS });

function premierElement(valeur) {
  return Array.isArray(valeur) && valeur.length >= 2 && valeur.length <= 3 ? entier(valeur[0], 0, NOMBRE_MAX) : null;
}

function entier(valeur, minimum, maximum) {
  return Number.isSafeInteger(valeur) && valeur >= minimum && valeur <= maximum ? valeur : null;
}

function lire(source, table, bornes) {
  return Object.fromEntries(
    Object.entries(table).map(([nom, regle]) => {
      const [champ, minimum, maximum] = Array.isArray(regle) ? regle : [regle, ...bornes];
      return [nom, entier(source[champ], minimum, maximum)];
    })
  );
}

function relire(source, table, bornes) {
  const brut = estObjet(source) ? source : {};
  return Object.fromEntries(
    Object.entries(table).map(([nom, regle]) => {
      const [, minimum, maximum] = Array.isArray(regle) ? regle : [regle, ...bornes];
      return [nom, entier(brut[nom], minimum, maximum)];
    })
  );
}

function toutEstVide(complement) {
  return (
    complement.medailles === null &&
    complement.premium === null &&
    [complement.marques, complement.combat, complement.economie].every((famille) =>
      Object.values(famille).every((valeur) => valeur === null)
    )
  );
}

/**
 * Le complement tire de la fiche du mod. `null` si la fiche n'en porte
 * aucun (mod 0.1.x) ou si le joueur a mene plusieurs chars : additionner
 * des marques n'aurait aucun sens.
 *
 * @param {object[]} chars les chars du joueur dans la fiche
 * @returns {object | null}
 */
function construireComplement(chars) {
  if (!Array.isArray(chars) || chars.length !== 1 || !estObjet(chars[0])) return null;
  const char = chars[0];
  const medailles = Array.isArray(char.achievements) && char.achievements.length <= MEDAILLES_MAX ? char.achievements.length : null;
  const complement = {
    marques: lire(char, MARQUES),
    combat: lire(char, COMBAT, [0, NOMBRE_MAX]),
    economie: {
      ...lire(char, ECONOMIE, [-NOMBRE_MAX, NOMBRE_MAX]),
      ...Object.fromEntries(Object.entries(COUTS).map(([nom, champ]) => [nom, premierElement(char[champ])])),
    },
    premium: typeof char.isPremium === "boolean" ? char.isPremium : null,
    medailles,
  };
  return toutEstVide(complement) ? null : complement;
}

/** Revalide un complement garde dans le registre. `null` au moindre doute sur sa forme. */
function normaliserComplement(brut) {
  if (!estObjet(brut)) return null;
  const complement = {
    marques: relire(brut.marques, MARQUES),
    combat: relire(brut.combat, COMBAT, [0, NOMBRE_MAX]),
    economie: relire(brut.economie, ECONOMIE_GARDEE, [-NOMBRE_MAX, NOMBRE_MAX]),
    premium: typeof brut.premium === "boolean" ? brut.premium : null,
    medailles: entier(brut.medailles, 0, MEDAILLES_MAX),
  };
  return toutEstVide(complement) ? null : complement;
}

module.exports = { COMBAT, ECONOMIE, MARQUES, construireComplement, normaliserComplement };
