// =====================================================================
// DRAFTELYX — World of Warships : les batailles lues dans les replays
// =====================================================================
//
// Un `.wowsreplay` a le meme en-tete qu'un replay World of Tanks. Son
// premier bloc dit ou, quand, avec quel navire et dans quel mode. Les
// resultats sont au bout du flux chiffre (`resultats.js`) : les lire prend
// ~75 ms par replay, donc un a la fois, entre deux appels de `lire`.
//
// ⚠️ DONNEES DE TIERS. Le bloc nomme tous les joueurs. Rien n'en sort
// que les champs construits ici, tous relatifs au joueur du poste ; son
// pseudonyme ne sort que sous forme d'empreinte, qui permet au site de
// verifier que la bataille est bien celle du compte suivi.
//
// Rien n'est garde : les replays restent dans le dossier du jeu, on les
// relit. ⚠️ LECTURE SEULE dans ce dossier.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { estObjet, identifiant, lirePremierBloc, texte } = require("../wot/replay");
const { lireReplay } = require("./resultats");

const BATAILLES_MAX = 200;
const DOSSIER_REPLAYS = "replays";
/** `AAAAMMJJ_HHMMSS_<navire>_<carte>` : ecarte `temp.wowsreplay`, ecrit pendant la bataille. */
const NOM_REPLAY = /^\d{8}_\d{6}_.{1,180}\.wowsreplay$/i;
/** Un fichier modifie a l'instant est peut-etre encore en cours d'ecriture. */
const DELAI_STABILITE_MS = 3000;
/** `relation` du joueur du poste dans la liste des navires. */
const RELATION_SOI = 0;

/**
 * « 06.12.2026 06:53:22 », heure du poste, vers un instant ISO.
 * @param {unknown} valeur
 * @returns {string | null}
 */
function lireDebut(valeur) {
  const m = typeof valeur === "string" ? /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(valeur) : null;
  if (!m) return null;
  const [jour, mois, annee, heure, minute, seconde] = m.slice(1).map(Number);
  const date = new Date(annee, mois - 1, jour, heure, minute, seconde);
  // `Date` accepte un 31 fevrier en le decalant : on le refuse.
  const juste = date.getMonth() === mois - 1 && date.getDate() === jour && heure < 24 && minute < 60 && seconde < 60;
  return juste ? date.toISOString() : null;
}

