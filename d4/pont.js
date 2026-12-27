// =====================================================================
// DRAFTELYX — Diablo 4 : branchement dans l'application (Phase 2)
// =====================================================================
//
// Deux canaux, hors jeu uniquement : l'instantané (saison courante
// embarquée + build actif du poste) et le choix du build actif. Chaque
// appel de la page est vérifié : émetteur d'abord, contenu ensuite
// (liste fermée : un build actif doit exister dans la saison servie).
// La page reçoit les données de la saison et l'identifiant du build
// actif — ni chemin, ni pid, rien du poste.
//
// ⚠️ Pas de capture d'écran, pas d'OCR, pas d'overlay ici : Phases 3-4,
// sur décision explicite du propriétaire (ROADMAP du dépôt du site).

"use strict";

const path = require("node:path");

const { origineAutorisee } = require("../wot/decisions");
const { creerLecteurCatalogue } = require("./catalogue");
const { controlerDemande, ecrireReglages, lireReglages } = require("./build-actif");

/** Nom du fichier de réglages Diablo 4, dans le dossier de données. */
const FICHIER_REGLAGES = "d4-reglages.json";

/**
 * @param {object} contexte
 * @param {import('electron').App} contexte.app
 * @param {import('electron').IpcMain} contexte.ipcMain
 * @param {(message: string) => void} contexte.journal
 * @param {(hote: string) => boolean} contexte.estHoteAutorise
 * @param {string} [contexte.dossierDonnees] remplaçable en test (saisons)
 */
function brancherD4({ app, ipcMain, journal, estHoteAutorise, dossierDonnees }) {
  const autorise = (evenement) =>
    origineAutorisee(evenement?.senderFrame?.url, estHoteAutorise, app.isPackaged);
  const lireCatalogue = creerLecteurCatalogue(...(dossierDonnees ? [dossierDonnees] : []));
  const cheminReglages = path.join(app.getPath("userData"), FICHIER_REGLAGES);

  /** Ids de builds de la saison servie — la liste fermée du réglage. */
  function idsConnus(catalogue) {
    return new Set(catalogue.ok ? catalogue.saison.builds.map((b) => b.id) : []);
  }

  function photographier() {
    const catalogue = lireCatalogue();
    if (!catalogue.ok) {
      return { ok: false, motif: catalogue.motif };
    }
    const reglages = lireReglages(cheminReglages, idsConnus(catalogue));
    return { ok: true, saison: catalogue.saison, buildActif: reglages.buildActif };
  }

  ipcMain.handle("rift:d4-obtenir", (evenement) => {
    if (!autorise(evenement)) return null;
    const instantane = photographier();
    if (!instantane.ok) journal(`[d4] catalogue indisponible (${instantane.motif})`);
    return instantane;
  });

  ipcMain.handle("rift:d4-build-actif", (evenement, demande) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const catalogue = lireCatalogue();
    if (!catalogue.ok) return { ok: false, motif: catalogue.motif };
    const controle = controlerDemande(demande?.id, idsConnus(catalogue));
    if (!controle.ok) return controle;
    try {
      ecrireReglages(cheminReglages, { version: 1, buildActif: controle.buildActif });
    } catch {
      return { ok: false, motif: "ecriture-impossible" };
    }
    journal(`[d4] build actif : ${controle.buildActif ?? "aucun"}`);
    return { ok: true, instantane: photographier() };
  });
}

module.exports = { FICHIER_REGLAGES, brancherD4 };
