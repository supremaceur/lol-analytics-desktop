// =====================================================================
// DRAFTELYX — World of Warships : le guetteur qui ouvre l'application
// =====================================================================
//
// Processus Node, sans Electron ni Chromium. Toutes les dix secondes :
//   1. relire le reglage : coupe, il s'arrete de lui-meme ;
//   2. regarder si le jeu tourne, depuis une installation reconnue ;
//   3. quand il vient d'apparaitre et que l'application n'est pas deja
//      ouverte, l'ouvrir.
//
// ⚠️ IL NE FAIT RIEN D'AUTRE : aucun acces au dossier des replays, a la
// memoire du jeu ni au reseau, aucun ordre recu.

const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const { DELAI_CHEMINS_MS, DELAI_ECRAN_MS, DELAI_TASKLIST_MS, POWERSHELL, TASKLIST, executer, lireArguments } = require("../wot/agent");
const { lireJsonDetaille } = require("../wot/fichier-json");
const { creerJournal } = require("../wot/journal");
const { environnement } = require("../wot/lancement");
const { analyserChemins, analyserEcran, argumentsLectureChemins, argumentsLectureEcran, estPid, pidsParPriorite } = require("../wot/processus");
const { creerSurveillance } = require("../wot/surveillance");
const { installationsWows } = require("./installation");
const { FICHIER_JOURNAL, FICHIER_REGLAGES, canaux, commandeApplication } = require("./lancement");

const INTERVALLE_MS = 10_000;
/** Reglage illisible d'affilee : au-dela, le guetteur renonce. */
const LECTURES_MANQUEES_MAX = 6;

/** `WorldOfWarships.exe` (lanceur), `WorldOfWarships64.exe` (jeu). */
const ARGUMENTS_TASKLIST = ["/FI", "IMAGENAME eq WorldOfWarships*", "/FO", "CSV", "/NH"];
const LIGNE = /^"WorldOfWarships(?:32|64)?\.exe","(\d{1,10})"/i;

/** Numeros de processus ; tout ce qui n'a pas la forme attendue est ignore. */
function analyserProcessus(sortie) {
  return String(sortie)
    .split(/\r?\n/)
    .map((ligne) => Number(LIGNE.exec(ligne.trim())?.[1]))
    .filter(estPid);
}

/** L'installation dont vient cet executable, ou `null`. */
function reconnaitre(chemin, installations) {
  const dossier = path.dirname(path.normalize(chemin)).toLowerCase();
  for (const { racine, version } of installations) {
    const base = path.normalize(racine).toLowerCase();
    if (dossier === base) return { role: "lanceur", racine, version, royaume: null };
    if (dossier.startsWith(base + path.sep)) return { role: "jeu", racine, version, royaume: null };
  }
  return null;
}

/** L'application est-elle ouverte ? Elle tient alors son canal. */
function applicationOuverte(canal) {
  return new Promise((rendre) => {
    const essai = net.connect(canal);
    essai.on("connect", () => {
      essai.destroy();
      rendre(true);
    });
    essai.on("error", () => rendre(false));
  });
}

function demarrer(argv) {
  const { donnees, application } = lireArguments(argv);
  if (!donnees) {
    process.exitCode = 2;
    return;
  }
  const journal = creerJournal(path.join(donnees, FICHIER_JOURNAL));
  const noms = canaux(donnees);
  const surveillance = creerSurveillance({
    listerPids: async () => analyserProcessus(await executer(TASKLIST, ARGUMENTS_TASKLIST, DELAI_TASKLIST_MS)),
    lireChemins: async (pids) => {
      const args = argumentsLectureChemins(pids);
      return args ? analyserChemins(await executer(POWERSHELL, args, DELAI_CHEMINS_MS)) : new Map();
    },
    reconnaitre: (chemin) => reconnaitre(chemin, installationsWows()),
    installationsConnues: installationsWows,
    journal,
  });
  let manquees = 0;
  let enCours = false;

  /** `true`, `false`, ou `null` si le fichier n'a pas pu etre lu. */
  const voulu = () => {
    const lecture = lireJsonDetaille(path.join(donnees, FICHIER_REGLAGES));
    if (lecture.etat === "illisible") return null;
    return lecture.etat === "lu" && lecture.valeur?.ouvrirAvecLeJeu === true;
  };
  const arreter = (motif) => {
    journal(`guetteur arrete : ${motif}`);
    process.exit(0);
  };

  async function ouvrir() {
    if (await applicationOuverte(noms.application)) return journal("application deja ouverte");
    // Attend la fenetre du jeu, dix secondes au plus. Le lanceur peut s'etre
    // retire entre-temps : on regarde alors une seconde fois, avec le jeu.
    let ecranDuJeu = null;
    for (let essai = 0; essai < 2 && ecranDuJeu === null; essai++) {
      if (essai > 0) await surveillance.observerUneFois(Date.now());
      const args = argumentsLectureEcran(pidsParPriorite(surveillance.reconnus()));
      if (args) ecranDuJeu = await executer(POWERSHELL, args, DELAI_ECRAN_MS).then(analyserEcran, () => null);
    }
    if (surveillance.etat().phase !== "present") return journal("jeu referme avant l'ouverture");
    // Relu : le joueur a pu ouvrir l'application ou couper le reglage entre-temps.
    if (voulu() === false || (await applicationOuverte(noms.application))) return undefined;
    const { commande, arguments: options } = commandeApplication({
      executable: process.execPath,
      dossierApplication: application,
      ecranDuJeu,
    });
    const enfant = spawn(commande, options, { detached: true, stdio: "ignore", env: environnement(process.env, false) });
    enfant.on("error", (erreur) => journal(`application non ouverte : ${erreur.message}`));
    enfant.unref();
    return journal(`application ouverte, ecran du jeu : ${ecranDuJeu ?? "inconnu"}`);
  }

  async function observer() {
    if (enCours) return;
    enCours = true;
    try {
      const actif = voulu();
      if (actif === false) return arreter("reglage coupe");
      manquees = actif === null ? manquees + 1 : 0;
      if (manquees > LECTURES_MANQUEES_MAX) return arreter("reglage illisible");
      const { evenements } = await surveillance.observerUneFois(Date.now());
      for (const { type, dejaEnCours } of evenements) {
        journal(type);
        // Jeu deja lance quand le guetteur demarre : le joueur vient
        // d'allumer le reglage ou de fermer l'application, il n'attend rien.
        if (type === "jeu-detecte" && !dejaEnCours) await ouvrir();
      }
    } catch (erreur) {
      journal(`observation echouee : ${erreur?.message || erreur}`);
    } finally {
      enCours = false;
    }
    return undefined;
  }

  const verrou = net.createServer((client) => client.destroy());
  verrou.on("error", (erreur) => arreter(erreur.code === "EADDRINUSE" ? "un autre tourne deja" : erreur.message));
  verrou.listen(noms.guetteur, () => {
    journal("guetteur demarre");
    void observer();
    setInterval(() => void observer(), INTERVALLE_MS);
  });
}

if (require.main === module) demarrer(process.argv.slice(2));

module.exports = { ARGUMENTS_TASKLIST, analyserProcessus, applicationOuverte, reconnaitre };
