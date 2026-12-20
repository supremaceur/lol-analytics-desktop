// =====================================================================
// DRAFTELYX — World of Warships : mods mis a jour sans reinstaller
// =====================================================================
//
// Demande du proprietaire, 20 decembre 2026 : un changement de mod ne
// doit plus demander un nouvel installeur.
//
// Les fichiers des mods (`wows/mod/`) restent livres avec l'application :
// c'est le secours, toujours present. En plus, l'application lit le
// manifeste publie dans SON depot public et, si un mod y est plus recent
// que le sien, telecharge ses fichiers dans le dossier de donnees. La pose
// (`mods.js`, `mod-bataille.js`, `mod-resultats.js`) prend alors ces
// fichiers-la ; la page Mods affiche « a remettre ».
//
// Garde-fous :
//   - UNE adresse, ecrite ici, en HTTPS, sans cookie ni redirection ;
//   - les noms de fichiers viennent d'ici (`<mod>.unbound`, `<mod>.py`),
//     jamais du manifeste ; un mod inconnu de l'application est ignore ;
//   - chaque fichier doit avoir l'empreinte SHA-256 du manifeste, a la
//     reception ET a chaque relecture du disque ;
//   - `appMin` : un mod qui demande une application plus recente attend ;
//   - au moindre doute, on garde les fichiers livres.
//
// La confiance est celle de la mise a jour de l'application elle-meme :
// le meme depot GitHub, par HTTPS. Rien n'est ecrit ici dans le jeu.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const DEPOT = "https://raw.githubusercontent.com/supremaceur/lol-analytics-desktop/main/wows/mod";
const MANIFESTE = "manifeste.json";
const DOSSIER = "wows-mods-recus";
const SUFFIXES = ["unbound", "py"];
const TAILLE_MAX = 300 * 1024;
const MANIFESTE_MAX = 20 * 1024;
const DELAI_MS = 15_000;
const VERSION = /^\d{1,4}(\.\d{1,4}){2}$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** Mods recus et verifies : `{ [id]: { version, fichiers: { [suffixe]: texte latin1 } } }`. */
let recus = {};

const embarque = (id, suffixe) => path.join(__dirname, "mod", `${id}.${suffixe}`);
const suffixesDe = (id) => SUFFIXES.filter((suffixe) => fs.existsSync(embarque(id, suffixe)));
const comparer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};
/** Fins de ligne egalisees : Git peut les changer d'un poste a l'autre, pas le contenu. */
const empreinte = (octets) => crypto.createHash("sha256").update(octets.toString("latin1").replaceAll("\r\n", "\n"), "latin1").digest("hex");

/** Texte d'un fichier de mod : celui recu s'il y en a un, sinon celui livre avec l'application. */
const texte = (id, suffixe) => recus[id]?.fichiers[suffixe] ?? fs.readFileSync(embarque(id, suffixe), "latin1");
/** Version du mod que `texte` rend. */
const versionDe = (id, embarquee) => recus[id]?.version ?? embarquee;
const oublier = () => {
  recus = {};
};

/** Entree d'un manifeste pour un mod connu, ou `null` si elle n'a pas exactement la forme attendue. */
function lireEntree(id, brute) {
  if (brute === null || typeof brute !== "object" || Array.isArray(brute)) return null;
  const { version, appMin, fichiers } = brute;
  if (typeof version !== "string" || !VERSION.test(version) || typeof appMin !== "string" || !VERSION.test(appMin)) return null;
  if (fichiers === null || typeof fichiers !== "object" || Array.isArray(fichiers)) return null;
  const attendus = suffixesDe(id);
  const juste = Object.keys(fichiers).length === attendus.length && attendus.every((s) => typeof fichiers[s] === "string" && SHA256.test(fichiers[s]));
  return juste ? { version, appMin, fichiers: Object.fromEntries(attendus.map((s) => [s, fichiers[s]])) } : null;
}

const dossierDe = (donnees) => path.join(donnees, DOSSIER);
const utilisable = (entree, embarquee, versionApp) => comparer(entree.version, embarquee) > 0 && comparer(entree.appMin, versionApp) <= 0;

function lireOctets(chemin) {
  const infos = fs.lstatSync(chemin);
  if (!infos.isFile() || infos.size > TAILLE_MAX) throw new Error("fichier inattendu");
  return fs.readFileSync(chemin);
}

/**
 * Relit les mods recus. Un mod douteux, depasse par l'application ou trop recent pour elle est ecarte
 * et ses fichiers effaces : la pose reprend ceux livres.
 * @param {string} donnees dossier de donnees de l'application
 * @param {{ versionApp: string, embarquees: Record<string, string> }} p versions livrees, par mod
 */
