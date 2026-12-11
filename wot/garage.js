// =====================================================================
// DRAFTELYX — World of Tanks : le garage ecrit par le mod Garage Insight
// =====================================================================
//
// Phase 10, sous-phase 10.1, lot 3. Le mod (`mod/garage-insight/`) ecrit,
// au garage, UN fichier JSON hors du dossier du jeu : la configuration
// des chars possedes par le joueur. Ce module le lit et le rend a la
// page, repasse au crible.
//
// ⚠️ CE FICHIER EST UNE DONNEE NON SURE. N'importe quel programme peut
// ecrire dans ce dossier : chaque champ est revalide, et seuls ceux
// nommes ici passent. Un champ d'une autre forme devient `null`, jamais
// une valeur inventee.
//
// ⚠️ NON VERIFIE EN JEU. La forme du fichier est celle que NOTRE mod
// ecrit ; ce que le client du jeu lui remet reellement n'a jamais ete vu.
//
// Lecture seule : ce module ne cree, ne modifie et ne supprime rien.

const fs = require("node:fs");
const path = require("node:path");

/** Sous le dossier « Roaming » du compte Windows : la ou le jeu range ses preferences. */
const SOUS_DOSSIER = Object.freeze(["Wargaming.net", "WorldOfTanks", "mods", "draftelyx", "garage"]);
const NOM_DU_FICHIER = "garage.json";

const ID_MOD = "fr.draftelyx.garage_insight";
const FORMAT = 1;
const FORME_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const TEXTE_SUR = /^[A-Za-z0-9_\-:. ]{1,64}$/;

/** Un garage de 2000 chars pese environ 3 Mo. Au-dela, ce n'est pas notre fichier. */
const TAILLE_MAX_OCTETS = 6 * 1024 * 1024;
/** Le mod en ecrit jusqu'a 2000 ; la page n'en recoit jamais davantage que ceci. */
const CHARS_ENVOYES_MAX = 1000;
const EMPLACEMENTS_MAX = 12;
const EQUIPAGE_MAX = 10;
const COMPETENCES_MAX = 24;
const MODIFICATIONS_MAX = 64;

const IDENTIFIANT_MAX = 10_000_000_000;
const RANG_MAX = 15;
const NIVEAU_MAX = 200;
const OBUS_MAX = 100_000;

/** Bornes d'une date plausible, en secondes (2017 a 2096). */
const INSTANT_MIN_S = 1_500_000_000;
const INSTANT_MAX_S = 4_000_000_000;

const MODULES = Object.freeze(["gun", "turret", "engine", "chassis", "radio"]);
const CLASSES = Object.freeze(["lightTank", "mediumTank", "heavyTank", "AT-SPG", "SPG"]);
/** Nom dans le fichier du mod → nom rendu a la page. */
const VRAI_FAUX = Object.freeze({
  isPremium: "premium",
  isElite: "elite",
  isRented: "loue",
  isFavorite: "favori",
  isCrewFull: "equipageComplet",
});

// ---- ou chercher ----------------------------------------------------

/**
 * @param {string | undefined | null} appData dossier « Roaming » du compte (`%APPDATA%`)
 * @returns {string | null}
 */
function fichierDuGarage(appData) {
  if (typeof appData !== "string" || !path.isAbsolute(appData)) return null;
  return path.join(appData, ...SOUS_DOSSIER, NOM_DU_FICHIER);
}

// ---- crible ---------------------------------------------------------

const estObjet = (valeur) => valeur !== null && typeof valeur === "object" && !Array.isArray(valeur);
const texte = (valeur) => (typeof valeur === "string" && TEXTE_SUR.test(valeur) ? valeur : null);
const vraiFaux = (valeur) => (typeof valeur === "boolean" ? valeur : null);

function entier(valeur, max) {
  return Number.isSafeInteger(valeur) && valeur >= 0 && valeur <= max ? valeur : null;
}

/** Un module, un equipement, un consommable ou un obus. `null` : emplacement vide ou illisible. */
function objet(brut, avecNombre) {
  if (!estObjet(brut)) return null;
  const id = entier(brut.id, IDENTIFIANT_MAX);
  if (id === null || id === 0) return null;
  const lu = { id, nom: texte(brut.nom) };
  if (avecNombre) lu.nombre = entier(brut.nombre, OBUS_MAX);
  return lu;
}

/** Une liste d'emplacements, vides compris ; `null` si ce n'est pas une liste. */
function emplacements(brut, avecNombre = false) {
  if (!Array.isArray(brut) || brut.length > EMPLACEMENTS_MAX) return null;
  return brut.map((element) => objet(element, avecNombre));
}

function membre(brut) {
  if (!estObjet(brut)) return null;
  const competences =
    Array.isArray(brut.competences) && brut.competences.length <= COMPETENCES_MAX
      ? brut.competences.flatMap((c) => {
          const nom = estObjet(c) ? texte(c.nom) : null;
          return nom === null ? [] : [{ nom, niveau: entier(c.niveau, NIVEAU_MAX) }];
        })
      : null;
  return { role: texte(brut.role), niveau: entier(brut.niveau, NIVEAU_MAX), competences };
}

