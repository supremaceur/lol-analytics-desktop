// =====================================================================
// DRAFTELYX — World of Warships : le PR des joueurs de la bataille
// =====================================================================
//
// Demande du proprietaire, 16 decembre 2026. Au debut d'une bataille, le jeu
// ecrit `replays\tempArenaInfo.json` : pseudonyme, navire et camp de chacun.
// Ici : le lire, demander au site les statistiques PUBLIQUES de ces joueurs,
// et ecrire le resultat dans le dossier de l'application, ou notre mod
// (`mod/pr-joueurs.py`) le relit. Rien n'est ecrit dans le dossier du jeu.
//
// ⚠️ DONNEES DE TIERS. Seulement si le mod est pose. Les pseudonymes partent
// dans le corps d'une requete vers Draftelyx, jamais dans une adresse ni au
// journal ; le fichier est efface des que la bataille est finie.

const fs = require("node:fs");
const path = require("node:path");

const { estObjet } = require("../wot/replay");

const FICHIER_PR = "wows-pr-bataille.txt";
const NOM_LISTE = "tempArenaInfo.json";
const TAILLE_MAX = 256 * 1024;
const INTERVALLE_MS = 2_000;
const ESSAIS_MAX = 4;
const ENTRE_ESSAIS_MS = 10_000;
/** Un fichier reste d'un arret brutal du jeu : la bataille est finie depuis longtemps. */
const AGE_MAX_MS = 30 * 60_000;
/** Ni les robots, nommes « :Nom: », ni un nom qui casserait le fichier. */
const PSEUDO = /^\w{3,24}$/;
const JOUEURS_MAX = 30;
const CIBLES = 3;
const RELATION_ENNEMI = 2;

/** @returns {{ nom: string, navire: number, ennemi: boolean }[]} */
function lireJoueurs(brut) {
  const vehicules = estObjet(brut) && Array.isArray(brut.vehicles) ? brut.vehicles : [];
  return vehicules
    .filter((v) => estObjet(v) && PSEUDO.test(v.name) && Number.isSafeInteger(v.shipId) && v.shipId > 0)
    .slice(0, JOUEURS_MAX)
    .map((v) => ({ nom: v.name, navire: v.shipId, ennemi: v.relation === RELATION_ENNEMI }));
}

const entier = (v) => (Number.isFinite(v) && v >= 0 && v < 100_000 ? Math.round(v) : -1);

/**
 * Le texte que le mod relit : deux moyennes, une ligne par joueur, « fin ».
 * Rang de cible : les trois PR les plus hauts d'en face.
 */
function composer(joueurs, reponse) {
  const lus = new Map((Array.isArray(reponse) ? reponse : []).filter(estObjet).map((j) => [String(j.pseudo).toLowerCase(), j]));
  const lignes = joueurs.map((j) => {
    const lu = lus.get(j.nom.toLowerCase());
    return { ...j, pr: entier(lu?.pr ?? -1), surNavire: entier(lu?.prNavire ?? -1) };
  });
  const moyenne = (ennemi) => {
    const connus = lignes.filter((l) => l.ennemi === ennemi && l.pr >= 0);
    return connus.length ? Math.round(connus.reduce((s, l) => s + l.pr, 0) / connus.length) : -1;
  };
  const cibles = lignes.filter((l) => l.ennemi && l.pr >= 0).sort((a, b) => b.pr - a.pr).slice(0, CIBLES);
  return [
    `allies;${moyenne(false)}`,
    `ennemis;${moyenne(true)}`,
    ...lignes.map((l) => [l.nom, l.pr, l.surNavire, cibles.indexOf(l) + 1].join(";")),
    "fin",
    "",
  ].join("\n");
}

/**
 * @param {object} p
 * @param {string} p.donnees dossier de l'application
 * @param {() => string[]} p.racines dossiers du jeu ou le mod est pose ; vide, rien n'est lu
 * @param {(joueurs: { pseudo: string, navire: number }[]) => Promise<unknown>} p.demander le site ; rejette en cas d'echec
 * @param {(message: string) => void} p.journal
 */
function creerGuetPr({ donnees, racines, demander, journal }) {
  const sortie = path.join(donnees, FICHIER_PR);
  /** Bataille en cours : son fichier, et ce qu'il en reste a faire. */
  let bataille = null;

  /** Liste la plus recente parmi les installations, ou `null`. */
  function trouver(maintenant) {
    let meilleure = null;
    for (const racine of racines()) {
      const chemin = path.join(racine, "replays", NOM_LISTE);
      try {
        const infos = fs.lstatSync(chemin);
        if (!infos.isFile() || infos.size === 0 || infos.size > TAILLE_MAX || maintenant - infos.mtimeMs > AGE_MAX_MS) continue;
        if (!meilleure || infos.mtimeMs > meilleure.ecritLe) meilleure = { chemin, ecritLe: infos.mtimeMs, cle: `${chemin}:${infos.mtimeMs}:${infos.size}` };
      } catch {
        continue;
      }
    }
    return meilleure;
  }

  async function regarder(maintenant = Date.now()) {
    const trouvee = trouver(maintenant);
    if (!trouvee) {
      if (bataille !== null || fs.existsSync(sortie)) fs.rmSync(sortie, { force: true });
      bataille = null;
      return;
    }
    if (bataille?.cle !== trouvee.cle) {
      fs.rmSync(sortie, { force: true });
      bataille = { cle: trouvee.cle, essais: 0, prochain: 0, fini: false };
    }
    const courante = bataille;
    if (courante.fini || courante.occupe || maintenant < courante.prochain) return;
    courante.occupe = true;
    courante.essais += 1;
    try {
      const joueurs = lireJoueurs(JSON.parse(fs.readFileSync(trouvee.chemin, "utf8")));
      const reponse = joueurs.length ? await demander(joueurs.map((j) => ({ pseudo: j.nom, navire: j.navire }))) : [];
      // La bataille a pu changer pendant l'attente.
      if (bataille !== courante) return;
      const temporaire = `${sortie}.tmp`;
      fs.writeFileSync(temporaire, composer(joueurs, reponse), "latin1");
      fs.renameSync(temporaire, sortie);
      courante.fini = true;
      journal(`wows: PR de ${joueurs.length} joueur(s) pret(s)`);
    } catch (erreur) {
      courante.prochain = maintenant + ENTRE_ESSAIS_MS;
      courante.fini = courante.essais >= ESSAIS_MAX;
      journal(`wows: PR des joueurs indisponible (${erreur?.code || "erreur"})`);
    } finally {
      courante.occupe = false;
    }
  }

  return { regarder };
}

module.exports = { FICHIER_PR, INTERVALLE_MS, composer, creerGuetPr, lireJoueurs };
