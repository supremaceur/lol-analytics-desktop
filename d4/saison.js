// Diablo 4 — lot 1 de la Phase 1 : format de saison et validation.
//
// Le jeu de données de référence (classes, compétences, affixes, builds,
// tiers S/A/B/C) vit dans CE dépôt, en JSON versionné par saison, sous
// `d4/donnees/` (décision DD2 du 27 décembre 2026). Il n'y a AUCUNE API
// Blizzard pour Diablo 4 : la source est éditoriale (saisie validée par
// le propriétaire, décision DD5), jamais un scraping.
//
// Principe « fail closed » : un fichier de saison invalide est refusé en
// bloc, avec la liste complète des erreurs — on n'affiche jamais un
// badge calculé sur des données douteuses. Aucune dépendance, aucun
// Electron : ce module se teste avec l'outil intégré à Node.

"use strict";

const fs = require("fs");

/** Version du format que ce module sait lire. */
const VERSION_FORMAT = 1;

/**
 * Tiers admis, du meilleur au moins bon. Aucun synonyme.
 * « D » ajouté au remplissage complet de la Saison 16 (27 déc. 2026) :
 * la tier list endgame Maxroll classe des builds jusqu'en D.
 */
const TIERS = Object.freeze(["S", "A", "B", "C", "D"]);

/**
 * Volets d'un jeu de données de saison (décision DD10 du 27 déc. 2026) :
 * « saison » = tier list endgame saisonnière ; « histoire » = builds de
 * montée 1→70 pour les joueurs hors saison (campagne, royaume Éternel).
 * Un build ou une ligne de grille SANS champ `volet` appartient au volet
 * « saison » — les données antérieures restent valides telles quelles.
 */
const VOLETS = Object.freeze(["saison", "histoire"]);

/** Volet effectif d'un build ou d'une ligne de grille. */
function voletEffectif(element) {
  return element.volet === undefined ? "saison" : element.volet;
}

/**
 * Identifiants : kebab-case ASCII strict, pour vivre tels quels dans un
 * nom de fichier, une URL ou une clé JSON — les accents restent dans
 * les champs `nom`.
 */
const ID_VALIDE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** @typedef {{ id: string, nom: string, nomEn: string }} ClasseD4 */
/** @typedef {{ id: string, classe: string, nom: string, nomEn: string }} CompetenceD4 */
/** @typedef {{ id: string, nom: string, nomEn: string }} AffixeD4 */
/**
 * @typedef {{
 *   id: string, classe: string, nom: string, tier: string,
 *   source: string, volet?: string,
 *   competences: Array<{ id: string, tier?: string }>,
 *   affixes: Array<{ id: string, poids: number }>,
 * }} BuildD4
 */
/**
 * @typedef {{
 *   format: number, jeu: string, versionDonnees: number,
 *   saison: { numero: number, nom: string, debut: string,
 *             courante: boolean, reduite: boolean },
 *   classes: ClasseD4[], competences: CompetenceD4[],
 *   affixes: AffixeD4[], builds: BuildD4[],
 *   tiersCompetences: Array<{ classe: string, competence: string, tier: string, volet?: string }>,
 * }} SaisonD4
 */

function estTexte(valeur) {
  return typeof valeur === "string" && valeur.trim() !== "";
}

function estEntierPositif(valeur) {
  return Number.isInteger(valeur) && valeur > 0;
}

function estTableau(valeur) {
  return Array.isArray(valeur);
}

/**
 * Vérifie un lot d'éléments à identifiant : id kebab-case et unique.
 * Renvoie l'ensemble des ids vus, pour les contrôles croisés.
 */
function verifierIds(elements, etiquette, erreurs) {
  const vus = new Set();
  for (const element of elements) {
    if (!element || typeof element !== "object" || !estTexte(element.id)) {
      erreurs.push(`${etiquette} : élément sans id`);
      continue;
    }
    if (!ID_VALIDE.test(element.id)) {
      erreurs.push(`${etiquette} « ${element.id} » : id non kebab-case`);
    }
    if (vus.has(element.id)) {
      erreurs.push(`${etiquette} « ${element.id} » : id en double`);
    }
    vus.add(element.id);
  }
  return vus;
}

