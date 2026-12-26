// =====================================================================
// DRAFTELYX — F1 Manager 2024 : poser et retirer NOS paks dans le jeu
// =====================================================================
//
// Chantier F1M, decembre 2026, a la demande du proprietaire (26 dec.
// 2026 : « meme systeme que WoWs/WoT pour l'installation »). C'est le
// SEUL fichier du dossier `f1m/` qui ecrit dans le dossier du jeu,
// dans cette limite exacte :
//
//   - uniquement dans `F1Manager24\Content\Paks\` de l'installation ;
//   - uniquement des fichiers `zz_draftelyx_<id>_P.pak|.ucas|.utoc` ;
//   - jamais un fichier d'un autre auteur, jamais un autre dossier,
//     jamais pendant que le jeu tourne (il monte les paks au demarrage
//     et un retrait a chaud le laisserait sans fichier ouvert).
//
// Un mod = un paquet de 1 a 3 fichiers (le HUD n'a qu'un .pak, les
// mods de donnees un triplet .pak/.ucas/.utoc). Retirer = supprimer
// ces fichiers : le jeu revient a l'identique, rien d'autre ne change.
//
// Garde-fous, comme pour World of Tanks :
//   - un fichier n'est pose que si sa taille et son empreinte SHA-256
//     sont celles du manifeste embarque, et il est relu apres ecriture ;
//   - ecriture dans un fichier temporaire puis renommage ;
//   - le dossier des paks doit etre un VRAI dossier, pas un lien.
//
// Tout rend `{ ok: true, ... }` ou `{ ok: false, motif }` : jamais
// d'exception vers la page, jamais un chemin dans la reponse.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { DELAI_TASKLIST_MS, TASKLIST, executer } = require("../wot/agent");
const { lireJson } = require("../wot/fichier-json");
const { DOSSIER_PAKS } = require("./installation");

const NOM_DE_FICHIER = /^zz_draftelyx_([a-z0-9_]{1,40})_P\.(pak|ucas|utoc)$/;
const ID_DE_MOD = /^[a-z0-9_]{1,40}$/;
const EMPREINTE = /^[0-9a-f]{64}$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

const TAILLE_MAX_FICHIER = 8 * 1024 * 1024;
const SUFFIXE_TEMPORAIRE = ".tmp-draftelyx";
const FICHIER_MANIFESTE = "manifeste.json";
/** Les paquets embarques dans l'application. */
const DOSSIER_PAQUETS = path.join(__dirname, "paquets");

/** Le jeu dans la liste des processus ; le doute vaut « ouvert ». */
const ARGUMENTS_TASKLIST = ["/FI", "IMAGENAME eq F1Manager24*", "/FO", "CSV", "/NH"];
const PROCESSUS = /^"F1Manager24[^"]*"/i;

const empreinte = (contenu) => crypto.createHash("sha256").update(contenu).digest("hex");

function analyserProcessus(sortie) {
  return String(sortie)
    .split(/\r?\n/)
    .filter((ligne) => PROCESSUS.test(ligne.trim()));
}

async function jeuOuvert() {
  try {
    return analyserProcessus(await executer(TASKLIST, ARGUMENTS_TASKLIST, DELAI_TASKLIST_MS)).length > 0;
  } catch {
    return true;
  }
}

function estVraiDossier(chemin) {
  try {
    return fs.lstatSync(chemin).isDirectory();
  } catch {
    return false;
  }
}

function motifDErreur(erreur) {
  return ["EBUSY", "EPERM", "EACCES"].includes(erreur?.code) ? "fichier-verrouille" : "ecriture-impossible";
}

/**
 * Les paquets que cette application sait poser, lus du manifeste
 * embarque. Une entree invalide est ignoree, pas corrigee.
 * @param {string} [dossierPaquets] remplacable pour les essais
 */
