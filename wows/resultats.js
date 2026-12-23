// =====================================================================
// DRAFTELYX — World of Warships : les resultats d'une bataille, au bout
// de son replay
// =====================================================================
//
// Decision du proprietaire, 16 decembre 2026 : « je veux quand meme que
// les stats de chaque replay soient exploitees ». Le serveur envoie les
// resultats au joueur a la fin de la bataille, et le jeu les enregistre
// dans le flux du replay, chiffre. On lit CE SEUL paquet, dans les
// replays du joueur, sur son poste, a sa demande. Format decrit par
// `landaire/wows-toolkit` (MIT) ; aucun code repris.
//
//   en-tete et blocs JSON (voir `batailles.js`)
//   4 octets  taille du flux en clair     4 octets  taille compressee
//   flux : Blowfish, chaque bloc clair combine au precedent, puis zlib
//   paquets : taille, type, horloge, contenu
//
// ⚠️ DONNEES DE TIERS. Le paquet porte les resultats des vingt-quatre
// joueurs. Il n'en sort que la ligne du joueur du poste, reduite a des
// NOMBRES : ni pseudonyme, ni clan, ni numero de compte, le sien compris.
//
// La position de chaque valeur change avec la version du jeu : le SITE
// tient cette table (`lib/wargaming-wows/resultats-replay.ts`), pour
// suivre une mise a jour du jeu sans nouvelle version de l'application.
//
// ⚠️ LECTURE SEULE. Ne jette jamais : `null` au moindre doute. Le paquet
// manque si le joueur a quitte la bataille avant la fin.

const fs = require("node:fs");
const zlib = require("node:zlib");

const { estObjet } = require("../wot/replay");
const { creerBlowfish } = require("./blowfish");
const { lireEquipement } = require("./equipement");

const SIGNATURE = 0x11343212;
/** Constante du client, la meme pour tous ; publiee par les outils de replays. */
const CLE = Buffer.from("29b7c909383f8488fa98ec4e131979fb", "hex");
const PAQUET_RESULTATS = 0x22;
const ENTETE_PAQUET = 12;

const BLOCS_MAX = 8;
const FICHIER_MAX = 64 * 1024 * 1024;
const FLUX_MAX = 256 * 1024 * 1024;
const VALEURS_MAX = 2000;
/** Seul le debut de la liste privee sert : premium et economie. */
const PRIVEES_MAX = 10;
/** Position de l'equipe, la meme dans toutes les versions connues (15.0 a 15.11). */
const EQUIPE = 6;
/** Les numeros de compte sont bien au-dela ; -1 et les robots, en deca. */
const COMPTE_MIN = 100_000;
/** Plus grand qu'un compteur ou une date : un identifiant de bataille. */
const NOMBRE_MAX = 1e12;

let dechiffrer = null;

/** Flux en clair, ou `null`. */
function ouvrirFlux(fichier) {
  if (fichier.length < 16 || fichier.readUInt32LE(0) !== SIGNATURE) return null;
  const blocs = fichier.readUInt32LE(4);
  if (blocs < 1 || blocs > BLOCS_MAX) return null;
  let position = 8;
  for (let i = 0; i < blocs; i++) {
    if (position + 4 > fichier.length) return null;
    position += 4 + fichier.readUInt32LE(position);
  }
  position += 8;
  const taille = Math.floor((fichier.length - position) / 8) * 8;
  if (taille <= 0) return null;

  dechiffrer ??= creerBlowfish(CLE).dechiffrer;
  const clair = Buffer.allocUnsafe(taille);
  let g = 0;
  let d = 0;
  for (let i = 0; i < taille; i += 8) {
    const [x, y] = dechiffrer(fichier.readUInt32BE(position + i), fichier.readUInt32BE(position + i + 4));
    g = (g ^ x) >>> 0;
    d = (d ^ y) >>> 0;
    clair.writeUInt32BE(g, i);
    clair.writeUInt32BE(d, i + 4);
  }
  // Jeu coupe net : la fin compressee peut manquer, le debut reste lisible.
  return zlib.inflateSync(clair, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: FLUX_MAX });
}