/** Numero du navire du joueur, celui de l'API ; `null` au moindre doute. */
function lireIdNavire(vehicules) {
  if (!Array.isArray(vehicules)) return null;
  const siens = vehicules.filter((v) => estObjet(v) && v.relation === RELATION_SOI);
  const id = siens.length === 1 ? siens[0].shipId : null;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** @param {unknown} pseudo */
function empreinte(pseudo) {
  if (typeof pseudo !== "string" || pseudo.length === 0 || pseudo.length > 64) return null;
  return crypto.createHash("sha256").update(pseudo.toLowerCase()).digest("hex").slice(0, 16);
}

/**
 * @param {unknown} bloc premier bloc d'un replay
 * @param {number} ecritLe date d'ecriture du fichier, en millisecondes : proche de la fin de la bataille
 * @returns {object | null} `null` sans date de debut
 */
function construireBataille(bloc, ecritLe) {
  if (!estObjet(bloc)) return null;
  const debut = lireDebut(bloc.dateTime);
  if (debut === null) return null;
  const carte = texte(bloc.mapDisplayName);
  const navire = texte(bloc.playerVehicle);
  const version = typeof bloc.clientVersionFromExe === "string" ? bloc.clientVersionFromExe.replaceAll(",", ".") : "";
  return {
    id: identifiant(debut, carte, navire),
    debut,
    ecritLe: new Date(ecritLe).toISOString(),
    carte,
    navire,
    idNavire: lireIdNavire(bloc.vehicles),
    mode: texte(bloc.matchGroup),
    typeDeBataille: texte(bloc.gameType),
    scenario: texte(bloc.scenario),
    versionDuJeu: /^\d+(\.\d+){1,4}$/.test(version) ? version : null,
    joueur: empreinte(bloc.playerName),
  };
}

function nomsDesReplays(dossier) {
  try {
    return fs.readdirSync(dossier).filter((nom) => NOM_REPLAY.test(nom));
  } catch {
    // Dossier absent : le joueur n'enregistre pas ses batailles.
    return [];
  }
}

/**
 * Lecteur des batailles d'une ou plusieurs installations. Chaque fichier
 * n'est ouvert qu'une fois tant qu'il ne change pas.
 *
 * `lire` rend les batailles, la plus recente d'abord. `resultats` y manque
 * tant que le replay n'a pas ete ouvert jusqu'au bout, et vaut `null` s'il
 * n'en a pas. `ouvrirSuivant` ouvre le plus recent en attente ; `false`
 * quand il n'y en a plus. Aucun des deux ne jette.
 *
 * @returns {{ lire: (racines: string[], maintenant: number) => object[], ouvrirSuivant: () => boolean, fichiers: () => object[] }}
 */
function creerLecteurDesBatailles() {
  /** @type {Map<string, { etat: string, octets: number, bataille: object | null }>} */
  let connues = new Map();

  function lire(racines, maintenant) {
    // Le nom commence par la date : le trier suffit a garder les plus recents.
    const candidats = racines
      .flatMap((racine) => {
        const dossier = path.join(racine, DOSSIER_REPLAYS);
        return nomsDesReplays(dossier).map((nom) => ({ nom, chemin: path.join(dossier, nom) }));
      })
      .sort((a, b) => (a.nom < b.nom ? 1 : -1))
      .slice(0, BATAILLES_MAX);

    const suivantes = new Map();
    for (const { chemin } of candidats) {
      let infos;
      try {
        infos = fs.statSync(chemin);
      } catch {
        continue;
      }
      if (maintenant - infos.mtimeMs < DELAI_STABILITE_MS) continue;
      const etat = `${infos.mtimeMs}:${infos.size}`;
      const connue = connues.get(chemin);
      if (connue?.etat === etat) {
        suivantes.set(chemin, connue);
        continue;
      }
      const lu = lirePremierBloc(chemin);
      // Verrouille un instant : rien n'est retenu, on reessaiera.
      if (!lu.ok && lu.raison === "illisible") continue;
      suivantes.set(chemin, { etat, octets: infos.size, bataille: lu.ok ? construireBataille(lu.bloc, infos.mtimeMs) : null });
    }
    connues = suivantes;

    const parId = new Map();
    for (const { bataille } of suivantes.values()) if (bataille) parId.set(bataille.id, bataille);
    return [...parId.values()].sort((a, b) => b.debut.localeCompare(a.debut));
  }

  function ouvrirSuivant() {
    // `connues` suit l'ordre des candidats : les plus recents d'abord.
    for (const [chemin, connue] of connues) {
      if (!connue.bataille || "resultats" in connue.bataille) continue;
      connue.bataille = { ...connue.bataille, ...lireReplay(chemin, connue.bataille.idNavire) };
      return true;
    }
    return false;
  }

  /** Replay et version du jeu d une bataille du dernier `lire` ; `null` s il n est plus dans le dossier du jeu. */
  function cheminDe(id) {
    for (const [chemin, { bataille }] of connues) if (bataille?.id === id) return { chemin, version: bataille.versionDuJeu };
    return null;
  }

  /** Replays lisibles du dernier `lire`, pour l'archive. */
  const fichiers = () =>
    [...connues].flatMap(([chemin, { bataille, octets }]) =>
      bataille ? [{ chemin, octets, version: bataille.versionDuJeu }] : []
    );

  return { lire, ouvrirSuivant, fichiers, cheminDe };
}

module.exports = { BATAILLES_MAX, DELAI_STABILITE_MS, construireBataille, creerLecteurDesBatailles, empreinte, lireDebut };
