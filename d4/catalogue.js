// Diablo 4 — Phase 2 : le catalogue que l'application sert à la page.
//
// Le catalogue est LA saison courante de `d4/donnees/` (une seule par
// construction, le test de péremption y veille). Fail closed : un
// dossier vide, deux saisons courantes ou un fichier invalide rendent
// un motif, jamais des données douteuses.

"use strict";

const fs = require("fs");
const path = require("path");

const { chargerSaison } = require("./saison");

/** Dossier des saisons embarquées, à côté de ce module. */
const DOSSIER_DONNEES = path.join(__dirname, "donnees");

/**
 * Charge la saison courante du dossier.
 *
 * @param {string} [dossier] remplaçable en test
 * @returns {{ ok: true, saison: import("./saison").SaisonD4 }
 *   | { ok: false, motif: "aucune-saison" | "saison-illisible" | "plusieurs-courantes", detail?: string }}
 */
function chargerCatalogue(dossier = DOSSIER_DONNEES) {
  let fichiers;
  try {
    fichiers = fs
      .readdirSync(dossier)
      .filter((f) => /^saison-\d+\.json$/.test(f))
      .sort();
  } catch {
    return { ok: false, motif: "aucune-saison" };
  }
  const courantes = [];
  for (const fichier of fichiers) {
    let saison;
    try {
      saison = chargerSaison(path.join(dossier, fichier));
    } catch (erreur) {
      return { ok: false, motif: "saison-illisible", detail: erreur.message };
    }
    if (saison.saison.courante) courantes.push(saison);
  }
  if (courantes.length === 0) return { ok: false, motif: "aucune-saison" };
  if (courantes.length > 1) return { ok: false, motif: "plusieurs-courantes" };
  return { ok: true, saison: courantes[0] };
}

/**
 * Lecteur paresseux : la première lecture réussie est gardée pour la
 * vie du processus (les données embarquées ne changent pas en route) ;
 * un échec n'est PAS gardé, pour laisser sa chance à un correctif.
 *
 * @param {string} [dossier]
 * @returns {() => ReturnType<typeof chargerCatalogue>}
 */
function creerLecteurCatalogue(dossier = DOSSIER_DONNEES) {
  /** @type {ReturnType<typeof chargerCatalogue> | null} */
  let reussite = null;
  return () => {
    if (reussite) return reussite;
    const lecture = chargerCatalogue(dossier);
    if (lecture.ok) reussite = lecture;
    return lecture;
  };
}

module.exports = { DOSSIER_DONNEES, chargerCatalogue, creerLecteurCatalogue };
