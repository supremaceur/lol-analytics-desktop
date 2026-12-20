// =====================================================================
// DRAFTELYX — World of Warships : le mod des parties quittees
// =====================================================================
//
// Le replay d'une bataille quittee avant la fin n'a pas de resultats. Le
// jeu, lui, les recoit quand la bataille se termine : le mod
// (`mod/parties-quittees.py`) les ecrit dans SON dossier, et ce fichier
// les relit. Demande du proprietaire, 16 decembre 2026.
//
// Pose, dans `bin\<build>\res_mods\` (garde-fous : `res-mods.js`) :
//   - `PnFMods\DraftelyxResultats\Main.py`, a nous ;
//   - `PnFModsLoader.py`, fichier VIDE que le jeu cherche avant de charger
//     un mod Python : cree s'il manque, jamais modifie.
//
// ⚠️ DONNEES DE TIERS. Le mod n'ecrit deja que la ligne du joueur ; rien ne
// sort d'ici que des nombres nommes, son pseudonyme ne servant qu'a
// ecarter un autre compte du meme PC.

const fs = require("node:fs");
const path = require("node:path");

const { estObjet } = require("../wot/replay");
const { empreinte } = require("./batailles");
const { texte } = require("./mods-distants");
const { dossierDuClient, ecrire, lire } = require("./res-mods");

const ID = "parties-quittees";
const VERSION = "0.1.0";
const SOURCE = path.join(__dirname, "mod", "parties-quittees.py");
const NOM_RESULTATS = /^resultats-(\d{9,14})-\d{6,12}\.json$/;
const FICHIERS_MAX = 200;
const VALEURS_MAX = 1200;
const NOM_DE_VALEUR = /^\w{1,60}$/;
const VALEUR_MAX = 1e12;
/** Le jeu date la bataille ~30 s apres le debut du replay : meme marge que le site. */
const ECART_DEBUT_MS = { min: -30_000, max: 150_000 };

function chemins(client) {
  const resMods = path.join(client, "res_mods");
  const dossier = path.join(resMods, "PnFMods", "DraftelyxResultats");
  return { dossier, programme: path.join(dossier, "Main.py"), chargeur: path.join(resMods, "PnFModsLoader.py") };
}

/** @returns {"absent" | "installe" | "a-remettre" | "client-introuvable"} */
function etat(installation) {
  const client = dossierDuClient(installation);
  if (!client) return "client-introuvable";
  try {
    const { programme, chargeur } = chemins(client);
    const present = lire(programme);
    if (present === null) return "absent";
    return present === texte(ID, "py") && lire(chargeur) !== null ? "installe" : "a-remettre";
  } catch {
    return "a-remettre";
  }
}

function installer(installation) {
  const client = dossierDuClient(installation);
  if (!client) return { ok: false, motif: "client-introuvable" };
  const { programme, chargeur } = chemins(client);
  ecrire(client, programme, texte(ID, "py"));
  if (lire(chargeur) === null) ecrire(client, chargeur, "");
  return { ok: true };
}

/** Retire le mod et ses resultats ; le chargeur reste des qu'un autre mod peut s'en servir. */
function retirer(installation) {
  const client = dossierDuClient(installation);
  if (!client) return { ok: false, motif: "client-introuvable" };
  const { dossier, programme, chargeur } = chemins(client);
  if (lire(programme) !== null) fs.rmSync(programme);
  // `Main.pyc` : copie compilee que Python peut laisser a cote.
  for (const nom of nomsDuDossier(dossier)) {
    if (NOM_RESULTATS.test(nom) || nom === "Main.pyc") fs.rmSync(path.join(dossier, nom), { force: true });
  }
  try {
    fs.rmdirSync(dossier);
    fs.rmdirSync(path.dirname(dossier));
    if (lire(chargeur) === "") fs.rmSync(chargeur);
  } catch {
    // Absent, ou pas vide : on le laisse.
  }
  return { ok: true };
}

function nomsDuDossier(dossier) {
  try {
    return fs.lstatSync(dossier).isSymbolicLink() ? [] : fs.readdirSync(dossier);
  } catch {
    return [];
  }
}

/** Nombre fini, sinon `null` ; un vrai/faux compte pour 1 ou 0. */
function nombre(v) {
  if (typeof v === "boolean") return Number(v);
  return typeof v === "number" && Number.isFinite(v) && Math.abs(v) < VALEUR_MAX ? v : null;
}

