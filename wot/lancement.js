// =====================================================================
// DRAFTELYX — World of Tanks : comment l'agent et l'application se lancent
// =====================================================================
//
// L'agent est le MEME executable que l'application, lance en mode Node
// (`ELECTRON_RUN_AS_NODE=1`) : aucun Chromium, un seul processus,
// environ 37 Mo mesures le 9 decembre 2026, contre 187 Mo pour
// l'application sans fenetre. Rien de plus a installer ni a signer, et
// la mise a jour de l'application met l'agent a jour.
//
// ⚠️ UNE ENTREE DE DEMARRAGE WINDOWS NE PEUT PAS POSER DE VARIABLE
// D'ENVIRONNEMENT. Elle lance donc l'application avec `--agent-wot` ;
// celle-ci relance aussitot son executable en mode Node, puis se ferme
// sans avoir ouvert de fenetre.
//
// Ce fichier ne contient que des fonctions pures : il decrit les
// commandes, il n'en lance aucune.

const path = require("node:path");

/** Drapeaux de ligne de commande. */
const DRAPEAU_AGENT = "--agent-wot";
const DRAPEAU_SECTION_WOT = "--wot";
const DRAPEAU_REDUITE = "--reduite";
/** Pose par l'agent quand il a vu le jeu ailleurs que sur l'ecran principal. */
const DRAPEAU_JEU_SECONDAIRE = "--jeu-ecran-secondaire";

/** Nom des fichiers du compagnon dans le dossier de donnees. */
const FICHIERS = Object.freeze({
  reglages: "wot-reglages.json",
  historique: "wot-sessions.json",
  bilans: "wot-bilans.json",
  journal: "wot-agent.log",
});

/**
 * @param {string[]} argv
 * @returns {{ agent: boolean, sectionWot: boolean, reduite: boolean, jeuSurEcranSecondaire: boolean }}
 */
function lireDrapeaux(argv) {
  const arguments_ = Array.isArray(argv) ? argv : [];
  return {
    agent: arguments_.includes(DRAPEAU_AGENT),
    sectionWot: arguments_.includes(DRAPEAU_SECTION_WOT),
    reduite: arguments_.includes(DRAPEAU_REDUITE),
    jeuSurEcranSecondaire: arguments_.includes(DRAPEAU_JEU_SECONDAIRE),
  };
}

/**
 * L'environnement d'un processus enfant, avec ou sans le mode Node.
 *
 * ⚠️ L'application lancee PAR l'agent doit perdre la variable, sinon
 * elle demarrerait elle aussi en mode Node et n'ouvrirait jamais de
 * fenetre.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {boolean} modeNode
 * @returns {NodeJS.ProcessEnv} un nouvel objet
 */
function environnement(env, modeNode) {
  const { ELECTRON_RUN_AS_NODE: _retire, ...reste } = env;
  return modeNode ? { ...reste, ELECTRON_RUN_AS_NODE: "1" } : reste;
}

/**
 * Commande qui demarre l'agent.
 *
 * @param {object} contexte
 * @param {string} contexte.executable `process.execPath`
 * @param {string} contexte.dossierCode dossier (ou archive) qui contient `wot/agent.js`
 * @param {string} contexte.dossierDonnees dossier de donnees de l'application
 * @param {boolean} contexte.empaquetee
 * @returns {{ commande: string, arguments: string[] }}
 */
function commandeAgent({ executable, dossierCode, dossierDonnees, empaquetee }) {
  const args = [path.join(dossierCode, "wot", "agent.js"), `--donnees=${dossierDonnees}`];
  // Hors empaquetage, l'executable est `electron.exe` : il lui faut le
  // dossier de l'application pour savoir quoi ouvrir.
  if (!empaquetee) args.push(`--application=${dossierCode}`);
  return { commande: executable, arguments: args };
}

/**
 * Commande qui ouvre l'application sur la section World of Tanks.
 *
 * @param {object} contexte
 * @param {string} contexte.executable
 * @param {string | null} contexte.dossierApplication `null` une fois empaquetee
 * @param {boolean} contexte.reduite
 * @param {"principal" | "secondaire" | null} [contexte.ecranDuJeu] `null` : inconnu
 * @returns {{ commande: string, arguments: string[] }}
 */
function commandeApplication({ executable, dossierApplication, reduite, ecranDuJeu = null }) {
  const args = dossierApplication ? [dossierApplication] : [];
  args.push(DRAPEAU_SECTION_WOT);
  if (reduite) args.push(DRAPEAU_REDUITE);
  if (ecranDuJeu === "secondaire") args.push(DRAPEAU_JEU_SECONDAIRE);
  return { commande: executable, arguments: args };
}

/**
 * Ce qu'il faut inscrire au demarrage de la session Windows.
 *
 * L'inscription n'a lieu que si les DEUX reglages sont actifs : la
 * surveillance, et le demarrage avec Windows. Couper la surveillance
 * retire donc aussi l'entree de demarrage.
 *
 * @param {object} contexte
 * @param {{ surveillance: boolean, agentAuDemarrage: boolean }} contexte.reglages
 * @param {string} contexte.executable
 * @param {string | null} contexte.dossierApplication `null` une fois empaquetee
 * @returns {{ openAtLogin: boolean, path: string, args: string[] }}
 */
function demarrageWindows({ reglages, executable, dossierApplication }) {
  // Windows recopie ces arguments tels quels dans la commande de
  // demarrage : un chemin doit y etre entre guillemets.
  const args = dossierApplication ? [`"${dossierApplication}"`, DRAPEAU_AGENT] : [DRAPEAU_AGENT];
  return {
    openAtLogin: reglages.surveillance === true && reglages.agentAuDemarrage === true,
    path: executable,
    args,
  };
}

module.exports = {
  DRAPEAU_AGENT,
  DRAPEAU_JEU_SECONDAIRE,
  DRAPEAU_REDUITE,
  DRAPEAU_SECTION_WOT,
  FICHIERS,
  commandeAgent,
  commandeApplication,
  demarrageWindows,
  environnement,
  lireDrapeaux,
};
