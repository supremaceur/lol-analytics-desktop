// =====================================================================
// DRAFTELYX — World of Tanks : les fiches ecrites par le mod Battle Report
// =====================================================================
//
// Phase 7, lot 3. Le mod (`mod/battle-report/`) ecrit, apres chaque
// bataille, un fichier JSON HORS du dossier du jeu. Ce module les lit et
// les rapproche des bilans tires des replays (`bilans.js`).
//
// A QUOI CELA SERT
//   - une bataille QUITTEE avant la fin laisse un replay sans resultats :
//     la fiche du mod complete cette fiche reduite ;
//   - sans replay du tout (enregistrement coupe dans le jeu), la fiche du
//     mod donne quand meme un bilan.
//
// ⚠️ UNE FICHE EST UNE DONNEE NON SURE. N'importe quel programme peut
// ecrire dans ce dossier : chaque champ est revalide, et seuls ceux
// nommes ici passent.
//
// ⚠️ LE REPLAY PASSE DEVANT. Un bilan complet tire d'un replay n'est
// jamais modifie par une fiche du mod.
//
// ⚠️ NON VERIFIE EN JEU. L'emplacement du dossier, la forme du nom du
// char et l'ecart d'heure entre replay et resultat viennent de sources
// communautaires : l'essai reel (lot 4) les confirmera ou les corrigera.
//
// Lecture seule : ce module ne cree, ne modifie et ne supprime rien.

const fs = require("node:fs");
const path = require("node:path");

const { construireComplement } = require("./complement");
const { lireJsonDetaille } = require("./fichier-json");
const { estObjet, identifiant, resultatsDuJoueur, texte } = require("./replay");

/** Sous le dossier « Roaming » du compte Windows : la ou le jeu range ses preferences. */
const SOUS_DOSSIER = Object.freeze(["Wargaming.net", "WorldOfTanks", "mods", "draftelyx", "battle-report"]);

const ID_MOD = "fr.draftelyx.battle_report";
const FORMAT = 1;
const FORME_NOM = /^\d{1,30}\.json$/;

/** Le mod garde 200 fiches ; on n'en lit jamais davantage par passage. */
const FICHES_LUES_MAX = 200;
const CHARS_DU_JOUEUR_MAX = 8;
const DELAI_STABILITE_MS = 3000;

/** Bornes d'une heure de bataille plausible, en secondes (2017 a 2096). */
const INSTANT_MIN_S = 1_500_000_000;
const INSTANT_MAX_S = 4_000_000_000;

/**
 * Ecart tolere entre l'heure du replay (poste, debut de l'enregistrement)
 * et celle du resultat (serveur, creation de l'arene). Un meme char ne
 * peut pas rejouer tant que sa bataille n'est pas finie : deux batailles
 * avec le meme char sur la meme carte ne tiennent pas dans cet ecart.
 */
const TOLERANCE_MS = 5 * 60 * 1000;

const SOURCES = Object.freeze(["replay", "mod", "mod-seul"]);
const RESULTATS = Object.freeze(["resultat", "dureeSecondes", "survie", "chiffres", "equipes", "complement"]);

// ---- ou chercher ----------------------------------------------------

/**
 * @param {string | undefined | null} appData dossier « Roaming » du compte (`%APPDATA%`)
 * @returns {string | null}
 */
function dossierDesFiches(appData) {
  if (typeof appData !== "string" || !path.isAbsolute(appData)) return null;
  return path.join(appData, ...SOUS_DOSSIER);
}

// ---- lire une fiche -------------------------------------------------

/** « ussr:R45_IS-7 » (client) devient « ussr-R45_IS-7 » (replay). */
function nomDeChar(brut) {
  const nom = texte(brut);
  return nom === null ? null : nom.replace(":", "-");
}

/**
 * Lit une fiche du mod. Ne jette jamais.
 *
 * Raisons d'un refus : `illisible` (a retenter), `forme` (definitif :
 * ce n'est pas une fiche exploitable).
 *
 * @returns {{ok: true, fiche: object} | {ok: false, raison: string}}
 */
function lireFiche(chemin) {
  const lecture = lireJsonDetaille(chemin);
  if (lecture.etat !== "lu") return { ok: false, raison: "illisible" };
  const fiche = construireFiche(lecture.valeur);
  return fiche ? { ok: true, fiche } : { ok: false, raison: "forme" };
}

/**
 * @param {unknown} brut contenu d'un fichier du mod
 * @returns {object | null} `{ instant, carte, char, resultat, dureeSecondes, survie, chiffres, equipes }`
 */
