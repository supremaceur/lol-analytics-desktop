// =====================================================================
// DRAFTELYX — World of Warships : ecrire dans `res_mods`, et la seulement
// =====================================================================
//
// `bin\<build>\res_mods` est le dossier que le jeu reserve aux mods : aucun
// fichier d'origine n'est touche. Il change a chaque mise a jour du jeu ; les
// mods sont alors a remettre.
//
// Garde-fous : vrais dossiers et pas des liens, ecriture par renommage,
// relecture apres.

const fs = require("node:fs");
const path = require("node:path");

const TAILLE_MAX = 1024 * 1024;
/** Pour le seul fichier d'interface des resultats (`gui/unbound/markup.xml`, 5,8 Mo en 15.11). */
const TAILLE_MAX_INTERFACE = 16 * 1024 * 1024;

/** Dossier `bin\<build>` du client installe, ou `null`. Le build est le dernier nombre de la version. */
function dossierDuClient({ racine, version }) {
  const build = /\.(\d{6,12})$/.exec(version)?.[1];
  if (!build) return null;
  const dossier = path.join(racine, "bin", build);
  return estVraiDossier(path.join(racine, "bin")) && estVraiDossier(dossier) ? dossier : null;
}

function estVraiDossier(chemin) {
  try {
    const infos = fs.lstatSync(chemin);
    return infos.isDirectory() && !infos.isSymbolicLink();
  } catch {
    return false;
  }
}

/** Octets gardes tels quels (`latin1`) : la liste d'un autre mod ressort identique. */
function lire(chemin, tailleMax = TAILLE_MAX) {
  try {
    const infos = fs.lstatSync(chemin);
    if (!infos.isFile() || infos.size > tailleMax) throw Object.assign(new Error("fichier inattendu"), { code: "INATTENDU" });
    return fs.readFileSync(chemin, "latin1");
  } catch (erreur) {
    if (erreur?.code === "ENOENT") return null;
    throw erreur;
  }
}

/** Cree chaque dossier manquant, et refuse de traverser un lien. */
function preparerDossier(base, dossier) {
  let courant = base;
  for (const morceau of path.relative(base, dossier).split(path.sep)) {
    courant = path.join(courant, morceau);
    if (!fs.existsSync(courant)) fs.mkdirSync(courant);
    if (!estVraiDossier(courant)) throw Object.assign(new Error("lien refuse"), { code: "LIEN" });
  }
}

function ecrire(client, chemin, contenu, tailleMax = TAILLE_MAX) {
  preparerDossier(client, path.dirname(chemin));
  const temporaire = `${chemin}.draftelyx.tmp`;
  try {
    fs.writeFileSync(temporaire, contenu, "latin1");
    fs.renameSync(temporaire, chemin);
  } finally {
    fs.rmSync(temporaire, { force: true });
  }
  if (lire(chemin, tailleMax) !== contenu) throw Object.assign(new Error("relecture differente"), { code: "RELECTURE" });
}

module.exports = { TAILLE_MAX_INTERFACE, dossierDuClient, ecrire, estVraiDossier, lire };
