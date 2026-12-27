// Diablo 4 — lot 2 de la Phase 1 : squelette d'une nouvelle saison.
//
// Usage : node d4/outils/nouvelle-saison.js <numero> <nom> <debut AAAA-MM-JJ>
// Écrit `d4/donnees/saison-<numero>.json` : les sept classes connues,
// aucun build, aucune compétence — la saisie éditoriale part de là
// (processus DD5 : session dédiée + validation du propriétaire).
//
// Refuse d'écraser un fichier existant, et refuse un squelette qui ne
// passerait pas la validation. Marquer l'ancienne saison
// `courante: false` reste un geste de saisie volontaire, pas un
// automatisme : l'outil le rappelle seulement.

"use strict";

const fs = require("fs");
const path = require("path");

const { validerSaison, VERSION_FORMAT } = require("../saison");

/**
 * Les HUIT classes de Diablo 4 (décembre 2026, Saison 16) : les cinq du
 * jeu de base, le Sacresprit (Vessel of Hatred, oct. 2024), puis le
 * Paladin et le Démoniste (Lord of Hatred, avril 2026). Noms français
 * officiels (Blizzard FR : « Sacresprit », « Démoniste », « Sorcière »).
 * L'Amazone, annoncée pour le S1 2027, s'ajoutera À LA SAISIE quand
 * elle existera dans le jeu — pas avant.
 */
const CLASSES = Object.freeze([
  { id: "barbare", nom: "Barbare", nomEn: "Barbarian" },
  { id: "druide", nom: "Druide", nomEn: "Druid" },
  { id: "necromancien", nom: "Nécromancien", nomEn: "Necromancer" },
  { id: "voleur", nom: "Voleur", nomEn: "Rogue" },
  { id: "sorciere", nom: "Sorcière", nomEn: "Sorcerer" },
  { id: "sacresprit", nom: "Sacresprit", nomEn: "Spiritborn" },
  { id: "paladin", nom: "Paladin", nomEn: "Paladin" },
  { id: "demoniste", nom: "Démoniste", nomEn: "Warlock" },
]);

/**
 * Fabrique le squelette d'une saison vide (valide mais sans contenu).
 *
 * @param {number} numero
 * @param {string} nom
 * @param {string} debut AAAA-MM-JJ
 * @returns {import("../saison").SaisonD4}
 */
function squeletteSaison(numero, nom, debut) {
  const saison = {
    format: VERSION_FORMAT,
    jeu: "diablo4",
    versionDonnees: 1,
    saison: { numero, nom, debut, courante: true, reduite: true },
    classes: CLASSES.map((c) => ({ ...c })),
    competences: [],
    affixes: [],
    builds: [],
    tiersCompetences: [],
  };
  const erreurs = validerSaison(saison);
  if (erreurs.length > 0) {
    throw new Error(`squelette invalide :\n- ${erreurs.join("\n- ")}`);
  }
  return saison;
}

function principal() {
  const [numeroBrut, nom, debut] = process.argv.slice(2);
  const numero = Number(numeroBrut);
  if (!Number.isInteger(numero) || !nom || !debut) {
    console.log("Usage : node d4/outils/nouvelle-saison.js <numero> <nom> <debut AAAA-MM-JJ>");
    process.exitCode = 1;
    return;
  }
  const chemin = path.join(__dirname, "..", "donnees", `saison-${numero}.json`);
  if (fs.existsSync(chemin)) {
    console.log(`Refus : ${chemin} existe déjà — la saisie se corrige à la main, pas en régénérant.`);
    process.exitCode = 1;
    return;
  }
  const saison = squeletteSaison(numero, nom, debut);
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  fs.writeFileSync(chemin, `${JSON.stringify(saison, null, 2)}\n`, "utf8");
  console.log(`Écrit : ${chemin}`);
  console.log("Rappel : passer l'ancienne saison à « courante: false » fait partie de la saisie.");
}

if (require.main === module) principal();

module.exports = { CLASSES, squeletteSaison };