function construireFiche(brut) {
  if (!estObjet(brut) || brut.format !== FORMAT || brut.mod !== ID_MOD) return null;
  if (!estObjet(brut.commun) || !Array.isArray(brut.chars)) return null;
  const chars = brut.chars.filter(estObjet);
  if (chars.length < 1 || chars.length > CHARS_DU_JOUEUR_MAX || chars.length !== brut.chars.length) return null;

  const creation = brut.commun.arenaCreateTime;
  if (!Number.isSafeInteger(creation) || creation < INSTANT_MIN_S || creation > INSTANT_MAX_S) return null;
  // Sans carte ni char, rien ne permet de rapprocher la fiche d'un replay.
  const carte = texte(brut.carte);
  const char = nomDeChar(chars[0].nom);
  if (carte === null || char === null) return null;

  return {
    instant: creation * 1000,
    carte,
    char,
    ...resultatsDuJoueur(brut.commun, chars, brut.equipes),
    // Phase 7 bis : absent d'une fiche du mod 0.1.x.
    complement: construireComplement(chars, brut.obus),
  };
}

// ---- rapprocher -----------------------------------------------------

/** « 2026-12-09T23:25:13 », heure du poste, en millisecondes ; `null` si illisible. */
function instantDuDebut(debut) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(typeof debut === "string" ? debut : "");
  if (!m) return null;
  const [an, mois, jour, heure, minute, seconde] = m.slice(1).map(Number);
  const instant = new Date(an, mois - 1, jour, heure, minute, seconde).getTime();
  return Number.isFinite(instant) ? instant : null;
}

