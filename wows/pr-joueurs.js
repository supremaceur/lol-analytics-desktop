// =====================================================================
// DRAFTELYX — World of Warships : le PR des joueurs de la bataille
// =====================================================================
//
// Demande du proprietaire, 16 decembre 2026. Au debut d'une bataille, le jeu
// ecrit `replays\tempArenaInfo.json` : pseudonyme, navire et camp de chacun.
// Ici : le lire (a defaut, la liste que notre mod depose dans son dossier :
// replay regarde, enregistrement coupe), demander au site les statistiques
// PUBLIQUES de ces joueurs, et ecrire le resultat dans le dossier de
// l'application, ou notre mod (`mod/pr-joueurs.py`) le relit. Un echec y est
// ecrit aussi : le mod le dit a l'ecran. Rien n'est ecrit dans le dossier du jeu.
//
// ⚠️ DONNEES DE TIERS. Seulement si le mod est pose. Les pseudonymes partent
// dans le corps d'une requete vers Draftelyx, jamais dans une adresse ni au
// journal ; le fichier est efface des que la bataille est finie.

const fs = require("node:fs");
const path = require("node:path");

const { estObjet } = require("../wot/replay");
const { dossierDuClient } = require("./res-mods");

const FICHIER_PR = "wows-pr-bataille.txt";
const NOM_LISTE = "tempArenaInfo.json";
/** La liste de notre mod, dans `PnFMods\\DraftelyxPR` ; videe en fin de bataille. */
const LISTE_JOUEURS = "joueurs.txt";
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

/** La liste deposee par notre mod : « pseudo;navire;1 si ennemi », puis « fin ». */
function lireJoueursDuMod(texte) {
  const lignes = texte.split(/\r?\n/).filter(Boolean);
  if (lignes.pop() !== "fin") return [];
  return lireJoueurs({
    vehicles: lignes.map((l) => l.split(";")).map(([name, navire, ennemi]) => ({ name, shipId: Number(navire), relation: ennemi === "1" ? RELATION_ENNEMI : 1 })),
  });
}

/** Ce que le mod dit a l'ecran quand les PR n'arrivent pas. */
const motifDEchec = (code) => (code === "HTTP-401" || code === "HTTP-403" ? "session" : "site");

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
 * @param {() => { racine: string, version: string }[]} p.installations celles ou le mod est pose ; vide, rien n'est lu
 * @param {(joueurs: { pseudo: string, navire: number }[]) => Promise<unknown>} p.demander le site ; rejette en cas d'echec
 * @param {(message: string) => void} p.journal
 */
function creerGuetPr({ donnees, installations, demander, journal }) {
  const sortie = path.join(donnees, FICHIER_PR);
  /** Bataille en cours : son fichier, et ce qu'il en reste a faire. */
  let bataille = null;

  /** Liste la plus recente parmi les installations, ou `null`. Celle du jeu passe avant la notre. */
  const trouver = (maintenant) => {
    const trouvees = installations();
    return (
      laPlusRecente(trouvees.map(({ racine }) => path.join(racine, "replays", NOM_LISTE)), maintenant) ??
      laPlusRecente(trouvees.map(dossierDuClient).filter(Boolean).map((client) => path.join(client, "res_mods", "PnFMods", "DraftelyxPR", LISTE_JOUEURS)), maintenant)
    );
  };

  function laPlusRecente(chemins, maintenant) {
    let meilleure = null;
    for (const chemin of chemins) {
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

  function deposer(texte) {
    const temporaire = `${sortie}.tmp`;
    fs.writeFileSync(temporaire, texte, "latin1");
    fs.renameSync(temporaire, sortie);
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
      const brut = fs.readFileSync(trouvee.chemin, "utf8");
      const joueurs = path.basename(trouvee.chemin) === LISTE_JOUEURS ? lireJoueursDuMod(brut) : lireJoueurs(JSON.parse(brut));
      const reponse = joueurs.length ? await demander(joueurs.map((j) => ({ pseudo: j.nom, navire: j.navire }))) : [];
      // La bataille a pu changer pendant l'attente.
      if (bataille !== courante) return;
      deposer(joueurs.length ? composer(joueurs, reponse) : "echec;vide\nfin\n");
      courante.fini = true;
      journal(`wows: PR de ${joueurs.length} joueur(s) pret(s)`);
    } catch (erreur) {
      courante.prochain = maintenant + ENTRE_ESSAIS_MS;
      courante.fini = courante.essais >= ESSAIS_MAX;
      if (bataille === courante) deposer(`echec;${motifDEchec(erreur?.code)}\nfin\n`);
      journal(`wows: PR des joueurs indisponible (${erreur?.code || "erreur"})`);
    } finally {
      courante.occupe = false;
    }
  }

  return { regarder };
}

module.exports = { FICHIER_PR, INTERVALLE_MS, LISTE_JOUEURS, composer, creerGuetPr, lireJoueurs, lireJoueursDuMod };
