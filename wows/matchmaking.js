// =====================================================================
// DRAFTELYX — World of Warships : les joueurs de la bataille en cours
// =====================================================================
//
// Demande du proprietaire, 20 decembre 2026 : une page Matchmaking qui
// s'ouvre a chaque debut de bataille, facon WoWS Monitor. Au chargement de
// la carte, le jeu ecrit `replays\tempArenaInfo.json` : pseudonyme, navire
// et camp de chacun. Ici : le lire, et le rendre a la page.
//
// ⚠️ DONNEES DE TIERS, et SEUL endroit ou des pseudonymes arrivent a la
// page. Eteint par defaut (reglage `matchmaking`) : sans lui, le fichier
// n'est meme pas cherche. Rien n'est ecrit, ni sur le disque ni au journal.
// Aucun mod n'est necessaire ; lecture seule dans le dossier du jeu.

const fs = require("node:fs");
const path = require("node:path");

const { estObjet } = require("../wot/replay");

const NOM_LISTE = "tempArenaInfo.json";
const TAILLE_MAX = 256 * 1024;
const INTERVALLE_MS = 2_000;
/** Un fichier reste d'un arret brutal du jeu : la bataille est finie depuis longtemps. */
const AGE_MAX_MS = 30 * 60_000;
const JOUEURS_MAX = 60;
const NOM_MAX = 40;
const RELATION_MOI = 0;
const RELATION_ENNEMI = 2;

/**
 * Tous les navires de la bataille, robots compris (nommes « :Nom: »).
 * @returns {{ nom: string, navire: number, ennemi: boolean, moi: boolean, robot: boolean }[]}
 */
function lireListe(brut) {
  const vehicules = estObjet(brut) && Array.isArray(brut.vehicles) ? brut.vehicles : [];
  return vehicules
    .filter((v) => estObjet(v) && typeof v.name === "string" && v.name.length > 0 && v.name.length <= NOM_MAX && Number.isSafeInteger(v.shipId) && v.shipId > 0)
    .slice(0, JOUEURS_MAX)
    .map((v) => ({
      nom: v.name,
      navire: v.shipId,
      ennemi: v.relation === RELATION_ENNEMI,
      moi: v.relation === RELATION_MOI,
      robot: v.name.startsWith(":"),
    }));
}

/**
 * @param {object} p
 * @param {() => { racine: string }[]} p.installations
 * @returns {{ regarder: (maintenant?: number) => { cle: string, joueurs: ReturnType<typeof lireListe> } | null, oublier: () => void }}
 */
function creerGuetBataille({ installations }) {
  /** Derniere bataille lue ; `null` hors bataille. */
  let courante = null;

  function laPlusRecente(maintenant) {
    let meilleure = null;
    for (const { racine } of installations()) {
      const chemin = path.join(racine, "replays", NOM_LISTE);
      try {
        const infos = fs.lstatSync(chemin);
        if (!infos.isFile() || infos.size === 0 || infos.size > TAILLE_MAX || maintenant - infos.mtimeMs > AGE_MAX_MS) continue;
        // Ni chemin ni nom dans la cle : elle part a la page.
        if (!meilleure || infos.mtimeMs > meilleure.ecritLe) meilleure = { chemin, ecritLe: infos.mtimeMs, cle: `${Math.round(infos.mtimeMs)}-${infos.size}` };
      } catch {
        continue;
      }
    }
    return meilleure;
  }

  function regarder(maintenant = Date.now()) {
    const trouvee = laPlusRecente(maintenant);
    if (!trouvee) return (courante = null);
    if (courante?.cle === trouvee.cle) return courante;
    try {
      const joueurs = lireListe(JSON.parse(fs.readFileSync(trouvee.chemin, "utf8")));
      // Fichier en cours d'ecriture ou vide de joueurs : relu au passage suivant.
      if (joueurs.length > 0) courante = { cle: trouvee.cle, joueurs };
    } catch {
      // Illisible un instant : la bataille d'avant reste affichee.
    }
    return courante;
  }

  return { regarder, oublier: () => (courante = null) };
}

module.exports = { INTERVALLE_MS, creerGuetBataille, lireListe };