/** L'inverse : un instant en heure du poste, a la forme des replays. */
function debutDepuisInstant(instant) {
  const d = new Date(instant);
  const deux = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}` +
    `T${deux(d.getHours())}:${deux(d.getMinutes())}:${deux(d.getSeconds())}`
  );
}

function resultatsDe(source) {
  return Object.fromEntries(RESULTATS.map((nom) => [nom, source[nom] ?? null]));
}

/** Le bilan d'une bataille connue du mod seul : aucun replay ne l'accompagne. */
function bilanSeul(fiche) {
  const debut = debutDepuisInstant(fiche.instant);
  return {
    id: identifiant(debut, fiche.carte, fiche.char),
    complet: true,
    debut,
    carte: fiche.carte,
    char: fiche.char,
    // Le resultat du serveur ne porte ni le mode, ni la version du client.
    mode: null,
    typeDeBataille: null,
    versionDuJeu: null,
    ...resultatsDe(fiche),
    source: "mod-seul",
  };
}

/** Le bilan tire d'un replay le plus proche de la fiche, dans la tolerance. */
function trouverLeReplay(bilans, fiche) {
  let meilleur = null;
  let ecartDuMeilleur = Infinity;
  for (const bilan of bilans) {
    if (bilan.carte !== fiche.carte || bilan.char !== fiche.char) continue;
    const instant = instantDuDebut(bilan.debut);
    const ecart = instant === null ? Infinity : Math.abs(instant - fiche.instant);
    if (ecart <= TOLERANCE_MS && ecart < ecartDuMeilleur) {
      meilleur = bilan;
      ecartDuMeilleur = ecart;
    }
  }
  return meilleur;
}

/**
 * Rapproche des fiches du mod d'une liste de bilans.
 *
 * - un replay COMPLET de la meme bataille : la fiche n'apporte que son
 *   complement (Phase 7 bis), que le replay ne contient pas ;
 * - une fiche REDUITE (bataille quittee) : elle recoit les resultats, et
 *   garde son identifiant, son heure, son mode et sa version ;
 * - aucun replay : un bilan « mod-seul ».
 *
 * Les bilans « mod-seul » deja gardes sont rejoues comme des fiches : si
 * le replay de la meme bataille est arrive depuis, ils se fondent dans
 * sa fiche au lieu de faire doublon.
 *
 * @param {object[]} bilans liste DEJA normalisee
 * @param {object[]} fiches sorties de `lireFiche`
 * @returns {object[]} une nouvelle liste ; l'ancienne n'est pas modifiee
 */
function rapprocher(bilans, fiches) {
  const duReplay = bilans.filter((bilan) => bilan.source !== "mod-seul");
  const rejouees = bilans
    .filter((bilan) => bilan.source === "mod-seul")
    .map((bilan) => ({ instant: instantDuDebut(bilan.debut), carte: bilan.carte, char: bilan.char, ...resultatsDe(bilan) }))
    .filter((fiche) => fiche.instant !== null);

  // ⚠️ UNE FICHE RELUE REMPLACE CE QUI EN AVAIT ETE TIRE. Les fiches sont
  // relues a chaque lancement : une application plus recente en tire
  // davantage (les couts de la 1.2.23, le rang de la 1.2.24). Sans cela,
  // une bataille enregistree par une version anterieure gardait son
  // ancien complement pour toujours -- constate le 12 dec. 2026 : pas de
  // section Economie sur une bataille dont la fiche portait les couts.
  const fraiches = new Set(fiches);
  const seuls = new Map();
  for (const fiche of [...rejouees, ...fiches]) {
    const fraiche = fraiches.has(fiche);
    const replay = trouverLeReplay(duReplay, fiche);
    if (!replay) {
      const seul = bilanSeul(fiche);
      if (fraiche || !seuls.has(seul.id)) seuls.set(seul.id, seul);
    } else if (!replay.complet || (fraiche && replay.source === "mod")) {
      duReplay[duReplay.indexOf(replay)] = { ...replay, complet: true, ...resultatsDe(fiche), source: "mod" };
    } else if (fiche.complement && (fraiche || !replay.complement)) {
      // Les chiffres restent ceux du replay : `source` ne change pas.
      // ⚠️ Sauf le rang a l'experience d'une fiche relue : le replay n'est
      // relu que jeu lance, et un bilan garde par une application
      // anterieure a la 1.2.24 porte un rang faux (experience avec bonus
      // comparee a l'experience de base des autres -- encore « 1 sur 15 »
      // a l'ecran le 12 dec. 2026 apres la mise a jour).
      const rang = fraiche ? fiche.equipes?.rangALExperience : undefined;
      const equipes = replay.equipes && Number.isSafeInteger(rang) ? { ...replay.equipes, rangALExperience: rang } : replay.equipes;
      duReplay[duReplay.indexOf(replay)] = { ...replay, equipes, complement: fiche.complement };
    }
  }
  return [...duReplay, ...seuls.values()];
}

// ---- releve du dossier ---------------------------------------------

function listerNoms(dossier) {
  if (typeof dossier !== "string" || !path.isAbsolute(dossier)) return null;
  try {
    return fs.readdirSync(dossier).filter((nom) => typeof nom === "string" && FORME_NOM.test(nom));
  } catch {
    return null;
  }
}

function derniereEcriture(chemin) {
  try {
    const etat = fs.statSync(chemin);
    return etat.isFile() ? etat.mtimeMs : null;
  } catch {
    return undefined;
  }
}

/**
 * Un releve du dossier du mod : chaque fiche n'est lue qu'une fois, une
 * fois refroidie ; rien d'anterieur a l'effacement n'est lu. Ne jette
 * jamais. Un dossier absent (mod non installe) est le cas ordinaire.
 *
 * @param {object} p
 * @param {string | null} p.dossier
 * @param {Set<string>} p.nomsVus
 * @param {number} p.maintenant
 * @param {number | null} [p.depuis]
 * @param {(chemin: string) => object} [p.lire] `lireFiche`, remplacable en test
 * @returns {{ fiches: object[], nomsVus: Set<string>, refus: number, aRevoir: number }}
 */
function releverFiches({ dossier, nomsVus, maintenant, depuis = null, lire = lireFiche }) {
  const noms = listerNoms(dossier);
  if (noms === null) return { fiches: [], nomsVus: new Set(nomsVus), refus: 0, aRevoir: 0 };

  const aLire = [];
  const vus = new Set(nomsVus);
  for (const nom of noms) {
    if (vus.has(nom)) continue;
    const modifie = derniereEcriture(path.join(dossier, nom));
    if (modifie === undefined) continue;
    if (modifie === null || (depuis !== null && modifie <= depuis)) vus.add(nom);
    else if (modifie > maintenant || maintenant - modifie >= DELAI_STABILITE_MS) aLire.push({ nom, modifie });
  }
  aLire.sort((a, b) => b.modifie - a.modifie);

  const fiches = [];
  let refus = 0;
  let aRevoir = 0;
  for (const { nom } of aLire.slice(0, FICHES_LUES_MAX)) {
    const lecture = lire(path.join(dossier, nom));
    if (lecture?.ok) fiches.push(lecture.fiche);
    else if (lecture?.raison === "forme") refus += 1;
    else {
      aRevoir += 1;
      continue;
    }
    vus.add(nom);
  }
  // Au-dela de la borne : des fiches plus anciennes que 200 autres, sans interet.
  for (const { nom } of aLire.slice(FICHES_LUES_MAX)) vus.add(nom);
  return { fiches, nomsVus: vus, refus, aRevoir };
}

module.exports = {
  DELAI_STABILITE_MS,
  SOURCES,
  TOLERANCE_MS,
  construireFiche,
  debutDepuisInstant,
  dossierDesFiches,
  lireFiche,
  rapprocher,
  releverFiches,
};