/**
 * Valide un jeu de données de saison complet.
 *
 * Renvoie la liste des erreurs, vide si le fichier est sain. Ne lève
 * jamais : c'est `chargerSaison` qui transforme les erreurs en refus.
 *
 * @param {unknown} donnees
 * @returns {string[]}
 */
function validerSaison(donnees) {
  /** @type {string[]} */
  const erreurs = [];
  if (!donnees || typeof donnees !== "object") {
    return ["le document n'est pas un objet JSON"];
  }
  const d = /** @type {Record<string, any>} */ (donnees);

  if (d.format !== VERSION_FORMAT) {
    erreurs.push(`format ${String(d.format)} inconnu (attendu : ${VERSION_FORMAT})`);
  }
  if (d.jeu !== "diablo4") {
    erreurs.push(`jeu « ${String(d.jeu)} » inattendu (attendu : diablo4)`);
  }
  if (!estEntierPositif(d.versionDonnees)) {
    erreurs.push("versionDonnees : entier strictement positif attendu");
  }

  const s = d.saison;
  if (!s || typeof s !== "object") {
    erreurs.push("saison : bloc manquant");
  } else {
    if (!estEntierPositif(s.numero)) erreurs.push("saison.numero : entier strictement positif attendu");
    if (!estTexte(s.nom)) erreurs.push("saison.nom : texte attendu");
    if (!estTexte(s.debut) || !/^\d{4}-\d{2}-\d{2}$/.test(s.debut)) {
      erreurs.push("saison.debut : date AAAA-MM-JJ attendue");
    }
    if (typeof s.courante !== "boolean") erreurs.push("saison.courante : booléen attendu");
    if (typeof s.reduite !== "boolean") erreurs.push("saison.reduite : booléen attendu");
  }

  for (const champ of ["classes", "competences", "affixes", "builds", "tiersCompetences"]) {
    if (!estTableau(d[champ])) {
      erreurs.push(`${champ} : tableau attendu`);
    }
  }
  if (erreurs.length > 0) return erreurs; // structure trop abîmée pour aller plus loin

  if (d.classes.length === 0) erreurs.push("classes : au moins une classe attendue");
  const idsClasses = verifierIds(d.classes, "classe", erreurs);
  for (const classe of d.classes) {
    if (!estTexte(classe.nom) || !estTexte(classe.nomEn)) {
      erreurs.push(`classe « ${String(classe.id)} » : nom et nomEn attendus`);
    }
  }

  const idsCompetences = verifierIds(d.competences, "compétence", erreurs);
  /** Classe de chaque compétence, pour les contrôles croisés des builds. */
  const classeDeCompetence = new Map();
  for (const competence of d.competences) {
    if (!idsClasses.has(competence.classe)) {
      erreurs.push(`compétence « ${String(competence.id)} » : classe « ${String(competence.classe)} » inconnue`);
    }
    if (!estTexte(competence.nom) || !estTexte(competence.nomEn)) {
      erreurs.push(`compétence « ${String(competence.id)} » : nom et nomEn attendus`);
    }
    classeDeCompetence.set(competence.id, competence.classe);
  }

  const idsAffixes = verifierIds(d.affixes, "affixe", erreurs);
  for (const affixe of d.affixes) {
    if (!estTexte(affixe.nom) || !estTexte(affixe.nomEn)) {
      erreurs.push(`affixe « ${String(affixe.id)} » : nom et nomEn attendus`);
    }
  }

  verifierIds(d.builds, "build", erreurs);
  for (const build of d.builds) {
    const ou = `build « ${String(build.id)} »`;
    if (!idsClasses.has(build.classe)) {
      erreurs.push(`${ou} : classe « ${String(build.classe)} » inconnue`);
    }
    if (!estTexte(build.nom)) erreurs.push(`${ou} : nom attendu`);
    if (!TIERS.includes(build.tier)) {
      erreurs.push(`${ou} : tier « ${String(build.tier)} » hors de ${TIERS.join("/")}`);
    }
    if (!estTexte(build.source) || !/^https:\/\//.test(build.source)) {
      erreurs.push(`${ou} : source https attendue (la page publique d'où vient le build)`);
    }
    if (build.volet !== undefined && !VOLETS.includes(build.volet)) {
      erreurs.push(`${ou} : volet « ${String(build.volet)} » hors de ${VOLETS.join("/")}`);
    }
    if (!estTableau(build.competences) || build.competences.length === 0) {
      erreurs.push(`${ou} : au moins une compétence attendue`);
    } else {
      const vues = new Set();
      for (const ref of build.competences) {
        const id = ref && ref.id;
        if (!idsCompetences.has(id)) {
          erreurs.push(`${ou} : compétence « ${String(id)} » inconnue — saison périmée ou saisie fausse`);
        } else if (classeDeCompetence.get(id) !== build.classe) {
          erreurs.push(`${ou} : compétence « ${id} » d'une autre classe`);
        }
        if (vues.has(id)) erreurs.push(`${ou} : compétence « ${String(id)} » en double`);
        vues.add(id);
        if (ref.tier !== undefined && !TIERS.includes(ref.tier)) {
          erreurs.push(`${ou} : tier de compétence « ${String(ref.tier)} » hors de ${TIERS.join("/")}`);
        }
      }
    }
    if (!estTableau(build.affixes)) {
      erreurs.push(`${ou} : tableau d'affixes attendu (vide accepté : la pondération arrive en Phase 4)`);
    } else {
      const vus = new Set();
      for (const ref of build.affixes) {
        const id = ref && ref.id;
        if (!idsAffixes.has(id)) {
          erreurs.push(`${ou} : affixe « ${String(id)} » inconnu — saison périmée ou saisie fausse`);
        }
        if (vus.has(id)) erreurs.push(`${ou} : affixe « ${String(id)} » en double`);
        vus.add(id);
        if (typeof ref.poids !== "number" || !Number.isFinite(ref.poids) || ref.poids <= 0) {
          erreurs.push(`${ou} : poids d'affixe strictement positif attendu`);
        }
      }
    }
  }

  const couplesVus = new Set();
  for (const ligne of d.tiersCompetences) {
    const ou = `grille « ${String(ligne && ligne.classe)}/${String(ligne && ligne.competence)} »`;
    if (!idsClasses.has(ligne.classe)) erreurs.push(`${ou} : classe inconnue`);
    if (!idsCompetences.has(ligne.competence)) {
      erreurs.push(`${ou} : compétence inconnue — saison périmée ou saisie fausse`);
    } else if (classeDeCompetence.get(ligne.competence) !== ligne.classe) {
      erreurs.push(`${ou} : la compétence appartient à une autre classe`);
    }
    if (!TIERS.includes(ligne.tier)) erreurs.push(`${ou} : tier hors de ${TIERS.join("/")}`);
    if (ligne.volet !== undefined && !VOLETS.includes(ligne.volet)) {
      erreurs.push(`${ou} : volet « ${String(ligne.volet)} » hors de ${VOLETS.join("/")}`);
    }
    const couple = `${ligne.classe}\u0000${ligne.competence}\u0000${voletEffectif(ligne)}`;
    if (couplesVus.has(couple)) erreurs.push(`${ou} : ligne en double`);
    couplesVus.add(couple);
  }

  return erreurs;
}

/**
 * Charge et valide un fichier de saison. Refus en bloc si invalide :
 * l'erreur porte la liste complète, pour corriger la saisie d'un coup.
 *
 * @param {string} chemin
 * @returns {SaisonD4}
 */
function chargerSaison(chemin) {
  let brut;
  try {
    brut = fs.readFileSync(chemin, "utf8");
  } catch (erreur) {
    throw new Error(`saison illisible (${chemin}) : ${erreur.message}`);
  }
  let donnees;
  try {
    donnees = JSON.parse(brut);
  } catch (erreur) {
    throw new Error(`saison illisible (${chemin}) : JSON invalide — ${erreur.message}`);
  }
  const erreurs = validerSaison(donnees);
  if (erreurs.length > 0) {
    throw new Error(`saison refusée (${chemin}) :\n- ${erreurs.join("\n- ")}`);
  }
  return /** @type {SaisonD4} */ (donnees);
}

module.exports = { VERSION_FORMAT, TIERS, VOLETS, voletEffectif, validerSaison, chargerSaison };
