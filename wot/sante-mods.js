// ============================================================
// DRAFTELYX — World of Tanks : la sante de NOS mods, en lecture seule
// ============================================================
//
// Phase 6 (sante des mods), lot 2. Ce fichier ne fait que LIRE :
//
//   - nos paquets `fr.draftelyx.*.wotmod` dans `mods/` (leur contenu,
//     pour en prendre l'empreinte) ;
//   - la fin du journal du jeu (`game.log`, sinon `python.log`), dont il
//     ne garde QUE les lignes ecrites par nos mods.
//
// Il n'ecrit rien, ne supprime rien, n'ouvre aucun paquet d'un autre
// auteur (decision du proprietaire, 11 decembre 2026) et ne rend jamais
// une ligne du journal : seulement ce qu'il en a compris, dans une liste
// fermee de mots. Ni chemin, ni nom de fichier d'un mod tiers.
//
// Chaque controle rend un etat :
//   vert, orange, rouge, gris  -> comptent dans la pastille du mod ;
//   sans-objet, non-verifie, sans-code -> affiches, mais neutres.
// La pastille est le plus grave des etats qui comptent. Elle n'est verte
// que si chaque controle faisable a reellement ete fait : un mod que le
// jeu n'a pas encore charge depuis sa pose reste gris.
//
// ⚠️ Forme du journal : relue dans NOS sources, jamais dans un vrai
// `game.log` (voir ETUDE-PHASE-6.md, §1). Si le journal est complete
// d'un lancement a l'autre, une ancienne ligne « pret » peut masquer un
// chargement rate depuis : c'est pourquoi le vert n'est pas une garantie.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { CODES_MOD } = require("./codes-mods");
const { MODS_MAX, NOM_DE_DOSSIER, NOM_DE_PAQUET, comparerVersions, releverMods } = require("./mods");

const JOURNAUX = ["game.log", "python.log"];
// ⚠️ 12 decembre 2026 : seule la fin (512 Ko) du journal le plus recent
// etait lue. Or nos mods n'ecrivent qu'AU CHARGEMENT, donc au debut de la
// seance, et par `print`, que rien ne garantit dans `game.log` plutot que
// dans `python.log`. Sur le poste du proprietaire, quatre mods sur cinq
// restaient « non controles ». Les DEUX journaux sont donc lus, et sur
// une longueur bien plus grande, par morceaux.
const FIN_DU_JOURNAL = 64 * 1024 * 1024;
const MORCEAU = 1024 * 1024;
const TAILLE_MAX_PAQUET = 64 * 1024 * 1024;
const LIGNES_MAX = 4000;
const DOSSIERS_MAX = 40;

const LIGNE_DE_MOD = /\[fr\.draftelyx\.([a-z0-9_]{1,40}) (\d{1,4}\.\d{1,4}\.\d{1,4})\] (.{0,400})/;
const LIGNE_BATTLE_REPORT = /\[DRAFTELYX Battle Report\] (.{0,400})/;
/** Un paquet qui porte du code : c'est la que le jeu cherche ses mods. */
const MARQUE_DE_SCRIPT = Buffer.from("scripts/client/gui/mods/mod_");

const PRET = /^(?:pret\b|charge, version (\d{1,4}\.\d{1,4}\.\d{1,4}))/;
const ABANDON = /chargement abandonne|chargement impossible|mod inactif|le mod ne fait rien/;
const ERREUR = /(?:Error|Exception)\b|erreur|impossible|refuse|indisponible|inattendue|abandon/;

const GRAVITE = { vert: 0, gris: 1, orange: 2, rouge: 3 };

const empreinte = (contenu) => crypto.createHash("sha256").update(contenu).digest("hex");

function etatDuFichier(chemin) {
  try {
    const etat = fs.lstatSync(chemin);
    return etat.isFile() ? { octets: etat.size, modifie: etat.mtimeMs } : null;
  } catch {
    return null;
  }
}

