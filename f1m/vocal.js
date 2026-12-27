// =====================================================================
// DRAFTELYX — F1 Manager 2024 : pilotage du Race Engineer vocal
// =====================================================================
//
// Le controle vocal est le projet Python « Race Engineer » installe sur
// le poste (decision du proprietaire du 27/12/2026 : l'application le
// PILOTE, elle ne l'embarque pas). Ici : retenir ou est le projet
// (fichier JSON du dossier de donnees, ecriture atomique), le lancer
// (`python -u -m race_engineer`), l'arreter, et relayer son etat — la
// sortie console et le journal de session (logs/session_*.log) que le
// projet ecrit lui-meme.
//
// La page ne recoit NI chemin NI pid : l'etat, le nom du dossier du
// projet, les dernieres lignes. Le chemin n'entre que par l'utilisateur
// (champ de la page), est verifie ici, et reste dans le fichier local.

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { ecrireJson, lireJsonDetaille } = require("../wot/fichier-json");

const FICHIER_REGLAGES = "f1m-vocal.json";
const LIGNES_MAX = 30;

/** Un dossier est le projet s'il porte le module et sa configuration. */
function estLeProjet(dossier) {
  try {
    return (
      fs.statSync(path.join(dossier, "race_engineer", "__main__.py")).isFile() &&
      fs.statSync(path.join(dossier, "config.toml")).isFile()
    );
  } catch {
    return false;
  }
}

/** Dernieres lignes du journal de session le plus recent, deja parsees. */
function lireJournal(dossierProjet) {
  const dossier = path.join(dossierProjet, "logs");
  let recent = null;
  try {
    for (const nom of fs.readdirSync(dossier)) {
      if (!/^session_\d{8}_\d{6}\.log$/.test(nom)) continue;
      if (!recent || nom > recent) recent = nom;
    }
  } catch {
    return [];
  }
  if (!recent) return [];
  let texte;
  try {
    const chemin = path.join(dossier, recent);
    const taille = fs.statSync(chemin).size;
    const morceau = 8192;
    const fd = fs.openSync(chemin, "r");
    try {
      const tampon = Buffer.alloc(Math.min(morceau, taille));
      fs.readSync(fd, tampon, 0, tampon.length, Math.max(0, taille - morceau));
      texte = tampon.toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return [];
  }
  const lignes = [];
  for (const brut of texte.split("\n")) {
    const lu = brut.match(/^(\d{2}:\d{2}:\d{2})\.\d{3} \| (\w+)\s*\| (.*)$/);
    if (lu) lignes.push({ heure: lu[1], type: lu[2], texte: lu[3].slice(0, 300) });
  }
  return lignes.slice(-LIGNES_MAX);
}

/**
 * Pilote du Race Engineer : un seul processus a la fois, etat relayable.
 *
 * @param {object} contexte
 * @param {string} contexte.dossierDonnees dossier de donnees de l'application
 * @param {(message: string) => void} contexte.journal
 * @param {typeof spawn} [contexte.lancerProcessus] remplacable en test
 */
function creerPiloteVocal({ dossierDonnees, journal, lancerProcessus = spawn }) {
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
      journal: projet && processus ? lireJournal(projet) : [],
    };
  }

  function regler(chemin) {
    if (typeof chemin !== "string" || chemin.length > 500) {
      return { ok: false, motif: "valeur-invalide" };
    }
    if (!estLeProjet(chemin)) return { ok: false, motif: "projet-introuvable" };
    try {
      ecrireJson(cheminReglages, { projet: chemin });
    } catch {
      return { ok: false, motif: "ecriture-impossible" };
    }
    journal("[f1m-vocal] projet regle");
    return { ok: true };
  }

  function lancer() {
    if (processus) return { ok: false, motif: "deja-lance" };
    const projet = cheminProjet();
    if (!projet || !estLeProjet(projet)) return { ok: false, motif: "projet-introuvable" };
    let enfant;
    try {
      enfant = lancerProcessus("python", ["-u", "-m", "race_engineer"], {
        cwd: projet,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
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
      journal(`[f1m-vocal] processus termine (code ${code})`);
    });
    journal("[f1m-vocal] Race Engineer lance");
    return { ok: true };
  }

  function arreter() {
    if (!processus) return { ok: false, motif: "deja-arrete" };
    try {
      processus.kill();
    } catch {
      // deja mort : l'evenement exit fera le menage
    }
    journal("[f1m-vocal] arret demande");
    return { ok: true };
  }

  return { photographier, regler, lancer, arreter };
}

module.exports = { creerPiloteVocal, estLeProjet, lireJournal };