function paquets(dossierPaquets = DOSSIER_PAQUETS) {
  const manifeste = lireJson(path.join(dossierPaquets, FICHIER_MANIFESTE));
  const liste = Array.isArray(manifeste?.paquets) ? manifeste.paquets : [];
  return liste.flatMap((p) => {
    if (!ID_DE_MOD.test(p?.id ?? "") || !VERSION.test(p?.version ?? "")) return [];
    const fichiers = Array.isArray(p.fichiers) ? p.fichiers : [];
    if (fichiers.length < 1 || fichiers.length > 3) return [];
    const lus = fichiers.flatMap((f) => {
      const nom = NOM_DE_FICHIER.exec(f?.nom ?? "");
      if (!nom || nom[1] !== p.id || !EMPREINTE.test(f.sha256 ?? "")) return [];
      if (!Number.isSafeInteger(f.octets) || f.octets <= 0 || f.octets > TAILLE_MAX_FICHIER) return [];
      return [{ nom: f.nom, octets: f.octets, sha256: f.sha256 }];
    });
    if (lus.length !== fichiers.length) return [];
    return [{ id: p.id, version: p.version, fichiers: lus }];
  });
}

/** Le dossier des paks d'une installation, verifie. */
function cible(installation) {
  if (typeof installation?.racine !== "string" || !path.isAbsolute(installation.racine)) {
    return { ok: false, motif: "client-introuvable" };
  }
  const chemin = path.join(installation.racine, DOSSIER_PAKS);
  if (!estVraiDossier(chemin)) return { ok: false, motif: "dossier-paks-absent" };
  return { ok: true, chemin };
}

/** NOS fichiers presents dans le dossier des paks — eux seuls. */
function nosFichiers(dossier) {
  let noms;
  try {
    noms = fs.readdirSync(dossier);
  } catch {
    return [];
  }
  return noms.flatMap((nom) => {
    const lu = NOM_DE_FICHIER.exec(nom);
    return lu ? [{ nom, id: lu[1] }] : [];
  });
}

/**
 * L'etat d'un mod dans une installation : `installe` quand chaque
 * fichier du paquet est present avec la bonne empreinte, `a-reparer`
 * quand il en manque ou qu'un fichier differe, `absent` sinon.
 */
function etatDuMod(paquet, dossierPaks) {
  const presents = nosFichiers(dossierPaks).filter((f) => f.id === paquet.id);
  if (presents.length === 0) return "absent";
  let identiques = 0;
  for (const fichier of paquet.fichiers) {
    let contenu;
    try {
      contenu = fs.readFileSync(path.join(dossierPaks, fichier.nom));
    } catch {
      continue;
    }
    if (contenu.length === fichier.octets && empreinte(contenu) === fichier.sha256) identiques += 1;
  }
  return identiques === paquet.fichiers.length && presents.length === paquet.fichiers.length ? "installe" : "a-reparer";
}

function poser(dossier, nom, contenu, attendue, ecrire) {
  const destination = path.join(dossier, nom);
  const temporaire = destination + SUFFIXE_TEMPORAIRE;
  try {
    ecrire(temporaire, contenu);
    if (empreinte(fs.readFileSync(temporaire)) !== attendue) {
      throw Object.assign(new Error("relecture differente"), { code: "DRAFTELYX_RELECTURE" });
    }
    fs.renameSync(temporaire, destination);
  } catch (erreur) {
    fs.rmSync(temporaire, { force: true });
    throw erreur;
  }
}

/**
 * Pose ou retire UN mod dans UNE installation, jeu deja verifie ferme
 * par `agir`. Installer repose tous les fichiers du paquet, ce qui
 * repare aussi un mod abime ; retirer supprime nos fichiers du mod.
 */
