// =====================================================================
// DRAFTELYX — F1 Manager 2024 : analyse du dossier Content\Paks
// =====================================================================
//
// Inventaire de TOUT le dossier des paks : fichiers du jeu (vanilla),
// mods Draftelyx (catalogue), mods tiers. Chaque mod tiers peut etre
// mis en quarantaine (deplace, jamais supprime) puis restaure — rien
// n'est destructif, les fichiers vanilla et Draftelyx sont proteges.
//
// Un « mod » = les fichiers .pak/.ucas/.utoc qui partagent un meme nom
// de base. Les categories sont devinees au nom (livrees, pneus, base
// de donnees...) pour signaler les chevauchements probables avec les
// mods Draftelyx installes.

const fs = require("node:fs");
const path = require("node:path");

const { DOSSIER_PAKS } = require("./installation");
const { NOM_DE_FICHIER, jeuOuvert } = require("./mods");

/** Fichiers du jeu lui-meme : intouchables. */
const VANILLA = /^(pakchunk\d|global\.)/i;

const EXTENSIONS = new Set([".pak", ".ucas", ".utoc"]);

/** Mots-cles -> categorie, pour reperer les chevauchements. */
const CATEGORIES = [
  [/livery|livree|skin/i, "livrees"],
  [/tyre|tire|pneu/i, "pneus"],
  [/chassis|skeleton|wheel|carbon|caranim/i, "modele-voiture"],
  [/database|\bdb\b/i, "base-de-donnees"],
  [/hud|standings|ui[ _]|leaderboard|panel|menu|loading|logo|titles/i, "interface"],
  [/audio|intro|sound/i, "audio"],
  [/helmet|casque|hat|cap/i, "casques-tenues"],
  [/suit|teamwear|glove/i, "casques-tenues"],
  [/drs/i, "drs"],
  [/overtake/i, "depassements"],
  [/dirtyair|dirty_air/i, "air-sale"],
  [/confidence/i, "confiance"],
  [/blueflag|flag/i, "drapeaux"],
  [/safetycar|sponsor|kerb|clock|track/i, "decor-circuit"],
];

/** Categorie de chaque mod Draftelyx, pour croiser avec les tiers. */
const CATEGORIES_DRAFTELYX = {
  tyres: "pneus",
  drs: "drs",
  overtake: "depassements",
  dirtyair: "air-sale",
  confidence: "confiance",
  blueflags: "drapeaux",
  hud: "interface",
};

function categoriser(nom) {
  for (const [motif, categorie] of CATEGORIES) {
    if (motif.test(nom)) return categorie;
  }
  return "autre";
}

/** Le dossier Paks de la premiere installation valide. */
function dossierDesPaks(installations) {
  for (const installation of installations ?? []) {
    if (typeof installation?.racine !== "string" || !path.isAbsolute(installation.racine)) continue;
    const chemin = path.join(installation.racine, DOSSIER_PAKS);
    try {
      if (fs.statSync(chemin).isDirectory()) return chemin;
    } catch {
      /* suivante */
    }
  }
  return null;
}

/**
 * Inventaire complet du dossier des paks.
 * Rend { ok, dossier, vanilla, mods, retires, autresFichiers } ou
 * { ok: false, motif }.
 */
