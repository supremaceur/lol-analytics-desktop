// ============================================================
// DRAFTELYX — World of Tanks : quels mods Draftelyx sont poses dans le jeu
// ============================================================
//
// Phase 5 (pack de mods), lot 2 : LECTURE SEULE. Ce fichier regarde le
// dossier `mods` d'une installation reconnue et dit quels paquets
// Draftelyx s'y trouvent. Il n'ecrit rien, ne supprime rien, n'ouvre
// aucun paquet : il lit des NOMS de fichiers et leur taille.
//
// Un mod se pose dans `mods/<version du jeu>/`. Quand le jeu se met a
// jour, il cree un nouveau dossier et les mods restent dans l'ancien :
// d'ou `courant`, qui dit si le paquet est dans le dossier que le jeu
// charge aujourd'hui.
//
// ⚠️ Le nom du dossier courant est lu dans `paths.xml`. Sa forme
// (`./mods/2.4.2.1`) vient de la documentation des paquets, pas d'un
// fichier relu sur un vrai poste : si elle manque, on retombe sur le
// dossier qui porte la version du jeu, et sinon sur « inconnu ».
//
// Rien ici ne sort du poste sous une autre forme que celle de
// `releverMods` : ni chemin, ni nom de fichier d'un mod tiers.

const fs = require("node:fs");
const path = require("node:path");

/** `fr.draftelyx.<identifiant>_<version>.wotmod` — la forme de nos paquets. */
const NOM_DE_PAQUET = /^fr\.draftelyx\.([a-z0-9_]{1,40})_(\d{1,4}\.\d{1,4}\.\d{1,4})\.wotmod$/;
const NOM_DE_DOSSIER = /^\d{1,4}(?:\.\d{1,6}){1,4}$/;
const DOSSIERS_MAX = 40;
const FICHIERS_MAX = 2000;
const MODS_MAX = 32;
const TAILLE_MAX_PATHS = 256 * 1024;

/**
 * Le dossier de mods que le jeu charge, d'apres `paths.xml`.
 *
 * @param {unknown} xml contenu de `paths.xml`
 * @returns {string | null}
 */
function dossierCourant(xml) {
  if (typeof xml !== "string") return null;
  const trouve = /<Path[^>]*>\s*\.[\\/]mods[\\/]([0-9][0-9.]{0,24})\s*<\/Path>/i.exec(xml);
  return trouve && NOM_DE_DOSSIER.test(trouve[1]) ? trouve[1] : null;
}

/** Compare deux numeros a points ; negatif si `a` est plus ancien. */
function comparerVersions(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const ecart = (x[i] ?? 0) - (y[i] ?? 0);
    if (ecart !== 0) return ecart;
  }
  return 0;
}

function listerDossier(dossier) {
  try {
    return fs
      .readdirSync(dossier, { withFileTypes: true })
      .slice(0, FICHIERS_MAX)
      .map((entree) => {
        const estDossier = entree.isDirectory();
        let octets = null;
        if (entree.isFile()) {
          try {
            octets = fs.statSync(path.join(dossier, entree.name)).size;
          } catch {
            octets = null;
          }
        }
        return { nom: entree.name, estDossier, octets };
      });
  } catch {
    return [];
  }
}

function lireTexte(chemin) {
  try {
    const etat = fs.statSync(chemin);
    if (!etat.isFile() || etat.size > TAILLE_MAX_PATHS) return null;
    return fs.readFileSync(chemin, "utf8");
  } catch {
    return null;
  }
}

/**
 * Les mods Draftelyx d'une installation.
 *
 * @param {{ racine: string, version?: string | null, royaume?: string | null }} installation
 * @param {object} [acces] pour les tests
 * @param {(dossier: string) => { nom: string, estDossier: boolean, octets: number | null }[]} [acces.lister]
 * @param {(chemin: string) => string | null} [acces.lire]
 * @returns {{
 *   version: string | null, royaume: string | null, dossier: string | null,
 *   draftelyx: { id: string, version: string, courant: boolean, octets: number | null }[],
 *   autres: number,
 * }}
 */
function releverMods(installation, { lister = listerDossier, lire = lireTexte } = {}) {
  const racineDesMods = path.join(installation.racine, "mods");
  const dossiers = lister(racineDesMods)
    .filter((entree) => entree.estDossier && NOM_DE_DOSSIER.test(entree.nom))
    .map((entree) => entree.nom)
    .sort(comparerVersions)
    .slice(-DOSSIERS_MAX);

  const declare = dossierCourant(lire(path.join(installation.racine, "paths.xml")));
  const courant =
    declare ?? (typeof installation.version === "string" && dossiers.includes(installation.version) ? installation.version : null);

  /** @type {Map<string, { id: string, version: string, courant: boolean, octets: number | null }>} */
  const parId = new Map();
  let autres = 0;
  // Du plus ancien au plus recent : le dernier vu l'emporte, et le
  // dossier courant passe en dernier pour l'emporter sur tous.
  const ordre = [...dossiers.filter((d) => d !== courant), ...(courant && dossiers.includes(courant) ? [courant] : [])];
  for (const dossier of ordre) {
    const estCourant = dossier === courant;
    for (const fichier of lister(path.join(racineDesMods, dossier))) {
      if (fichier.estDossier || !fichier.nom.toLowerCase().endsWith(".wotmod")) continue;
      const paquet = NOM_DE_PAQUET.exec(fichier.nom);
      if (!paquet) {
        if (estCourant) autres += 1;
        continue;
      }
      const [, id, version] = paquet;
      const deja = parId.get(id);
      // Dans un meme dossier, la version la plus haute est celle que l'on montre.
      if (deja && deja.courant === estCourant && comparerVersions(deja.version, version) > 0) continue;
      const octets = Number.isSafeInteger(fichier.octets) && fichier.octets >= 0 ? fichier.octets : null;
      parId.set(id, { id, version, courant: estCourant, octets });
    }
  }

  return {
    version: installation.version ?? null,
    royaume: installation.royaume ?? null,
    dossier: courant,
    draftelyx: [...parId.values()].sort((a, b) => a.id.localeCompare(b.id)).slice(0, MODS_MAX),
    autres,
  };
}

module.exports = { MODS_MAX, NOM_DE_DOSSIER, NOM_DE_PAQUET, comparerVersions, dossierCourant, releverMods };
