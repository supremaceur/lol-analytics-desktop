// =====================================================================
// DRAFTELYX — F1 Manager 2024 : pilotage du Race Engineer vocal
// =====================================================================
//
// Le controle vocal est le projet Python « Race Engineer » que
// l'application PILOTE (decision du 27/12/2026) et, depuis la 1.2.56,
// INSTALLE : le zip du projet est embarque (f1m/paquets), deplie dans le
// dossier de donnees, puis un environnement Python (.venv) est cree et
// les dependances posees — il faut Python 3.10+ sur le poste. Ici :
// retenir ou est le projet (fichier JSON, ecriture atomique), le lancer
// (`python -u -m race_engineer`, via le .venv quand il existe),
// l'arreter, et relayer son etat — la sortie console et le journal de
// session (logs/session_*.log) que le projet ecrit lui-meme.
//
// La page ne recoit NI chemin NI pid : l'etat, le nom du dossier du
// projet, les dernieres lignes. Le chemin n'entre que par l'utilisateur
// (champ de la page) ou par l'installation, et reste dans le fichier
// local. Le zip est copie hors asar avant `tar` (un processus externe ne
// lit pas dans l'archive de l'application).

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { ecrireJson, lireJsonDetaille } = require("../wot/fichier-json");

const FICHIER_REGLAGES = "f1m-vocal.json";
const LIGNES_MAX = 30;
/** Le projet embarque dans l'application, pret a etre deplie. */
const PAQUET_PROJET = path.join(__dirname, "paquets", "race-engineer.zip");

/**
 * Le bsdtar de Windows (System32), qui ouvre les .zip et accepte les
 * chemins C:\ — un `tar` du PATH (GNU tar de Git) y lirait un hote reseau.
 */
function cheminTar() {
  const systeme = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  try {
    if (fs.statSync(systeme).isFile()) return systeme;
  } catch {
    // Windows sans bsdtar (anterieur a 10 1803) : tenter le PATH
  }
  return "tar";
}