function chercherPaquet(flux) {
  for (let p = 0; p + ENTETE_PAQUET <= flux.length; ) {
    const taille = flux.readUInt32LE(p);
    const fin = p + ENTETE_PAQUET + taille;
    if (flux.readUInt32LE(p + 4) === PAQUET_RESULTATS) {
      if (taille < 4 || fin > flux.length) return null;
      const longueur = flux.readUInt32LE(p + ENTETE_PAQUET);
      const debut = p + ENTETE_PAQUET + 4;
      return debut + longueur <= fin ? JSON.parse(flux.toString("utf8", debut, debut + longueur)) : null;
    }
    p = fin;
  }
  return null;
}

/**
 * @param {unknown} brut contenu du paquet
 * @returns {{ taille: number, valeurs: Record<string, number>, rangs: Record<string, number>, commun: (number | null)[], prive: unknown[] } | null}
 */
function reduire(brut) {
  if (!estObjet(brut) || !estObjet(brut.playersPublicInfo)) return null;
  const ligne = brut.playersPublicInfo[String(brut.accountDBID)];
  if (!Array.isArray(ligne) || ligne.length > VALEURS_MAX) return null;
  if (!Array.isArray(brut.commonList) || !Array.isArray(brut.privateDataList)) return null;

  const comptes = new Set(
    Object.keys(brut.playersPublicInfo)
      .map(Number)
      .filter((n) => n >= COMPTE_MIN)
  );
  /** Nombre fini et anonyme, sinon `null`. */
  const nombre = (v) => {
    if (typeof v === "boolean") return Number(v);
    return typeof v === "number" && Math.abs(v) < NOMBRE_MAX && !comptes.has(v) ? v : null;
  };
  const coequipiers = Object.values(brut.playersPublicInfo).filter(
    (autre) => Array.isArray(autre) && autre !== ligne && autre[EQUIPE] === ligne[EQUIPE]
  );
  const valeurs = {};
  // Place du joueur dans son equipe, valeur par valeur : 1 = le meilleur.
  // C'est tout ce qui sort des autres joueurs : combien font mieux, jamais qui.
  const rangs = {};
  ligne.forEach((v, i) => {
    const n = nombre(v);
    // Les zeros sont l'immense majorite : absent veut dire zero ou illisible.
    if (!n) return;
    valeurs[i] = n;
    if (n > 1) rangs[i] = 1 + coequipiers.filter((autre) => typeof autre[i] === "number" && autre[i] > n).length;
  });
  return {
    taille: ligne.length,
    valeurs,
    rangs,
    commun: brut.commonList.slice(0, 40).map(nombre),
    prive: brut.privateDataList
      .slice(0, PRIVEES_MAX)
      .map((v) => (Array.isArray(v) ? v.slice(0, 40).map(nombre) : nombre(v))),
  };
}

/** `null` plutot qu'une erreur : un paquet abime n'empeche pas de lire l'autre. */
function essayer(lire) {
  try {
    return lire();
  } catch {
    return null;
  }
}

/**
 * Ouvre un replay jusqu'au bout, une seule fois pour les deux lectures.
 * @param {string} chemin
 * @param {number | null} idNavire navire du joueur, lu dans l'en-tete
 */
function lireReplay(chemin, idNavire) {
  const flux = essayer(() => (fs.statSync(chemin).size > FICHIER_MAX ? null : ouvrirFlux(fs.readFileSync(chemin))));
  if (!flux) return { resultats: null, equipement: null };
  return {
    resultats: essayer(() => reduire(chercherPaquet(flux))),
    equipement: essayer(() => lireEquipement(flux, idNavire)),
  };
}

/**
 * Les listes de valeurs de TOUS les joueurs, pour le mod « Degats des equipes ».
 * Nombres seuls : un texte (pseudonyme, clan) devient `null`. Le numero de compte
 * sert de cle : c'est par lui que l'ecran du jeu designe une ligne. Rien de ceci ne
 * quitte le poste.
 * `arene` et `debut` disent de QUELLE bataille il s'agit : le jeu donne les memes au mod
 * (`common.arena_id`, `common.start_dt`), qui n'affiche rien si aucun ne correspond.
 * @returns {{ taille: number, arene: string, debut: string, joueurs: { id: string, valeurs: (number | null)[] }[] } | null}
 */
