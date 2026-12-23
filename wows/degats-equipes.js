// =====================================================================
// DRAFTELYX — World of Warships : les degats de tous les joueurs, en fin de bataille
// =====================================================================
//
// Demande du proprietaire, 23 decembre 2026 : degats infliges, degats par
// detection et degats potentiels de chaque navire, dans le tableau « Score de
// l'equipe ». Releves du meme jour : le jeu ne donne ces chiffres ni a son
// interface ni aux mods. Seul le REPLAY les porte, dans le paquet de resultats
// que `resultats.js` sait deja ouvrir.
//
// Ici : des qu'un replay termine apparait, en tirer la liste de valeurs de chaque
// joueur et l'ecrire a cote du programme de notre mod (`mod/degats-equipes.py`),
// qui choisit les trois colonnes et les donne a l'ecran. Les positions vivent
// dans le mod : il se met a jour sans nouvel installeur.
//
// ⚠️ DONNEES DE TIERS. Seulement si le mod est pose. Des nombres et le numero de
// compte de chaque joueur (c'est par lui que le jeu designe une ligne), ni
// pseudonyme ni clan ; le fichier reste dans le dossier du jeu, rien n'est envoye.
// ⚠️ SEULE ecriture pendant que le jeu tourne : ce fichier de texte, a nous.

const fs = require("node:fs");
const path = require("node:path");

const { dossierDuClient } = require("./res-mods");
const { lireTousLesJoueurs } = require("./resultats");

/** Pose avec le mod et jamais efface : present des le lancement du jeu. */
const FICHIER_DEGATS = "degats-bataille.txt";
const SANS_DEGATS = "attente\nfin\n";
const DOSSIER_PYTHON = "DraftelyxEquipes";
const INTERVALLE_MS = 2_000;
/** `AAAAMMJJ_HHMMSS_…` : ecarte `temp.wowsreplay`, ecrit pendant la bataille. */
const NOM_REPLAY = /^\d{8}_\d{6}_.{1,180}\.wowsreplay$/i;
/** Un replay plus vieux ne concerne plus l'ecran affiche. */
const AGE_MAX_MS = 20 * 60_000;
/** Le jeu finit d'ecrire le replay apres l'avoir nomme : on reessaie. */
const ESSAIS_MAX = 8;
const ENTRE_ESSAIS_MS = 4_000;
const DOSSIERS_MAX = 40;

/** Le texte que le mod relit : la bataille (replay, taille des listes, arene, debut), une ligne par joueur, « fin ». */
function composer(cle, { taille, arene = "0", debut = "0", joueurs }) {
  const ligne = ({ id, valeurs }) => `${id};${valeurs.map((v) => (v === null ? "" : Math.round(v))).join(",")}`;
  return [`bataille;${cle};${taille};${arene};${debut}`, ...joueurs.map(ligne), "fin", ""].join("\n");
}

/** Replays du dossier et de ses sous-dossiers directs (le jeu range parfois par version). */
function replaysDe(racine) {
  const base = path.join(racine, "replays");
  const trouves = [];
  const lister = (dossier) => {
    try {
      return fs.readdirSync(dossier, { withFileTypes: true });
    } catch {
      return [];
    }
  };
  for (const entree of lister(base)) {
    if (entree.isFile() && NOM_REPLAY.test(entree.name)) trouves.push(path.join(base, entree.name));
  }
  for (const entree of lister(base).filter((e) => e.isDirectory() && !e.isSymbolicLink()).slice(0, DOSSIERS_MAX)) {
    for (const fichier of lister(path.join(base, entree.name))) {
      if (fichier.isFile() && NOM_REPLAY.test(fichier.name)) trouves.push(path.join(base, entree.name, fichier.name));
    }
  }
  return trouves;
}

/**
 * @param {object} p
 * @param {() => { racine: string, version: string }[]} p.installations celles ou le mod est pose ; vide, rien n'est lu
 * @param {(message: string) => void} p.journal
 * @param {(chemin: string) => ReturnType<typeof lireTousLesJoueurs>} [p.lire]
 */
function creerGuetDegats({ installations, journal, lire = lireTousLesJoueurs }) {
  /** Par installation : dernier replay vu, et ce qu'il en reste a faire. */
  const suivis = new Map();

  function leDernier(racine, maintenant) {
    let meilleur = null;
    // Le nom commence par la date : les trois derniers suffisent, sans interroger des centaines de fichiers.
    const recents = replaysDe(racine)
      .sort((a, b) => (path.basename(a) < path.basename(b) ? 1 : -1))
      .slice(0, 3);
    for (const chemin of recents) {
      try {
        const infos = fs.lstatSync(chemin);
        if (!infos.isFile() || maintenant - infos.mtimeMs > AGE_MAX_MS) continue;
        if (!meilleur || infos.mtimeMs > meilleur.ecritLe) meilleur = { chemin, ecritLe: infos.mtimeMs, cle: `${path.basename(chemin)}:${Math.round(infos.mtimeMs)}:${infos.size}` };
      } catch {
        continue;
      }
    }
    return meilleur;
  }

  function regarder(maintenant = Date.now()) {
    for (const installation of installations()) {
      const client = dossierDuClient(installation);
      if (!client) continue;
      const depot = path.join(client, "res_mods", "PnFMods", DOSSIER_PYTHON, FICHIER_DEGATS);
      const dernier = leDernier(installation.racine, maintenant);
      if (!dernier) continue;
      let suivi = suivis.get(installation.racine);
      if (suivi?.cle !== dernier.cle) {
        suivi = { cle: dernier.cle, essais: 0, prochain: 0, fini: false };
        suivis.set(installation.racine, suivi);
      }
      if (suivi.fini || maintenant < suivi.prochain) continue;
      suivi.essais += 1;
      const lus = lire(dernier.chemin);
      if (!lus) {
        suivi.prochain = maintenant + ENTRE_ESSAIS_MS;
        suivi.fini = suivi.essais >= ESSAIS_MAX;
        if (suivi.fini) journal("wows: degats des equipes, replay sans resultats");
        continue;
      }
      try {
        // Sur place : la derniere ligne, « fin », dit au mod que le texte est entier. Ne cree aucun dossier.
        fs.writeFileSync(depot, composer(dernier.cle, lus), "latin1");
        journal(`wows: degats des equipes deposes pour ${lus.joueurs.length} joueur(s)`);
      } catch (erreur) {
        journal(`wows: degats des equipes non deposes (${erreur?.code || "erreur"})`);
      }
      suivi.fini = true;
    }
  }

  return { regarder };
}

module.exports = { DOSSIER_PYTHON, FICHIER_DEGATS, INTERVALLE_MS, SANS_DEGATS, composer, creerGuetDegats, replaysDe };