/** Le Python du projet : son .venv quand il existe, sinon celui du poste. */
function pythonDu(projet) {
  const venv = path.join(projet, ".venv", "Scripts", "python.exe");
  try {
    if (fs.statSync(venv).isFile()) return venv;
  } catch {
    // pas de .venv : projet pointe a la main sur un poste de dev
  }
  return "python";
}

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
  /** null, {etape: "depliage"|"venv"|"dependances"} ou {etape:"echec", motif}. */
  let installation = null;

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
      installation,
      installable: fs.existsSync(PAQUET_PROJET),
      sortie: [...sortie],
      journal: projet && processus ? lireJournal(projet) : [],
    };
  }

  /** Lance une commande et relaie sa sortie ; resout avec le code de fin. */
  function executer(commande, args) {
    return new Promise((resoudre) => {
      let enfant;
      try {
        enfant = lancerProcessus(commande, args, {
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch {
        return resoudre(-1);
      }
      enfant.stdout?.on("data", pousser);
      enfant.stderr?.on("data", pousser);
      enfant.on("error", () => resoudre(-1));
      enfant.on("exit", (code) => resoudre(code ?? -1));
    });
  }

  /** Comme executer, mais capture la sortie au lieu de la relayer. */
  function executerCapture(commande, args) {
    return new Promise((resoudre) => {
      let enfant;
      let texte = "";
      try {
        enfant = lancerProcessus(commande, args, {
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch {
        return resoudre({ code: -1, texte });
      }
      const garder = (morceau) => {
        texte += String(morceau);
      };
      enfant.stdout?.on("data", garder);
      enfant.stderr?.on("data", garder);
      enfant.on("error", () => resoudre({ code: -1, texte }));
      enfant.on("exit", (code) => resoudre({ code: code ?? -1, texte }));
    });
  }

  /**
   * Un Python 3.10-3.13 du poste : la pile vocale (onnxruntime,
   * ctranslate2) n'a pas de roues pour plus recent — un 3.15 du PATH a
   * fait echouer pip chez le proprietaire (27/12/2026). Le lanceur `py`
   * est interroge version par version, puis `python` en dernier recours,
   * verifie. Rend {commande, prefixe} ou null.
   */
  async function trouverPython() {
    const candidats = [
      ["py", ["-3.12"]],
      ["py", ["-3.13"]],
      ["py", ["-3.11"]],
      ["py", ["-3.10"]],
      ["python", []],
    ];
    let vuUnPython = false;
    for (const [commande, prefixe] of candidats) {
      const r = await executerCapture(commande, [...prefixe, "--version"]);
      if (r.code !== 0) continue;
      const version = /Python (\d+)\.(\d+)/.exec(r.texte);
      if (!version) continue;
      vuUnPython = true;
      const mineure = Number(version[2]);
      if (Number(version[1]) === 3 && mineure >= 10 && mineure <= 13) {
        pousser(`Python retenu : ${r.texte.trim()} (${[commande, ...prefixe].join(" ")})`);
        return { commande, prefixe };
      }
      pousser(`${r.texte.trim()} ignore (il faut 3.10-3.13).`);
    }
    return { absent: !vuUnPython };
  }

  async function travailInstallation() {
    const dossierVocal = path.join(dossierDonnees, "f1m-vocal");
    const projet = path.join(dossierVocal, "projet");
    const zipReel = path.join(dossierVocal, "race-engineer.zip");
    try {
      fs.rmSync(projet, { recursive: true, force: true });
      fs.mkdirSync(projet, { recursive: true });
      fs.copyFileSync(PAQUET_PROJET, zipReel);
      pousser("[1/3] Depliage du projet...");
      if ((await executer(cheminTar(), ["-xf", zipReel, "-C", projet])) !== 0) throw new Error("depliage");
      if (!estLeProjet(projet)) throw new Error("depliage");

      installation = { etape: "venv" };
      pousser("[2/3] Environnement Python (.venv)... Python 3.10-3.13 requis sur le poste.");
      const trouve = await trouverPython();
      if (!trouve.commande) {
        throw new Error(trouve.absent ? "python-introuvable" : "python-version");
      }
      const codeVenv = await executer(trouve.commande, [
        ...trouve.prefixe, "-m", "venv", path.join(projet, ".venv"),
      ]);
      if (codeVenv !== 0) throw new Error("python-introuvable");

      installation = { etape: "dependances" };
      pousser("[3/3] Dependances (faster-whisper, onnxruntime...) : quelques minutes.");
      const python = path.join(projet, ".venv", "Scripts", "python.exe");
      const codePip = await executer(python, [
        "-m", "pip", "install", "--no-input", "--disable-pip-version-check",
        "-r", path.join(projet, "requirements.txt"),
      ]);
      if (codePip !== 0) throw new Error("dependances");

      const regle = regler(projet);
      if (!regle.ok) throw new Error("reglage");
      pousser("Installation terminee. Tu peux lancer le Race Engineer.");
      journal("[f1m-vocal] projet installe");
      installation = null;
    } catch (erreur) {
      const motif = ["python-introuvable", "python-version"].includes(erreur?.message)
        ? erreur.message
        : "installation-echouee";
      pousser("Echec de l'installation.");
      journal(`[f1m-vocal] installation echouee (${motif})`);
      installation = { etape: "echec", motif };
    } finally {
      fs.rmSync(zipReel, { force: true });
    }
  }

  /** Deplie le projet embarque et prepare son environnement, en tache de fond. */
  function installer() {
    if (processus) return { ok: false, motif: "deja-lance" };
    if (installation && installation.etape !== "echec") return { ok: false, motif: "installation-en-cours" };
    if (!fs.existsSync(PAQUET_PROJET)) return { ok: false, motif: "paquet-absent" };
    installation = { etape: "depliage" };
    sortie = [];
    finMotif = null;
    travailInstallation();
    return { ok: true };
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
    if (installation && installation.etape !== "echec") return { ok: false, motif: "installation-en-cours" };
    const projet = cheminProjet();
    if (!projet || !estLeProjet(projet)) return { ok: false, motif: "projet-introuvable" };
    let enfant;
    try {
      enfant = lancerProcessus(pythonDu(projet), ["-u", "-m", "race_engineer"], {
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

  return { photographier, regler, lancer, arreter, installer };
}

module.exports = { creerPiloteVocal, estLeProjet, lireJournal, pythonDu, PAQUET_PROJET };