function tousLesJoueurs(brut) {
  if (!estObjet(brut) || !estObjet(brut.playersPublicInfo)) return null;
  const joueurs = [];
  for (const [id, ligne] of Object.entries(brut.playersPublicInfo)) {
    if (!/^\d{1,12}$/.test(id) || !Array.isArray(ligne) || ligne.length < 8 || ligne.length > VALEURS_MAX) continue;
    const nombre = (v) => (typeof v === "boolean" ? Number(v) : typeof v === "number" && Number.isFinite(v) && Math.abs(v) < NOMBRE_MAX ? v : null);
    joueurs.push({ id, valeurs: ligne.map(nombre) });
  }
  const taille = joueurs[0]?.valeurs.length;
  const entier = (v) => (Number.isSafeInteger(v) && v > 0 ? String(v) : "0");
  const commun = Array.isArray(brut.commonList) ? brut.commonList : [];
  const arene = entier(brut.arenaUniqueID) !== "0" ? entier(brut.arenaUniqueID) : entier(commun[0]);
  return joueurs.length > 0 && joueurs.length <= 64 && joueurs.every((j) => j.valeurs.length === taille) ? { taille, arene, debut: entier(commun[2]), joueurs } : null;
}

/** Pseudonyme ou sigle de clan tel que le serveur l'ecrit ; rien d'autre ne passe. */
const court = (v, max) => (typeof v === "string" && v.length <= max && /^[\w\-.: ]*$/.test(v) ? v : "");
const NOM = 1;
const CLAN = 3;
const GAGNANTE = 3;

/**
 * Les deux equipes d'une bataille, pour l'ecran « Resultat des equipes » de la page
 * Batailles : pseudonyme, clan et liste de nombres de chaque joueur. ⚠️ PSEUDONYMES DE
 * TIERS : rendus a la page sur sa demande, lecture des batailles allumee, pour etre
 * affiches ; jamais au journal, jamais gardes, jamais envoyes par l'application.
 * @returns {{ taille: number, gagnante: number | null, joueurs: { nom: string, clan: string, moi: boolean, valeurs: (number | null)[] }[] } | null}
 */
function equipesDe(brut) {
  if (!estObjet(brut) || !estObjet(brut.playersPublicInfo)) return null;
  const moi = String(brut.accountDBID);
  const taille = brut.playersPublicInfo[moi]?.length;
  if (!Number.isInteger(taille) || taille < 8 || taille > VALEURS_MAX) return null;
  const nombre = (v) => (typeof v === "boolean" ? Number(v) : typeof v === "number" && Number.isFinite(v) && Math.abs(v) < NOMBRE_MAX ? v : null);
  const joueurs = [];
  // Les robots ont un numero negatif : ils jouent, ils sont du tableau.
  for (const [id, ligne] of Object.entries(brut.playersPublicInfo)) {
    if (!/^-?\d{1,12}$/.test(id) || !Array.isArray(ligne) || ligne.length !== taille) continue;
    // Le numero de compte, en tete de ligne, reste ici.
    joueurs.push({ nom: court(ligne[NOM], 40), clan: court(ligne[CLAN], 8), moi: id === moi, valeurs: ligne.map((v, i) => (i === 0 ? null : nombre(v))) });
  }
  if (joueurs.length > 64) return null;
  const gagnante = Array.isArray(brut.commonList) ? brut.commonList[GAGNANTE] : null;
  return { taille, gagnante: Number.isInteger(gagnante) ? gagnante : null, joueurs };
}

/** `null` si le replay n'a pas ses resultats. */
function lireEquipes(chemin) {
  return essayer(() => {
    if (fs.statSync(chemin).size > FICHIER_MAX) return null;
    return equipesDe(chercherPaquet(ouvrirFlux(fs.readFileSync(chemin))));
  });
}

/** `null` si le replay n'a pas (encore) ses resultats. */
function lireTousLesJoueurs(chemin) {
  return essayer(() => {
    if (fs.statSync(chemin).size > FICHIER_MAX) return null;
    return tousLesJoueurs(chercherPaquet(ouvrirFlux(fs.readFileSync(chemin))));
  });
}

module.exports = { CLE, PAQUET_RESULTATS, SIGNATURE, equipesDe, lireEquipes, lireReplay, lireTousLesJoueurs, reduire, tousLesJoueurs };
