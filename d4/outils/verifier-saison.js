// Diablo 4 — lot 2 de la Phase 1 : vérification d'un fichier de saison.
//
// Usage : node d4/outils/verifier-saison.js [chemins...]
// Sans argument : vérifie tous les `d4/donnees/saison-*.json`.
//
// L'outil rejoue la validation de `d4/saison.js` (fail closed) et, si le
// fichier est sain, imprime un rapport de couverture : builds et lignes
// de grille par classe, pour voir d'un coup d'œil ce qui manque à la
// saisie. Code de sortie 1 à la moindre erreur.

"use strict";

const fs = require("fs");
const path = require("path");

const { validerSaison, voletEffectif } = require("../saison");

/**
 * Rapport de couverture d'une saison DÉJÀ validée.
 *
 * @param {import("../saison").SaisonD4} saison
 * @returns {{ lignes: string[], manques: string[] }}
 */
function rapporterSaison(saison) {
  const lignes = [];
  const manques = [];
  lignes.push(
    `Saison ${saison.saison.numero} — « ${saison.saison.nom} » ` +
      `(${saison.saison.courante ? "courante" : "passée"}${saison.saison.reduite ? ", jeu réduit" : ""}, ` +
      `données v${saison.versionDonnees})`
  );
  for (const classe of saison.classes) {
    const builds = saison.builds.filter(
      (b) => b.classe === classe.id && voletEffectif(b) === "saison"
    );
    const histoire = saison.builds.filter(
      (b) => b.classe === classe.id && voletEffectif(b) === "histoire"
    );
    const grille = saison.tiersCompetences.filter(
      (t) => t.classe === classe.id && voletEffectif(t) === "saison"
    );
    const grilleHistoire = saison.tiersCompetences.filter(
      (t) => t.classe === classe.id && voletEffectif(t) === "histoire"
    );
    const competences = saison.competences.filter((c) => c.classe === classe.id);
    lignes.push(
      `  ${classe.nom} : ${builds.length} build(s) [${builds.map((b) => b.tier).join(" ") || "—"}], ` +
        `${competences.length} compétence(s), grille ${grille.length}/${competences.length}` +
        (histoire.length > 0
          ? ` ; histoire : ${histoire.length} build(s) [${histoire.map((b) => b.tier).join(" ")}], ` +
            `grille ${grilleHistoire.length}`
          : "")
    );
    if (builds.length === 0) manques.push(`${classe.nom} : aucun build`);
    if (competences.length === 0) manques.push(`${classe.nom} : aucune compétence`);
    if (grille.length < competences.length) {
      manques.push(`${classe.nom} : grille incomplète (${grille.length}/${competences.length})`);
    }
  }
  return { lignes, manques };
}

/**
 * Vérifie un fichier ; renvoie vrai s'il est sain. Tout passe par
 * `sortie` pour rester testable sans capturer la console.
 *
 * @param {string} chemin
 * @param {(ligne: string) => void} sortie
 */
function verifierFichier(chemin, sortie) {
  let donnees;
  try {
    donnees = JSON.parse(fs.readFileSync(chemin, "utf8"));
  } catch (erreur) {
    sortie(`✖ ${chemin} : illisible — ${erreur.message}`);
    return false;
  }
  const erreurs = validerSaison(donnees);
  if (erreurs.length > 0) {
    sortie(`✖ ${chemin} : ${erreurs.length} erreur(s)`);
    for (const e of erreurs) sortie(`  - ${e}`);
    return false;
  }
  const { lignes, manques } = rapporterSaison(donnees);
  sortie(`✔ ${chemin}`);
  for (const l of lignes) sortie(l);
  for (const m of manques) sortie(`  ⚠ à saisir : ${m}`);
  return true;
}

function principal() {
  const dossierDonnees = path.join(__dirname, "..", "donnees");
  let chemins = process.argv.slice(2);
  if (chemins.length === 0) {
    chemins = fs.existsSync(dossierDonnees)
      ? fs
          .readdirSync(dossierDonnees)
          .filter((f) => /^saison-\d+\.json$/.test(f))
          .map((f) => path.join(dossierDonnees, f))
      : [];
    if (chemins.length === 0) {
      console.log("Aucun fichier de saison dans d4/donnees/ et aucun chemin fourni.");
      process.exitCode = 1;
      return;
    }
  }
  let sain = true;
  for (const chemin of chemins) {
    if (!verifierFichier(chemin, (l) => console.log(l))) sain = false;
  }
  if (!sain) process.exitCode = 1;
}

if (require.main === module) principal();

module.exports = { rapporterSaison, verifierFichier };