function analyserPaks({ installations, dossierQuarantaine }) {
  const dossier = dossierDesPaks(installations);
  if (!dossier) return { ok: false, motif: "dossier-paks-absent" };

  let noms;
  try {
    noms = fs.readdirSync(dossier);
  } catch {
    return { ok: false, motif: "dossier-paks-absent" };
  }

  let vanilla = 0;
  const groupes = new Map();
  const autresFichiers = [];
  for (const nom of noms) {
    const extension = path.extname(nom).toLowerCase();
    if (VANILLA.test(nom)) {
      vanilla += 1;
      continue;
    }
    if (!EXTENSIONS.has(extension)) {
      if (autresFichiers.length < 20) autresFichiers.push(nom);
      continue;
    }
    const base = nom.slice(0, -extension.length);
    const groupe = groupes.get(base) ?? { fichiers: [], taille: 0, modifie: 0 };
    let infos = null;
    try {
      infos = fs.statSync(path.join(dossier, nom));
    } catch {
      continue;
    }
    groupe.fichiers.push(nom);
    groupe.taille += infos.size;
    groupe.modifie = Math.max(groupe.modifie, infos.mtimeMs);
    groupes.set(base, groupe);
  }

  // Categories occupees par les mods Draftelyx presents.
  const occupees = new Map(); // categorie -> nom du mod draftelyx
  for (const [base] of groupes) {
    const lu = NOM_DE_FICHIER.exec(`${base}.pak`);
    if (lu && CATEGORIES_DRAFTELYX[lu[1]]) occupees.set(CATEGORIES_DRAFTELYX[lu[1]], base);
  }

  const mods = [...groupes.entries()].map(([base, groupe]) => {
    const draftelyx = NOM_DE_FICHIER.test(`${base}.pak`);
    const categorie = draftelyx
      ? (CATEGORIES_DRAFTELYX[NOM_DE_FICHIER.exec(`${base}.pak`)[1]] ?? "autre")
      : categoriser(base);
    const avertissements = [];
    if (!draftelyx) {
      if (categorie === "base-de-donnees") avertissements.push("base-de-donnees");
      const occupant = occupees.get(categorie);
      if (occupant) avertissements.push(`chevauche:${occupant}`);
    }
    return {
      nom: base,
      origine: draftelyx ? "draftelyx" : "autre",
      categorie,
      fichiers: groupe.fichiers.length,
      taille: groupe.taille,
      modifie: new Date(groupe.modifie).toISOString(),
      avertissements,
    };
  }).sort((a, b) => (a.origine === b.origine ? a.nom.localeCompare(b.nom) : a.origine === "draftelyx" ? -1 : 1));

  let retires = [];
  try {
    retires = [...new Set(fs.readdirSync(dossierQuarantaine).map((n) => n.slice(0, -path.extname(n).length)))];
  } catch {
    /* pas encore de quarantaine */
  }

  return { ok: true, dossier, vanilla, mods, retires, autresFichiers };
}

/** Deplace un fichier meme entre disques (rename puis copie+suppression). */
function deplacer(source, destination) {
  try {
    fs.renameSync(source, destination);
  } catch {
    fs.copyFileSync(source, destination);
    fs.unlinkSync(source);
  }
}

/**
 * Met un mod tiers en quarantaine (retirer) ou l'en ressort
 * (restaurer). Refuse les fichiers vanilla, les mods Draftelyx
 * (geres par le catalogue) et tout nom qui sort du dossier.
 */
async function bougerPak({ action, nom, installations, dossierQuarantaine, ouvert = jeuOuvert }) {
  if (typeof nom !== "string" || !nom || nom !== path.basename(nom)) {
    return { ok: false, motif: "nom-invalide" };
  }
  if (VANILLA.test(nom) || NOM_DE_FICHIER.test(`${nom}.pak`)) return { ok: false, motif: "protege" };
  const dossier = dossierDesPaks(installations);
  if (!dossier) return { ok: false, motif: "dossier-paks-absent" };
  if (await ouvert()) return { ok: false, motif: "jeu-ouvert" };

  const [source, destination] = action === "restaurer"
    ? [dossierQuarantaine, dossier]
    : [dossier, dossierQuarantaine];
  fs.mkdirSync(dossierQuarantaine, { recursive: true });

  let noms;
  try {
    noms = fs.readdirSync(source).filter((n) => {
      const extension = path.extname(n).toLowerCase();
      return EXTENSIONS.has(extension) && n.slice(0, -extension.length) === nom;
    });
  } catch {
    return { ok: false, motif: "cible-inconnue" };
  }
  if (noms.length === 0) return { ok: false, motif: "cible-inconnue" };

  const deplaces = [];
  for (const n of noms) {
    deplacer(path.join(source, n), path.join(destination, n));
    deplaces.push(n);
  }
  return { ok: true, deplaces };
}

module.exports = { analyserPaks, bougerPak, dossierDesPaks };