function estVraiDossier(chemin) {
  try {
    return fs.lstatSync(chemin).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Nos lignes dans les `octets` derniers octets d'un fichier, lu par
 * morceaux : le fichier n'est jamais charge entier, et seules nos lignes
 * (deja reduites a ce que `lireLigne` en comprend) sont gardees.
 * Nos lignes sont en ASCII : `latin1` evite de couper un caractere.
 */
function nosLignesDe(chemin, taille, octets = FIN_DU_JOURNAL) {
  const depart = Math.max(0, taille - octets);
  const tampon = Buffer.alloc(Math.min(MORCEAU, Math.max(1, taille - depart)));
  const lignes = [];
  let reste = "";
  // Lu a partir du milieu du fichier, le premier morceau est une ligne coupee.
  let coupee = depart > 0;
  const garder = (ligne) => {
    if (coupee) {
      coupee = false;
      return;
    }
    const lue = lireLigne(ligne);
    if (lue) lignes.push(lue);
  };
  const descripteur = fs.openSync(chemin, "r");
  try {
    for (let position = depart; position < taille; ) {
      const lus = fs.readSync(descripteur, tampon, 0, Math.min(tampon.length, taille - position), position);
      if (lus <= 0) break;
      position += lus;
      const morceaux = (reste + tampon.toString("latin1", 0, lus)).split("\n");
      reste = morceaux.pop();
      // Une « ligne » sans fin (fichier binaire) ne doit pas grossir sans borne.
      if (reste.length > MORCEAU) reste = reste.slice(-1024);
      morceaux.forEach(garder);
      if (lignes.length > LIGNES_MAX * 2) lignes.splice(0, lignes.length - LIGNES_MAX);
    }
  } finally {
    fs.closeSync(descripteur);
  }
  if (reste) garder(reste);
  return lignes.slice(-LIGNES_MAX);
}

/**
 * Ce qu'une ligne du journal dit d'un de nos mods — ou `null` si elle
 * n'est pas de nous. Le texte de la ligne ne sort pas d'ici.
 *
 * @param {string} ligne
 * @returns {{ id: string, version: string | null, genre: "pret" | "abandon" | "erreur" | "info" } | null}
 */
function lireLigne(ligne) {
  let id;
  let version = null;
  let message;
  const deNous = LIGNE_DE_MOD.exec(ligne);
  if (deNous) {
    [, id, version, message] = deNous;
  } else {
    const battleReport = LIGNE_BATTLE_REPORT.exec(ligne);
    if (!battleReport) return null;
    id = "battle_report";
    message = battleReport[1];
  }
  const pret = PRET.exec(message);
  if (pret) return { id, version: version ?? pret[1] ?? null, genre: "pret" };
  if (ABANDON.test(message)) return { id, version, genre: "abandon" };
  return { id, version, genre: ERREUR.test(message) ? "erreur" : "info" };
}

/**
 * Nos lignes dans le journal du jeu.
 *
 * @param {string} racine dossier d'installation du jeu
 * @returns {{ fichier: string, modifie: number, lignes: ReturnType<typeof lireLigne>[] } | null}
 */
function lireJournal(racine, cache) {
  // Du plus ancien au plus recent : les lignes du plus recent comptent en dernier.
  const journaux = JOURNAUX.flatMap((fichier) => {
    const etat = etatDuFichier(path.join(racine, fichier));
    if (!etat) return [];
    const chemin = path.join(racine, fichier);
    const cle = `journal|${chemin}|${etat.octets}|${etat.modifie}`;
    let lignes = cache?.get(cle);
    if (!lignes) {
      try {
        lignes = nosLignesDe(chemin, etat.octets);
      } catch {
        return [];
      }
      if (cache) {
        if (cache.size > 200) cache.clear();
        cache.set(cle, lignes);
      }
    }
    return [{ fichier, ...etat, lignes }];
  }).sort((a, b) => a.modifie - b.modifie);
  if (journaux.length === 0) return null;
  // Le journal annonce a l'ecran est celui ou nos mods ecrivent, s'il y en a un.
  const parlants = journaux.filter((journal) => journal.lignes.length > 0);
  const montre = (parlants.length > 0 ? parlants : journaux).at(-1);
  return {
    fichier: montre.fichier,
    modifie: Math.max(...journaux.map((journal) => journal.modifie)),
    lignes: journaux.flatMap((journal) => journal.lignes).slice(-LIGNES_MAX),
  };
}

/** Nos paquets d'un dossier, avec leur taille et leur date. */
function nosPaquets(dossier) {
  let noms;
  try {
    noms = fs.readdirSync(dossier);
  } catch {
    return [];
  }
  return noms.flatMap((nom) => {
    const lu = NOM_DE_PAQUET.exec(nom);
    if (!lu) return [];
    const etat = etatDuFichier(path.join(dossier, nom));
    return etat ? [{ nom, id: lu[1], version: lu[2], chemin: path.join(dossier, nom), ...etat }] : [];
  });
}

/** Le contenu d'un de nos paquets : son empreinte, et s'il porte du code. */
function lirePaquet(paquet, cache) {
  const cle = `${paquet.chemin}|${paquet.octets}|${paquet.modifie}`;
  const connu = cache?.get(cle);
  if (connu) return connu;
  let lu = null;
  if (paquet.octets <= TAILLE_MAX_PAQUET) {
    try {
      const contenu = fs.readFileSync(paquet.chemin);
      lu = { sha256: empreinte(contenu), code: contenu.includes(MARQUE_DE_SCRIPT) };
    } catch {
      lu = null;
    }
  }
  if (lu && cache) {
    if (cache.size > 200) cache.clear();
    cache.set(cle, lu);
  }
  return lu;
}

function controleDuChargement({ paquet, lu, courant, journal }) {
  if (lu && !lu.code) return { etat: "sans-code", motif: "sans-code" };
  if (!courant) return { etat: "gris", motif: "ancien-dossier" };
  if (!journal) return { etat: "gris", motif: "pas-de-journal" };
  const lignes = journal.lignes.filter((l) => l.id === paquet.id);
  let dernier = -1;
  lignes.forEach((l, rang) => {
    if (l.genre === "pret" || l.genre === "abandon") dernier = rang;
  });
  if (dernier < 0) {
    return lignes.some((l) => l.genre === "erreur")
      ? { etat: "orange", motif: "erreurs", code: CODES_MOD.ERREUR_AU_JOURNAL }
      : { etat: "gris", motif: "pas-de-ligne" };
  }
  const chargement = lignes[dernier];
  // Une ligne d'une autre version, ou un journal plus ancien que la pose :
  // le jeu n'a pas ete relance depuis, on ne sait encore rien.
  if (chargement.version !== null && chargement.version !== paquet.version) return { etat: "gris", motif: "jeu-pas-relance" };
  if (journal.modifie < paquet.modifie) return { etat: "gris", motif: "jeu-pas-relance" };
  if (chargement.genre === "abandon") return { etat: "rouge", motif: "abandon", code: CODES_MOD.ERREUR_AU_JOURNAL };
  return lignes.slice(dernier + 1).some((l) => l.genre === "erreur")
    ? { etat: "orange", motif: "erreurs", code: CODES_MOD.ERREUR_AU_JOURNAL }
    : { etat: "vert", motif: "pret" };
}

function pastilleDe(controles) {
  let pire = null;
  for (const { etat } of controles) {
    if (!(etat in GRAVITE)) continue;
    if (pire === null || GRAVITE[etat] > GRAVITE[pire]) pire = etat;
  }
  return pire ?? "gris";
}

/**
 * Le diagnostic des mods Draftelyx d'une installation.
 *
 * @param {{ racine: string, version?: string | null, royaume?: string | null }} installation
 * @param {{ id: string, version: string, sha256: string }[]} paquets ce que l'application sait poser
 * @param {{ cache?: Map<string, unknown> }} [options]
 * @returns {{
 *   dossier: string | null,
 *   journal: { fichier: string, quand: string } | null,
 *   mods: { id: string, version: string, pastille: string, codes: string[],
 *           controles: { id: string, etat: string, motif: string, code: string | null }[] }[],
 * }}
 */
function diagnostiquer(installation, paquets, { cache } = {}) {
  const vide = { dossier: null, journal: null, mods: [] };
  if (typeof installation?.racine !== "string" || !path.isAbsolute(installation.racine)) return vide;
  const racineDesMods = path.join(installation.racine, "mods");
  const { dossier } = releverMods(installation);
  const cheminCourant = dossier !== null && NOM_DE_DOSSIER.test(dossier) ? path.join(racineDesMods, dossier) : null;
  const accessible = cheminCourant !== null && estVraiDossier(racineDesMods) && estVraiDossier(cheminCourant);

  const dansLeCourant = accessible ? nosPaquets(cheminCourant) : [];
  let ailleurs = [];
  try {
    ailleurs = fs
      .readdirSync(racineDesMods)
      .filter((nom) => NOM_DE_DOSSIER.test(nom) && nom !== dossier)
      .sort(comparerVersions)
      .slice(-DOSSIERS_MAX)
      .flatMap((nom) => nosPaquets(path.join(racineDesMods, nom)));
  } catch {
    ailleurs = [];
  }

  const lu = lireJournal(installation.racine, cache);
  const plusHaute = (liste) => liste.reduce((a, b) => (comparerVersions(a.version, b.version) >= 0 ? a : b));
  const ids = [...new Set([...dansLeCourant, ...ailleurs].map((p) => p.id))].sort().slice(0, MODS_MAX);

  const mods = ids.map((id) => {
    const ici = dansLeCourant.filter((p) => p.id === id);
    const courant = ici.length > 0;
    const paquet = plusHaute(courant ? ici : ailleurs.filter((p) => p.id === id));
    const embarque = paquets.find((p) => p.id === id) ?? null;
    const contenu = lirePaquet(paquet, cache);
    const controles = [];
    const ajouter = (idControle, resultat) => controles.push({ id: idControle, ...resultat });

    ajouter(
      "presence",
      courant ? { etat: "vert", motif: "dossier-courant" } : { etat: "orange", motif: "ancien-dossier", code: CODES_MOD.ANCIEN_DOSSIER },
    );

    const ecart = embarque ? comparerVersions(paquet.version, embarque.version) : null;
    ajouter(
      "version",
      ecart === 0 ? { etat: "vert", motif: "a-jour" } : ecart !== null && ecart < 0 ? { etat: "orange", motif: "depassee" } : { etat: "orange", motif: "inconnue" },
    );

    if (!contenu) ajouter("integrite", { etat: "gris", motif: "illisible" });
    else if (ecart !== 0) ajouter("integrite", { etat: "orange", motif: "version-inconnue" });
    else if (contenu.sha256 === embarque.sha256) ajouter("integrite", { etat: "vert", motif: "identique" });
    else ajouter("integrite", { etat: "rouge", motif: "differente", code: CODES_MOD.PAQUET_POSE_DIFFERENT });

    ajouter("doublon", ici.length > 1 ? { etat: "orange", motif: "plusieurs", code: CODES_MOD.DOUBLON } : { etat: "vert", motif: "unique" });
    ajouter("acces", accessible ? { etat: "vert", motif: "lisible" } : { etat: "rouge", motif: "dossier-absent", code: CODES_MOD.DOSSIER_ABSENT });
    ajouter("chargement", controleDuChargement({ paquet, lu: contenu, courant, journal: lu }));
    // Dits tels quels plutot que passes sous silence : nos mods n'ont
    // aucune dependance, et les paquets des autres ne sont pas ouverts.
    ajouter("dependances", { etat: "sans-objet", motif: "aucune" });
    ajouter("conflit", { etat: "non-verifie", motif: "paquets-tiers-non-ouverts" });

    return {
      id,
      version: paquet.version,
      pastille: pastilleDe(controles),
      codes: [...new Set(controles.flatMap((c) => (c.code ? [c.code] : [])))].sort(),
      controles: controles.map((c) => ({ id: c.id, etat: c.etat, motif: c.motif, code: c.code ?? null })),
    };
  });

  return {
    dossier: accessible ? dossier : null,
    journal: lu ? { fichier: lu.fichier, quand: new Date(lu.modifie).toISOString() } : null,
    mods,
  };
}

module.exports = { FIN_DU_JOURNAL, diagnostiquer, lireJournal, lireLigne, pastilleDe };