/**
 * Nombres d'un objet, a plat : `{ a: { b: 1 }, c: [2] }` donne `a.b` et `c.0`.
 * @param {unknown} objet
 */
function aplatir(objet, profondeur = 3, prefixe = "", sortie = {}) {
  if (!estObjet(objet) && !Array.isArray(objet)) return sortie;
  for (const [nom, v] of Object.entries(objet)) {
    if (!NOM_DE_VALEUR.test(nom) || Object.keys(sortie).length >= VALEURS_MAX) continue;
    const n = nombre(v);
    if (n !== null) sortie[prefixe + nom] = n;
    else if (profondeur > 1) aplatir(v, profondeur - 1, `${prefixe}${nom}.`, sortie);
  }
  return sortie;
}

/**
 * @param {unknown} brut contenu d'un fichier du mod
 * @returns {{ debut: number, idNavire: number, joueur: string | null, moi: object, commun: object, prive: object } | null}
 */
function lireFin(brut) {
  if (!estObjet(brut)) return null;
  const moi = aplatir(brut.moi, 1);
  const commun = aplatir(brut.commun, 1);
  const recu = Date.parse(brut.recu);
  const idNavire = moi.vehicle_type_id;
  if (!Number.isSafeInteger(idNavire) || idNavire <= 0 || !Number.isFinite(recu)) return null;
  // Sans date du serveur : recu a la fin, moins la duree.
  const debut =
    commun.start_dt > 1e9 ? commun.start_dt * 1000 : commun.duration_sec > 0 ? recu - commun.duration_sec * 1000 : null;
  if (debut === null) return null;
  return { debut, idNavire, joueur: empreinte(brut.joueur), moi, commun, prive: aplatir(brut.prive) };
}

/** Relit les fichiers du mod ; chacun une seule fois tant qu'il ne change pas. */
function creerLecteurDesFins() {
  /** @type {Map<string, { etat: string, fin: ReturnType<typeof lireFin> }>} */
  let connues = new Map();

  function lireTout(installations) {
    const suivantes = new Map();
    for (const installation of installations) {
      const client = dossierDuClient(installation);
      if (!client) continue;
      const { dossier } = chemins(client);
      const noms = nomsDuDossier(dossier).filter((nom) => NOM_RESULTATS.test(nom)).sort().slice(-FICHIERS_MAX);
      for (const nom of noms) {
        const chemin = path.join(dossier, nom);
        try {
          const infos = fs.lstatSync(chemin);
          const etatDuFichier = `${infos.mtimeMs}:${infos.size}`;
          const connue = connues.get(chemin);
          if (connue?.etat === etatDuFichier) suivantes.set(chemin, connue);
          // Illisible un instant, car en cours d'ecriture : relu au prochain passage.
          else suivantes.set(chemin, { etat: etatDuFichier, fin: lireFin(JSON.parse(lire(chemin))) });
        } catch {
          continue;
        }
      }
    }
    connues = suivantes;
    return [...suivantes.values()].flatMap(({ fin }) => (fin ? [fin] : []));
  }

  return { lire: lireTout };
}

/**
 * Ajoute `fin` aux batailles dont le replay n'a pas de resultats.
 * @param {object[]} batailles
 * @param {NonNullable<ReturnType<typeof lireFin>>[]} fins
 */
function joindreLesFins(batailles, fins) {
  if (fins.length === 0) return batailles;
  return batailles.map((bataille) => {
    if (bataille.resultats) return bataille;
    const debut = Date.parse(bataille.debut);
    const siennes = fins.filter(
      (f) =>
        f.idNavire === bataille.idNavire &&
        f.debut - debut >= ECART_DEBUT_MS.min &&
        f.debut - debut <= ECART_DEBUT_MS.max &&
        (f.joueur === null || bataille.joueur === null || f.joueur === bataille.joueur)
    );
    if (siennes.length !== 1) return bataille;
    const { debut: debutServeur, moi, commun, prive } = siennes[0];
    return { ...bataille, fin: { debut: debutServeur, moi, commun, prive } };
  });
}

module.exports = { ID, SOURCE, VERSION, creerLecteurDesFins, etat, installer, joindreLesFins, lireFin, retirer };
