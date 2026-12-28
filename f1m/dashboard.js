// =====================================================================
// DRAFTELYX — F1 Manager 2024 : pilotage du dashboard temps réel
// =====================================================================
//
// Le dashboard est le serveur local du projet Race Engineer
// (`python -m race_engineer.dashboard`, port 8123) que la page
// /f1m/dashboard du site encadre en iframe. Jusqu'à la 1.2.62 personne
// ne le lançait sur le poste : la page affichait « ne répond pas » et
// une commande à taper à la main (constat du propriétaire, 28/12/2026).
// Ici : le lancer et l'arrêter, avec le MÊME projet que le vocal
// (réglage f1m-vocal.json, posé par l'installation ou la page vocal) et
// le même .venv. Un seul processus à la fois ; la page ne reçoit ni
// chemin ni pid.
//
// Le lancement automatique (ouverture de la page /f1m/dashboard) vit
// dans pont.js : ce module ne connaît que le processus.

const path = require("node:path");
const { spawn } = require("node:child_process");
const { lireJsonDetaille } = require("../wot/fichier-json");
const { estLeProjet, pythonDu } = require("./vocal");

const FICHIER_REGLAGES = "f1m-vocal.json"; // un seul projet pour vocal ET dashboard
const LIGNES_MAX = 30;

/**
 * Pilote du dashboard : un seul processus à la fois, état relayable.
 *
 * @param {object} contexte
 * @param {string} contexte.dossierDonnees dossier de données de l'application
 * @param {(message: string) => void} contexte.journal
 * @param {typeof spawn} [contexte.lancerProcessus] remplaçable en test
 */
function creerPiloteDashboard({ dossierDonnees, journal, lancerProcessus = spawn }) {
  const cheminReglages = path.join(dossierDonnees, FICHIER_REGLAGES);
  let processus = null;
  let depuis = null;
  let sortie = [];
  let finMotif = null;

  function cheminProjet() {
    const lu = lireJsonDetaille(cheminReglages);
    const chemin = lu.etat === "lu" ? lu.valeur?.projet : null;
    return typeof chemin === "string" && chemin ? chemin : null;
  }

  function pousser(ligne) {
    for (const l of String(ligne).split("\n")) {
      const nette = l.trimEnd();
      if (nette) sortie.push(nette.slice(0, 300));
    }
    if (sortie.length > LIGNES_MAX) sortie = sortie.slice(-LIGNES_MAX);
  }

  function photographier() {
    const projet = cheminProjet();
    return {
      projet: !projet ? "non-regle" : estLeProjet(projet) ? "present" : "introuvable",
      nomProjet: projet ? path.basename(projet) : null,
      etat: processus ? "lance" : "arrete",
      depuis,
      finMotif,
      sortie: [...sortie],
    };
  }

  function lancer() {
    if (processus) return { ok: false, motif: "deja-lance" };
    const projet = cheminProjet();
    if (!projet || !estLeProjet(projet)) return { ok: false, motif: "projet-introuvable" };
    let enfant;
    try {
      enfant = lancerProcessus(pythonDu(projet), ["-u", "-m", "race_engineer.dashboard"], {
        cwd: projet,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        // Les zips <= 1.2.62 n'ont pas le reconfigure UTF-8 dans
        // dashboard/__main__.py : sans ceci, un stdout pipe en cp1252
        // plante le serveur sur « vue complète » dès la première ligne.
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      });
    } catch {
      return { ok: false, motif: "python-introuvable" };
    }
    processus = enfant;
    depuis = new Date().toISOString();
    sortie = [];
    finMotif = null;
    enfant.stdout?.on("data", pousser);
    enfant.stderr?.on("data", pousser);
    enfant.on("error", () => {
      if (processus === enfant) {
        processus = null;
        depuis = null;
        finMotif = "python-introuvable";
      }
    });
    enfant.on("exit", (code) => {
      if (processus === enfant) {
        processus = null;
        depuis = null;
        finMotif = code === 0 || code === null ? null : `fin-code-${code}`;
      }
      journal(`[f1m-dash] processus terminé (code ${code})`);
    });
    journal("[f1m-dash] dashboard lancé");
    return { ok: true };
  }

  function arreter() {
    if (!processus) return { ok: false, motif: "deja-arrete" };
    try {
      processus.kill();
    } catch {
      // déjà mort : l'événement exit fera le ménage
    }
    journal("[f1m-dash] arrêt demandé");
    return { ok: true };
  }

  return { photographier, lancer, arreter };
}

module.exports = { creerPiloteDashboard };
