// =====================================================================
// DRAFTELYX — World of Warships : lancer le guetteur, et etre ouvert par lui
// =====================================================================
//
// Meme principe que World of Tanks (`wot/lancement.js`) : le guetteur est
// l'executable de l'application en mode Node, sans Chromium. Windows ne
// peut pas poser de variable d'environnement au demarrage : il lance
// l'application avec `--agent-wows`, qui lance le guetteur et se ferme.
//
// Fonctions pures, sauf `relayerGuetteur` et `lancerGuetteur`.

const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const path = require("node:path");

const { lireJsonDetaille } = require("../wot/fichier-json");
const { DRAPEAU_JEU_SECONDAIRE, environnement } = require("../wot/lancement");

const DRAPEAU_GUETTEUR = "--agent-wows";
const DRAPEAU_SECTION = "--wows";
const FICHIER_REGLAGES = "wows-reglages.json";
const FICHIER_JOURNAL = "wows-agent.log";
/** Distinct de l'entree de World of Tanks, qui porte le nom de l'application. */
const NOM_DEMARRAGE = "DRAFTELYX World of Warships";

/** @param {string[]} argv */
function lireDrapeauxWows(argv) {
  return { section: argv.includes(DRAPEAU_SECTION), jeuSurEcranSecondaire: argv.includes(DRAPEAU_JEU_SECONDAIRE) };
}

/**
 * Canaux nommes de Windows, propres au dossier de donnees. `guetteur` sert
 * de verrou d'instance unique ; `application` dit au guetteur qu'elle est
 * deja ouverte. Rien n'y est ecrit ni lu.
 */
function canaux(dossierDonnees) {
  const empreinte = crypto.createHash("sha256").update(dossierDonnees.toLowerCase()).digest("hex").slice(0, 16);
  return {
    guetteur: `\\\\.\\pipe\\draftelyx-wows-agent-${empreinte}`,
    application: `\\\\.\\pipe\\draftelyx-application-${empreinte}`,
  };
}

/** @param {{ executable: string, dossierApplication: string | null, ecranDuJeu: string | null }} contexte */
function commandeApplication({ executable, dossierApplication, ecranDuJeu }) {
  const args = dossierApplication ? [dossierApplication] : [];
  args.push(DRAPEAU_SECTION);
  if (ecranDuJeu === "secondaire") args.push(DRAPEAU_JEU_SECONDAIRE);
  return { commande: executable, arguments: args };
}

/** Entree de demarrage de la session Windows ; la meme forme la pose et la retire. */
function demarrageWindows({ active, executable, dossierApplication }) {
  return {
    openAtLogin: active,
    path: executable,
    // Windows recopie ces arguments tels quels : un chemin doit etre entre guillemets.
    args: dossierApplication ? [`"${dossierApplication}"`, DRAPEAU_GUETTEUR] : [DRAPEAU_GUETTEUR],
    // Une copie lancee depuis les sources ne remplace pas celle de l'application installee.
    name: dossierApplication ? `${NOM_DEMARRAGE} (sources)` : NOM_DEMARRAGE,
  };
}

/** Un guetteur deja present garde sa place : le second se retire de lui-meme. */
function lancerGuetteur(app, journal) {
  const code = app.getAppPath();
  const args = [path.join(code, "wows", "agent.js"), `--donnees=${app.getPath("userData")}`];
  if (!app.isPackaged) args.push(`--application=${code}`);
  try {
    const enfant = spawn(process.execPath, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: environnement(process.env, true),
    });
    enfant.on("error", (erreur) => journal(`wows: guetteur non lance (${erreur.code || "erreur"})`));
    enfant.unref();
  } catch (erreur) {
    journal(`wows: guetteur non lance (${erreur?.code || "erreur"})`);
  }
}

/**
 * A appeler AVANT le verrou d'instance unique, comme `relayerAgent`.
 * @param {import('electron').App} app
 * @returns {boolean} `true` si ce processus n'etait qu'un relais
 */
function relayerGuetteur(app) {
  if (!process.argv.includes(DRAPEAU_GUETTEUR)) return false;
  const lecture = lireJsonDetaille(path.join(app.getPath("userData"), FICHIER_REGLAGES));
  // Illisible a cet instant : le guetteur relira et s'arretera de lui-meme.
  if (lecture.etat === "illisible" || (lecture.etat === "lu" && lecture.valeur?.ouvrirAvecLeJeu === true)) {
    lancerGuetteur(app, () => {});
  }
  app.exit(0);
  return true;
}

module.exports = {
  DRAPEAU_GUETTEUR,
  DRAPEAU_SECTION,
  FICHIER_JOURNAL,
  FICHIER_REGLAGES,
  canaux,
  commandeApplication,
  demarrageWindows,
  lancerGuetteur,
  lireDrapeauxWows,
  relayerGuetteur,
};