function charger(donnees, { versionApp, embarquees }) {
  const dossier = dossierDe(donnees);
  const suivants = {};
  for (const [id, embarquee] of Object.entries(embarquees)) {
    const fiche = path.join(dossier, `${id}.json`);
    if (!fs.existsSync(fiche)) continue;
    try {
      const entree = lireEntree(id, JSON.parse(lireOctets(fiche).toString("utf8")));
      if (!entree || !utilisable(entree, embarquee, versionApp)) throw new Error("ecarte");
      const fichiers = {};
      for (const [suffixe, attendue] of Object.entries(entree.fichiers)) {
        const octets = lireOctets(path.join(dossier, `${id}.${suffixe}`));
        if (empreinte(octets) !== attendue) throw new Error("empreinte");
        fichiers[suffixe] = octets.toString("latin1");
      }
      suivants[id] = { version: entree.version, fichiers };
    } catch {
      for (const nom of [`${id}.json`, ...SUFFIXES.map((s) => `${id}.${s}`)]) fs.rmSync(path.join(dossier, nom), { force: true });
    }
  }
  recus = suivants;
  return Object.keys(recus);
}

async function telecharger(aller, nom, tailleMax) {
  const reponse = await aller(`${DEPOT}/${nom}`, { credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(DELAI_MS) });
  if (!reponse.ok) throw new Error(`reponse ${reponse.status}`);
  const octets = Buffer.from(await reponse.arrayBuffer());
  if (octets.length === 0 || octets.length > tailleMax) throw new Error("taille inattendue");
  return octets;
}

/**
 * Lit le manifeste publie et telecharge les mods plus recents que ceux en main.
 * Ne leve jamais : sans reseau ou au moindre ecart, rien ne change.
 * @returns {Promise<string[]>} les mods recus a cet appel
 */
async function mettreAJour(donnees, { aller, versionApp, embarquees, journal = () => {} }) {
  const nouveaux = [];
  try {
    const manifeste = JSON.parse((await telecharger(aller, MANIFESTE, MANIFESTE_MAX)).toString("utf8"));
    if (manifeste === null || typeof manifeste !== "object") throw new Error("manifeste inattendu");
    const dossier = dossierDe(donnees);
    for (const [id, embarquee] of Object.entries(embarquees)) {
      const entree = Object.hasOwn(manifeste, id) ? lireEntree(id, manifeste[id]) : null;
      if (!entree || !utilisable(entree, versionDe(id, embarquee), versionApp)) continue;
      try {
        const octets = {};
        for (const [suffixe, attendue] of Object.entries(entree.fichiers)) {
          octets[suffixe] = await telecharger(aller, `${id}.${suffixe}`, TAILLE_MAX);
          if (empreinte(octets[suffixe]) !== attendue) throw new Error("empreinte");
        }
        fs.mkdirSync(dossier, { recursive: true });
        // La fiche en dernier : sans elle, les fichiers ne comptent pas.
        fs.rmSync(path.join(dossier, `${id}.json`), { force: true });
        for (const [suffixe, contenu] of Object.entries(octets)) fs.writeFileSync(path.join(dossier, `${id}.${suffixe}`), contenu);
        fs.writeFileSync(path.join(dossier, `${id}.json`), JSON.stringify(entree));
        nouveaux.push(id);
        journal(`wows: mod ${id} ${entree.version} recu`);
      } catch (erreur) {
        journal(`wows: mod ${id} ${entree.version} non recu (${erreur?.message || "erreur"})`);
      }
    }
  } catch (erreur) {
    journal(`wows: mise a jour des mods impossible (${erreur?.message || "erreur"})`);
  }
  if (nouveaux.length > 0) charger(donnees, { versionApp, embarquees });
  return nouveaux;
}

/**
 * Manifeste des fichiers livres, a publier avec eux (`outils/manifeste-mods.js`).
 * `appMin` d'un mod deja publie est garde : a relever a la main quand le mod demande un changement de l'application.
 */
function composerManifeste(embarquees, precedent, versionApp) {
  return Object.fromEntries(
    Object.entries(embarquees).map(([id, version]) => [
      id,
      {
        version,
        appMin: lireEntree(id, precedent?.[id])?.appMin ?? versionApp,
        fichiers: Object.fromEntries(suffixesDe(id).map((s) => [s, empreinte(fs.readFileSync(embarque(id, s)))])),
      },
    ])
  );
}

module.exports = { DEPOT, DOSSIER, MANIFESTE, charger, composerManifeste, empreinte, mettreAJour, oublier, texte, versionDe };