function equipage(brut) {
  if (!Array.isArray(brut) || brut.length > EQUIPAGE_MAX) return null;
  return brut.map(membre);
}

function modifications(brut) {
  if (!estObjet(brut)) return null;
  const actives =
    Array.isArray(brut.actives) && brut.actives.length <= MODIFICATIONS_MAX
      ? brut.actives.map((n) => entier(n, IDENTIFIANT_MAX))
      : null;
  return {
    avancement: texte(brut.avancement),
    actives: actives && actives.every((n) => n !== null) ? actives : null,
  };
}

function char(brut) {
  if (!estObjet(brut)) return null;
  const id = entier(brut.id, IDENTIFIANT_MAX);
  if (id === null || id === 0) return null;
  const classe = texte(brut.classe);
  const lu = {
    id,
    nom: texte(brut.nom),
    rang: entier(brut.niveau, RANG_MAX),
    classe: CLASSES.includes(classe) ? classe : null,
    modules: Object.fromEntries(MODULES.map((nom) => [nom, objet(estObjet(brut.modules) ? brut.modules[nom] : null, false)])),
    equipements: emplacements(brut.equipements),
    consommables: emplacements(brut.consommables),
    directives: emplacements(brut.directives),
    obus: emplacements(brut.obus, true),
    modifications: modifications(brut.modifications),
    equipage: equipage(brut.equipage),
  };
  for (const [source, cible] of Object.entries(VRAI_FAUX)) lu[cible] = vraiFaux(brut[source]);
  return lu;
}

/**
 * @param {unknown} brut contenu du fichier du mod
 * @returns {object | null} `{ quand, version, tronque, chars }`, ou `null` si ce n'est pas un garage
 */
function construireGarage(brut) {
  if (!estObjet(brut) || brut.format !== FORMAT || brut.mod !== ID_MOD) return null;
  if (typeof brut.version !== "string" || !FORME_VERSION.test(brut.version)) return null;
  if (!Number.isSafeInteger(brut.ecritLe) || brut.ecritLe < INSTANT_MIN_S || brut.ecritLe > INSTANT_MAX_S) return null;
  if (!Array.isArray(brut.chars)) return null;

  const vus = new Set();
  const chars = [];
  for (const element of brut.chars) {
    const lu = char(element);
    if (lu === null || vus.has(lu.id)) continue;
    vus.add(lu.id);
    chars.push(lu);
  }
  chars.sort((a, b) => a.id - b.id);
  return {
    quand: new Date(brut.ecritLe * 1000).toISOString(),
    version: brut.version,
    tronque: brut.tronque === true || chars.length > CHARS_ENVOYES_MAX,
    chars: chars.slice(0, CHARS_ENVOYES_MAX),
  };
}

// ---- lecture --------------------------------------------------------

/**
 * Lit le fichier du mod. Ne jette jamais.
 *
 * @returns {{ etat: "lu", garage: object } | { etat: "absent" | "illisible" | "forme" }}
 */
function lireGarage(chemin) {
  let contenu;
  try {
    if (fs.statSync(chemin).size > TAILLE_MAX_OCTETS) return { etat: "forme" };
    contenu = JSON.parse(fs.readFileSync(chemin, "utf8"));
  } catch (erreur) {
    return { etat: erreur?.code === "ENOENT" ? "absent" : "illisible" };
  }
  const garage = construireGarage(contenu);
  return garage ? { etat: "lu", garage } : { etat: "forme" };
}

/**
 * Un lecteur qui ne relit le fichier que s'il a change (date et taille).
 *
 * Un fichier illisible pour un instant (ecriture en cours, antivirus) ne
 * fait pas oublier le dernier garage lu ; un fichier absent ou d'une
 * autre forme, si.
 *
 * @param {string | null} chemin
 * @returns {() => object | null} le garage, ou `null`
 */
function creerLecteurDuGarage(chemin) {
  let marque = null;
  let garage = null;
  return () => {
    if (typeof chemin !== "string") return null;
    let etat;
    try {
      etat = fs.statSync(chemin);
    } catch (erreur) {
      if (erreur?.code === "ENOENT") {
        marque = null;
        garage = null;
      }
      return garage;
    }
    const nouvelle = `${etat.mtimeMs}:${etat.size}`;
    if (nouvelle === marque) return garage;
    const lecture = lireGarage(chemin);
    if (lecture.etat === "illisible") return garage;
    marque = nouvelle;
    garage = lecture.etat === "lu" ? lecture.garage : null;
    return garage;
  };
}

module.exports = {
  CHARS_ENVOYES_MAX,
  CLASSES,
  MODULES,
  NOM_DU_FICHIER,
  construireGarage,
  creerLecteurDuGarage,
  fichierDuGarage,
  lireGarage,
};
