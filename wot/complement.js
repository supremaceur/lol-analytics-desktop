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

/**
 * Detail des tirs du joueur (12 decembre 2026, pour le coach). Des
 * compteurs que le jeu remet deja apres la bataille ; rien n'est lu
 * pendant le combat. ⚠️ Le jeu ne remet PAS le type d'obus tire, et ne
 * separe pas un ricochet d'un tir non penetrant.
 */
const TIRS = Object.freeze({
  explosions: "explosionHits",
  touchesAdverses: "directEnemyHits",
  penetrationsAdverses: "piercingEnemyHits",
  charsEndommages: "damaged",
});
/** Calcules depuis `cibles` (mod 0.2.2) : une ligne par char vise, sans identifiant. */
const TIRS_GARDES = Object.freeze({ ...TIRS, cibles: "cibles", ciblesAvecCritique: "ciblesAvecCritique", ciblesIncendiees: "ciblesIncendiees" });
const CIBLES_MAX = 64;
/** `crits` est un masque de 32 bits ; son decoupage n'est PAS etabli : seul « non nul » est lu. */
const MASQUE_MAX = 4_294_967_295;

/**
 * Ce que disent les lignes par cible : combien de chars vises, combien
 * ont subi au moins un coup critique, combien ont pris feu. Tout a
 * `null` si le mod n'ecrit pas ces lignes ou si une seule est abimee.
 */
function lireCibles(cibles) {
  const rien = { cibles: null, ciblesAvecCritique: null, ciblesIncendiees: null };
  if (!Array.isArray(cibles) || cibles.length > CIBLES_MAX || !cibles.every(estObjet)) return rien;
  const masques = cibles.map((cible) => entier(cible.crits, 0, MASQUE_MAX));
  const feux = cibles.map((cible) => entier(cible.fire, 0, NOMBRE_MAX));
  return {
    cibles: cibles.length,
    ciblesAvecCritique: masques.includes(null) ? null : masques.filter((masque) => masque > 0).length,
    ciblesIncendiees: feux.includes(null) ? null : feux.filter((feu) => feu > 0).length,
  };
}

/**
 * Obus tires par type (mod 0.3.0, decision du proprietaire du 12 dec.
 * 2026) : le mod les compte pendant la bataille et les ecrit apres.
 * Types tels que le client les nomme ; tout autre nom devient « AUTRE ».
 */
const GENRES_D_OBUS = Object.freeze([
  "ARMOR_PIERCING", "ARMOR_PIERCING_CR", "ARMOR_PIERCING_HE", "ARMOR_PIERCING_FSDS",
  "HOLLOW_CHARGE", "HIGH_EXPLOSIVE", "SMOKE", "FLAME", "AUTRE",
]);
const OBUS_PAR_TYPE_MAX = 10_000;

/** Une ligne par type, sans doublon ; `null` si la liste manque ou si une ligne est abimee. */
function lireObus(obus) {
  if (!Array.isArray(obus) || obus.length === 0 || obus.length > GENRES_D_OBUS.length || !obus.every(estObjet)) return null;
  const lignes = obus.map((ligne) => ({
    genre: GENRES_D_OBUS.includes(ligne.genre) ? ligne.genre : null,
    emportes: entier(ligne.emportes, 0, OBUS_PAR_TYPE_MAX),
    tires: entier(ligne.tires, 0, OBUS_PAR_TYPE_MAX),
  }));
  if (lignes.some((ligne) => ligne.genre === null || ligne.emportes === null || ligne.tires === null)) return null;
  if (new Set(lignes.map((ligne) => ligne.genre)).size !== lignes.length) return null;
  return lignes.sort((a, b) => GENRES_D_OBUS.indexOf(a.genre) - GENRES_D_OBUS.indexOf(b.genre));
}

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
    [complement.marques, complement.combat, complement.economie, complement.tirs].every((famille) =>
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
 * @param {unknown} [obus] les obus par type de la fiche (mod 0.3.0)
 * @returns {object | null}
 */
function construireComplement(chars, obus) {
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
    tirs: { ...lire(char, TIRS, [0, NOMBRE_MAX]), ...lireCibles(char.cibles) },
    obus: lireObus(obus),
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
    // Absent d'un complement garde par une application anterieure : tout a null.
    tirs: relire(brut.tirs, TIRS_GARDES, [0, NOMBRE_MAX]),
    obus: lireObus(brut.obus),
    premium: typeof brut.premium === "boolean" ? brut.premium : null,
    medailles: entier(brut.medailles, 0, MEDAILLES_MAX),
  };
  return toutEstVide(complement) ? null : complement;
}

module.exports = { COMBAT, ECONOMIE, MARQUES, TIRS, construireComplement, normaliserComplement };
