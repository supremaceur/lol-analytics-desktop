// =====================================================================
// DRAFTELYX — World of Warships : garder une copie des replays
// =====================================================================
//
// Le jeu efface ses anciens replays. A la demande du joueur, on en garde
// une copie dans les donnees de l'application, rangee par version du jeu :
// un replay ne se relit qu'avec la version qui l'a ecrit.
//
// ⚠️ LE DOSSIER DU JEU N'EST QUE LU. Rien n'y est ecrit, deplace ni
// efface. Seules NOS copies sont effacees, les plus anciennes d'abord,
// au-dela de la limite.

const fs = require("node:fs/promises");
const path = require("node:path");

const DOSSIER = "replays-wows";
const LIMITE_OCTETS = 2_000_000_000;
const EXTENSION = ".wowsreplay";
const PARTIEL = ".partiel";
const VERSION_INCONNUE = "version-inconnue";

/** « 15.11.0.13699633 » → « 15.11 ». */
function dossierDeVersion(version) {
  return /^\d+\.\d+/.exec(version ?? "")?.[0] ?? VERSION_INCONNUE;
}

/**
 * Ce qu'il faut copier et effacer. Le nom commence par la date : les plus
 * recents sont gardes, jusqu'a la limite.
 *
 * @template {{ nom: string, octets: number }} T
 * @param {T[]} gardes copies deja la
 * @param {T[]} presents replays du dossier du jeu
 * @param {number} limite
 * @returns {{ copier: T[], effacer: T[] }}
 */
function planifier(gardes, presents, limite) {
  const dejaLa = new Set(gardes.map((f) => f.nom));
  const nouveaux = presents.filter((f) => !dejaLa.has(f.nom));
  const recents = [...gardes, ...nouveaux].sort((a, b) => (a.nom < b.nom ? 1 : -1));
  let total = 0;
  const retenus = new Set();
  for (const f of recents) {
    total += f.octets;
    if (total > limite) break;
    retenus.add(f);
  }
  return { copier: nouveaux.filter((f) => retenus.has(f)), effacer: gardes.filter((f) => !retenus.has(f)) };
}

/**
 * @param {{ dossier: string, journal: (message: string) => void, limite?: number }} contexte
 */
function creerArchive({ dossier, journal, limite = LIMITE_OCTETS }) {
  let resume = { nombre: 0, octets: 0 };
  let enCours = false;
  /** Copies impossibles : reessayees au prochain demarrage de l'application. */
  const refuses = new Set();

  async function lister() {
    const fichiers = [];
    const versions = await fs.readdir(dossier, { withFileTypes: true }).catch(() => []);
    for (const version of versions) {
      if (!version.isDirectory()) continue;
      const racine = path.join(dossier, version.name);
      for (const nom of await fs.readdir(racine)) {
        const chemin = path.join(racine, nom);
        // Copie interrompue par un arret brutal.
        if (nom.endsWith(PARTIEL)) await fs.rm(chemin, { force: true });
        else if (nom.endsWith(EXTENSION)) fichiers.push({ nom, chemin, octets: (await fs.stat(chemin)).size });
      }
    }
    return fichiers;
  }

  const compter = (fichiers) => {
    resume = { nombre: fichiers.length, octets: fichiers.reduce((s, f) => s + f.octets, 0) };
  };

  /** Compte les copies sans rien copier. Ne jette jamais. */
  async function recompter() {
    try {
      compter(await lister());
    } catch (erreur) {
      journal(`wows: archive illisible (${erreur?.code || "erreur"})`);
    }
  }

  /**
   * Copie les replays nouveaux. Ne jette jamais ; un seul passage a la fois.
   * @param {{ chemin: string, octets: number, version: string | null }[]} replays
   */
  async function archiver(replays) {
    if (enCours) return;
    enCours = true;
    try {
      const gardes = await lister();
      const presents = replays.map((r) => ({ ...r, nom: path.basename(r.chemin) })).filter((r) => !refuses.has(r.nom));
      const { copier, effacer } = planifier(gardes, presents, limite);
      for (const { chemin } of effacer) await fs.rm(chemin, { force: true });
      for (const { nom, chemin, version } of copier) {
        const cible = path.join(dossier, dossierDeVersion(version), nom);
        try {
          await fs.mkdir(path.dirname(cible), { recursive: true });
          await fs.copyFile(chemin, cible + PARTIEL);
          await fs.rename(cible + PARTIEL, cible);
        } catch (erreur) {
          refuses.add(nom);
          await fs.rm(cible + PARTIEL, { force: true }).catch(() => {});
          journal(`wows: replay non garde (${erreur?.code || "erreur"})`);
        }
      }
      if (copier.length > 0) journal(`wows: ${copier.length} replay(s) a garder`);
      compter(await lister());
    } catch (erreur) {
      journal(`wows: archive impossible (${erreur?.code || "erreur"})`);
    } finally {
      enCours = false;
    }
  }

  return { archiver, recompter, resume: () => resume };
}

module.exports = { DOSSIER, creerArchive, dossierDeVersion, planifier };