function faire({ action, paquet, dossierPaks, dossierPaquets, ecrire }) {
  if (action === "retirer") {
    const presents = nosFichiers(dossierPaks).filter((f) => f.id === paquet.id);
    if (presents.length === 0) return { ok: false, motif: "mod-absent" };
    for (const fichier of presents) fs.unlinkSync(path.join(dossierPaks, fichier.nom));
    return { ok: true };
  }
  const contenus = [];
  for (const fichier of paquet.fichiers) {
    let contenu;
    try {
      contenu = fs.readFileSync(path.join(dossierPaquets, fichier.nom));
    } catch {
      return { ok: false, motif: "paquet-corrompu" };
    }
    if (contenu.length !== fichier.octets || empreinte(contenu) !== fichier.sha256) {
      return { ok: false, motif: "paquet-corrompu" };
    }
    contenus.push([fichier, contenu]);
  }
  // Un reste d'essai interrompu ne doit pas survivre a la pose.
  for (const [fichier, contenu] of contenus) poser(dossierPaks, fichier.nom, contenu, fichier.sha256, ecrire);
  return { ok: true, version: paquet.version };
}

/**
 * L'action demandee par la page, sur toutes les installations. Refuse
 * d'ecrire quand le jeu tourne. `ouvert` et `ecrire` sont remplacables
 * pour les essais.
 * @param {object} p
 * @param {string} p.id
 * @param {"installer" | "retirer"} p.action
 * @param {{ racine: string }[]} p.installations
 * @param {(message: string) => void} p.journal
 * @param {() => Promise<boolean>} [p.ouvert]
 * @param {(chemin: string, contenu: Buffer) => void} [p.ecrire]
 */
async function agir({ id, action, installations, journal, ouvert = jeuOuvert, ecrire = fs.writeFileSync, dossierPaquets = DOSSIER_PAQUETS }) {
  if (installations.length === 0) return { ok: false, motif: "client-introuvable" };
  const paquet = paquets(dossierPaquets).find((p) => p.id === id);
  if (!paquet) return { ok: false, motif: "paquet-inconnu" };
  if (await ouvert()) return { ok: false, motif: "jeu-ouvert" };
  for (const installation of installations) {
    const lieu = cible(installation);
    if (!lieu.ok) return lieu;
    let resultat;
    try {
      resultat = faire({ action, paquet, dossierPaks: lieu.chemin, dossierPaquets, ecrire });
    } catch (erreur) {
      journal(`f1m: mod ${id}, ${action} impossible (${erreur?.code || "erreur"})`);
      resultat = { ok: false, motif: erreur?.code === "DRAFTELYX_RELECTURE" ? "ecriture-incomplete" : motifDErreur(erreur) };
    }
    if (!resultat.ok) return resultat;
  }
  journal(`f1m: mod ${id} ${action === "installer" ? `pose (${paquet.version})` : "retire"}`);
  return { ok: true, version: paquet.version };
}

/** Ce que la page recoit : ni chemin, ni empreinte. */
function resumerMods(installations, dossierPaquets = DOSSIER_PAQUETS) {
  return paquets(dossierPaquets).map((paquet) => {
    const etats = installations.map((installation) => {
      const lieu = cible(installation);
      return lieu.ok ? etatDuMod(paquet, lieu.chemin) : "client-introuvable";
    });
    const etat = etats.length === 0 ? "client-introuvable" : etats.includes("a-reparer") ? "a-reparer" : etats.includes("absent") ? "absent" : etats[0];
    return { id: paquet.id, version: paquet.version, octets: paquet.fichiers.reduce((somme, f) => somme + f.octets, 0), etat };
  });
}

const estUnMod = (id, dossierPaquets = DOSSIER_PAQUETS) =>
  typeof id === "string" && ID_DE_MOD.test(id) && paquets(dossierPaquets).some((p) => p.id === id);

module.exports = {
  ARGUMENTS_TASKLIST,
  DOSSIER_PAQUETS,
  FICHIER_MANIFESTE,
  NOM_DE_FICHIER,
  agir,
  analyserProcessus,
  empreinte,
  estUnMod,
  etatDuMod,
  jeuOuvert,
  paquets,
  resumerMods,
};
