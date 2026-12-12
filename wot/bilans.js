// =====================================================================
// DRAFTELYX — World of Tanks : les bilans de bataille gardes sur le poste
// =====================================================================
//
// Phase 8, lot 2. L'agent regarde le dossier `replays` de l'installation
// du jeu en cours, lit chaque replay TERMINE une seule fois (`replay.js`)
// et garde les bilans dans un fichier local borne.
//
// ⚠️ SUR LE POSTE. Rien n'est envoye : decision du proprietaire du
// 10 decembre 2026. Le fichier ne contient que les chiffres du joueur
// du poste — `replay.js` n'en sort pas d'autres.
//
// ⚠️ LECTURE SEULE dans le dossier du jeu : on liste, on lit, rien de
// plus. Le fichier que le client ecrit pendant la bataille
// (`temp.wotreplay`) n'est jamais ouvert.
//
// ⚠️ LE FICHIER DES BILANS EST RELU COMME UNE DONNEE NON SURE. Il est
// transmis a la page : `normaliserRegistre` le repasse au crible a
// chaque lecture, cle par cle.
//
// EFFACER, C'EST DATER. Les replays restent dans le dossier du jeu, que
// l'on ne touche pas : un agent relance les relirait tous. Le registre
// retient donc l'instant de l'effacement (`depuis`), et un replay ecrit
// avant n'est plus jamais lu.

const fs = require("node:fs");
const path = require("node:path");

const { ecrireJson, lireJsonDetaille } = require("./fichier-json");
const { normaliserComplement } = require("./complement");
const { SOURCES, lireFiche, rapprocher, releverFiches } = require("./fiches-mod");
const {
  CHARS_PAR_BATAILLE_MAX,
  NOMS_DES_CHIFFRES,
  NOMS_DES_RANGS,
  NOMS_D_UNE_EQUIPE,
  lireBilan,
  nombre,
  texte,
} = require("./replay");

/**
 * Releve de 50 a 200 a la Phase 9 : sessions et evolution se lisent sur
 * plus de batailles. Un bilan pese moins d'un kilo-octet.
 */
const BILANS_MAX = 200;
const VERSION_REGISTRE = 1;

/** Sous-dossier de l'installation ou le client range ses replays. */
const DOSSIER_REPLAYS = "replays";
const EXTENSION = ".wotreplay";
/** Ecrit par le client pendant la bataille : jamais ouvert. */
const FICHIER_TEMPORAIRE = "temp.wotreplay";

/**
 * Le client ecrit le fichier date d'un coup, en quittant l'arene. On
 * attend quand meme qu'il ait refroidi avant de l'ouvrir.
 */
const DELAI_STABILITE_MS = 3000;

/** Apres un echec (disque plein, dossier verrouille), on laisse passer ce temps. */
const DELAI_APRES_ECHEC_MS = 60_000;

/**
 * Registre illisible tant de fois de suite : il est perdu, on repart a
 * neuf. Avant, on patiente — un fichier lu au mauvais instant ne doit
 * pas etre pris pour un fichier vide, puis ecrase.
 */
const LECTURES_ILLISIBLES_MAX = 12;

/** Refus qui ne changeront pas : le fichier n'est pas un replay exploitable. */
const REFUS_DEFINITIFS = Object.freeze(["signature", "blocs", "longueur", "json", "forme"]);

/** Au-dela, un nom de fichier n'est pas un replay du jeu. */
const LONGUEUR_MAX_NOM = 200;

const ISSUES = Object.freeze(["victoire", "defaite", "nul"]);
const FORME_ID = /^[0-9a-f]{16}$/;
const FORME_DEBUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
const FORME_VERSION = /^\d+(\.\d+){1,4}$/;

// ---- fichier des bilans --------------------------------------------

function normaliserChiffres(brut) {
  if (typeof brut !== "object" || brut === null || Array.isArray(brut)) return null;
  return Object.fromEntries(NOMS_DES_CHIFFRES.map((nom) => [nom, nombre(brut[nom])]));
}

function estObjetSimple(brut) {
  return typeof brut === "object" && brut !== null && !Array.isArray(brut);
}

function normaliserUneEquipe(brut) {
  if (!estObjetSimple(brut)) return null;
  const equipe = Object.fromEntries(NOMS_D_UNE_EQUIPE.map((nom) => [nom, nombre(brut[nom])]));
  const plausible =
    Object.values(equipe).every((valeur) => valeur !== null) &&
    equipe.chars >= 1 &&
    equipe.chars <= CHARS_PAR_BATAILLE_MAX &&
    equipe.survivants <= equipe.chars;
  return plausible ? equipe : null;
}

/** Sommes par equipe et rangs du joueur ; 
ull au moindre doute. Absent des bilans d'avant la Phase 9. */
function normaliserEquipes(brut) {
  if (!estObjetSimple(brut)) return null;
  const alliee = normaliserUneEquipe(brut.alliee);
  const adverse = normaliserUneEquipe(brut.adverse);
  if (!alliee || !adverse) return null;
  const rangs = NOMS_DES_RANGS.map((nom) => {
    const rang = nombre(brut[nom]);
    return [nom, rang !== null && rang >= 1 && rang <= alliee.chars ? rang : null];
  });
  return { alliee, adverse, ...Object.fromEntries(rangs) };
}

/**
 * @param {unknown} brut
 * @returns {object | null} un bilan a la forme de `replay.construireBilan`, ou `null`
 */
function normaliserBilan(brut) {
  if (typeof brut !== "object" || brut === null || Array.isArray(brut)) return null;
  if (typeof brut.id !== "string" || !FORME_ID.test(brut.id)) return null;
  if (typeof brut.debut !== "string" || !FORME_DEBUT.test(brut.debut)) return null;
  // Une fiche reduite ne porte aucun resultat, quoi que dise le fichier.
  const complet = brut.complet === true;
  return {
    id: brut.id,
    complet,
    debut: brut.debut,
    carte: texte(brut.carte),
    char: texte(brut.char),
    mode: texte(brut.mode),
    typeDeBataille: nombre(brut.typeDeBataille),
    versionDuJeu: typeof brut.versionDuJeu === "string" && FORME_VERSION.test(brut.versionDuJeu) ? brut.versionDuJeu : null,
    resultat: complet && ISSUES.includes(brut.resultat) ? brut.resultat : null,
    dureeSecondes: complet ? nombre(brut.dureeSecondes) : null,
    survie: complet && typeof brut.survie === "boolean" ? brut.survie : null,
    chiffres: complet ? normaliserChiffres(brut.chiffres) : null,
    equipes: complet ? normaliserEquipes(brut.equipes) : null,
    // Phase 7 bis : ce que le mod 0.2.0 ajoute. Absent des bilans anterieurs.
    complement: complet ? normaliserComplement(brut.complement) : null,
    // D'ou viennent les resultats (Phase 7) : du replay, ou du mod Battle
    // Report (`fiches-mod.js`). Absent des bilans anterieurs : le replay.
    source: complet && SOURCES.includes(brut.source) ? brut.source : "replay",
  };
}

/**
 * @param {unknown} brut contenu du fichier, ou liste en memoire
 * @returns {object[]} bilans valides, sans doublon, du plus recent au plus ancien
 */
function normaliserBilans(brut) {
  if (!Array.isArray(brut)) return [];
  const parId = new Map();
  for (const entree of brut) {
    const bilan = normaliserBilan(entree);
    if (bilan && !parId.has(bilan.id)) parId.set(bilan.id, bilan);
  }
  return [...parId.values()]
    .sort((a, b) => (a.debut < b.debut ? 1 : a.debut > b.debut ? -1 : 0))
    .slice(0, BILANS_MAX);
}

/**
 * @typedef {object} Registre
 * @property {number | null} depuis instant du dernier effacement, en millisecondes
 * @property {object[]} bilans
 */

/**
 * @param {unknown} brut contenu du fichier
 * @returns {Registre} toujours complet et valide
 */
function normaliserRegistre(brut) {
  const source = typeof brut === "object" && brut !== null && !Array.isArray(brut) ? brut : {};
  const depuis = Number.isSafeInteger(source.depuis) && source.depuis > 0 ? source.depuis : null;
  return { depuis, bilans: normaliserBilans(source.bilans) };
}

/**
 * Lecture qui distingue « absent » de « illisible » : seul le premier
 * autorise a ecrire un registre neuf par-dessus.
 *
 * @param {string} chemin
 * @returns {{ etat: "lu" | "absent" | "illisible", registre: Registre }}
 */
function lireRegistreDetaille(chemin) {
  const lecture = lireJsonDetaille(chemin);
  return { etat: lecture.etat, registre: normaliserRegistre(lecture.etat === "lu" ? lecture.valeur : null) };
}

/** @param {string} chemin */
function lireRegistre(chemin) {
  return lireRegistreDetaille(chemin).registre;
}

/**
 * @param {string} chemin
 * @param {Registre} registre
 * @throws si le dossier de donnees n'est pas inscriptible
 */
function ecrireRegistre(chemin, registre) {
  ecrireJson(chemin, { version: VERSION_REGISTRE, ...normaliserRegistre(registre) });
}

/**
 * Le registre apres un effacement demande par le joueur.
 *
 * @param {number} maintenant horodatage en millisecondes
 * @returns {Registre}
 */
function registreEfface(maintenant) {
  return normaliserRegistre({ depuis: Math.round(maintenant), bilans: [] });
}

// ---- ou chercher ----------------------------------------------------

function dossierDepuisReference(reference) {
  if (!reference || reference.verifie !== true) return null;
  const { racine } = reference;
  if (typeof racine !== "string" || !path.isAbsolute(racine)) return null;
  return path.join(racine, DOSSIER_REPLAYS);
}

/**
 * Le dossier des replays de l'installation VERIFIEE du jeu en cours ;
 * a la fermeture, celui de la session qui vient de finir. Jamais un
 * dossier devine : sans chemin verifie, `null`.
 *
 * @param {{ phase: string, reference: object | null }} etat
 * @param {object[]} evenements ceux de l'observation en cours
 * @returns {string | null}
 */
function dossierDesReplays(etat, evenements) {
  if (etat?.phase === "present") return dossierDepuisReference(etat.reference);
  const fermeture = Array.isArray(evenements) ? evenements.find((e) => e?.type === "jeu-ferme") : null;
  return fermeture ? dossierDepuisReference(fermeture.reference) : null;
}

// ---- releve du dossier ---------------------------------------------

function estNomDeReplay(nom) {
  if (typeof nom !== "string" || nom.length > LONGUEUR_MAX_NOM) return false;
  const minuscules = nom.toLowerCase();
  return minuscules.endsWith(EXTENSION) && minuscules !== FICHIER_TEMPORAIRE;
}

function listerNoms(dossier) {
  if (typeof dossier !== "string" || !path.isAbsolute(dossier)) return null;
  try {
    return fs.readdirSync(dossier).filter(estNomDeReplay);
  } catch {
    return null;
  }
}

/**
 * Date de derniere ecriture d'un vrai fichier ; `null` si ce n'en est
 * pas un ; `undefined` si on n'a pas pu le savoir cette fois-ci.
 */
function derniereEcriture(chemin) {
  try {
    const etat = fs.statSync(chemin);
    return etat.isFile() ? etat.mtimeMs : null;
  } catch {
    return undefined;
  }
}

/**
 * Trie les noms jamais vus : `aLire` (refroidis, du plus recent au plus
 * ancien), `aOublier` (pas des fichiers, ou ecrits avant l'effacement),
 * les encore chauds restant a revoir au releve suivant.
 */
function trierLesNouveaux(dossier, noms, nomsVus, { maintenant, depuis }) {
  const aLire = [];
  const aOublier = [];
  for (const nom of noms) {
    if (nomsVus.has(nom)) continue;
    const modifie = derniereEcriture(path.join(dossier, nom));
    if (modifie === undefined) continue;
    if (modifie === null || (depuis !== null && modifie <= depuis)) aOublier.push(nom);
    // Ecrit « dans le futur » (horloge derangee) : tenu pour refroidi,
    // sinon il serait reexamine a chaque passage sans jamais etre lu.
    else if (modifie > maintenant || maintenant - modifie >= DELAI_STABILITE_MS) aLire.push({ nom, modifie });
  }
  aLire.sort((a, b) => b.modifie - a.modifie);
  return { aLire, aOublier };
}

/**
 * Un releve du dossier des replays. Chaque fichier n'est lu qu'une
 * fois ; sur un dossier tres rempli, seuls les `BILANS_MAX` plus
 * recents le sont, les autres ne pouvant de toute facon pas entrer
 * dans la liste. Ne jette jamais.
 *
 * @param {object} p
 * @param {string | null} p.dossier
 * @param {object[]} p.bilans liste actuelle
 * @param {Set<string>} p.nomsVus noms deja traites
 * @param {number} p.maintenant horodatage en millisecondes
 * @param {number | null} [p.depuis] instant du dernier effacement : rien d'anterieur n'est lu
 * @param {(chemin: string) => object} [p.lire] `replay.lireBilan`, remplacable en test
 * @returns {{ bilans: object[], nomsVus: Set<string>, nouveaux: number, completes: number, refus: number, aRevoir: number }}
 *   de NOUVELLES valeurs ; celles confiees ne sont pas modifiees.
 *   `refus` : fichiers qui ne sont pas des replays exploitables, marques
 *   vus. `aRevoir` : fichiers illisibles cette fois-ci, a retenter.
 *   `completes` : bilans deja gardes sans les equipes (version
 *   anterieure), que la relecture de leur replay vient de completer.
 */
function releverBilans({ dossier, bilans, nomsVus, maintenant, depuis = null, lire = lireBilan }) {
  const actuels = normaliserBilans(bilans);
  const noms = listerNoms(dossier);
  if (noms === null) return { bilans: actuels, nomsVus: new Set(nomsVus), nouveaux: 0, completes: 0, refus: 0, aRevoir: 0 };

  const { aLire, aOublier } = trierLesNouveaux(dossier, noms, nomsVus, { maintenant, depuis });
  const lus = [];
  const aRevoir = new Set();
  let refus = 0;
  for (const { nom } of aLire.slice(0, BILANS_MAX)) {
    const lecture = lire(path.join(dossier, nom));
    if (lecture?.ok) lus.push(lecture.bilan);
    else if (REFUS_DEFINITIFS.includes(lecture?.raison)) refus += 1;
    else aRevoir.add(nom);
  }

  const connus = new Map(actuels.map((bilan) => [bilan.id, bilan]));
  // Les bilans relus passent devant : un bilan garde par une version
  // anterieure y gagne ses equipes. Sauf une fiche reduite relue alors
  // que le mod l'a deja completee : elle ne doit pas reperdre ses resultats.
  // Le replay ne porte jamais de complement : un bilan relu garde celui
  // que le mod lui avait deja apporte.
  const retenus = lus
    .filter((lu) => lu.complet || !connus.get(lu.id)?.complet)
    .map((lu) => (lu.complet && !lu.complement && connus.get(lu.id)?.complement ? { ...lu, complement: connus.get(lu.id).complement } : lu));
  const suivants = normaliserBilans([...retenus, ...actuels]);
  const traites = aLire.map((fichier) => fichier.nom).filter((nom) => !aRevoir.has(nom));
  return {
    bilans: suivants,
    nomsVus: new Set([...nomsVus, ...aOublier, ...traites]),
    nouveaux: suivants.filter((bilan) => !connus.has(bilan.id)).length,
    completes: suivants.filter((bilan) => bilan.equipes !== null && connus.get(bilan.id)?.equipes === null).length,
    refus,
    aRevoir: aRevoir.size,
  };
}

// ---- l'import demande par le joueur ----------------------------------

/** Installations examinees par un import : la page n'en annonce jamais davantage. */
const DOSSIERS_IMPORTES_MAX = 8;

/**
 * Import demande par le joueur (Phase 9) : relit les replays DEJA
 * presents dans les dossiers donnes, sans attendre que le jeu tourne.
 *
 * ⚠️ UN GESTE EXPLICITE. Il passe outre l'effacement : un joueur qui a
 * efface ses bilans puis demande l'import veut les retrouver. Le
 * registre rendu n'a donc plus de date d'effacement.
 *
 * Memes garanties que le releve : lecture seule dans le dossier du jeu,
 * `temp.wotreplay` jamais ouvert, au plus `BILANS_MAX` fichiers lus par
 * dossier, liste bornee. Ne jette jamais.
 *
 * @param {object} p
 * @param {string[]} p.dossiers dossiers `replays` d'installations VERIFIEES
 * @param {object[]} p.bilans liste actuelle
 * @param {number} p.maintenant horodatage en millisecondes
 * @param {(chemin: string) => object} [p.lire] `replay.lireBilan`, remplacable en test
 * @returns {{ registre: Registre, rapport: object }} le rapport ne
 *   porte que des nombres : ni chemin, ni nom de fichier.
 */
function importerBilans({ dossiers, bilans, maintenant, lire = lireBilan }) {
  const avant = normaliserBilans(bilans);
  const connus = new Map(avant.map((bilan) => [bilan.id, bilan]));
  const rapport = { dossiers: 0, nouveaux: 0, reduits: 0, completes: 0, refus: 0, aRevoir: 0, gardes: avant.length };
  let courants = avant;
  for (const dossier of (Array.isArray(dossiers) ? dossiers : []).slice(0, DOSSIERS_IMPORTES_MAX)) {
    if (listerNoms(dossier) === null) continue;
    const releve = releverBilans({ dossier, bilans: courants, nomsVus: new Set(), maintenant, depuis: null, lire });
    rapport.dossiers += 1;
    rapport.refus += releve.refus;
    rapport.aRevoir += releve.aRevoir;
    courants = releve.bilans;
  }
  // Compte sur la liste FINALE : un bilan lu puis pousse hors de la borne
  // par de plus recents n'a pas ete importe.
  const nouveaux = courants.filter((bilan) => !connus.has(bilan.id));
  rapport.nouveaux = nouveaux.length;
  rapport.reduits = nouveaux.filter((bilan) => !bilan.complet).length;
  rapport.completes = courants.filter((bilan) => bilan.equipes !== null && connus.get(bilan.id)?.equipes === null).length;
  rapport.gardes = courants.length;
  return { registre: normaliserRegistre({ depuis: null, bilans: courants }), rapport };
}

// ---- le releveur de l'agent -----------------------------------------

/**
 * Lit le registre pour un releve. `null` : illisible, on patiente sans
 * rien ecrire. Passe la limite, le registre est tenu pour perdu.
 */
function lirePourReleve(chemin, memoire, journal) {
  const lecture = lireRegistreDetaille(chemin);
  if (lecture.etat !== "illisible") {
    memoire.illisibles = 0;
    return lecture;
  }
  memoire.illisibles += 1;
  if (memoire.illisibles < LECTURES_ILLISIBLES_MAX) return null;
  if (memoire.illisibles === LECTURES_ILLISIBLES_MAX) journal("registre des bilans illisible : repris a neuf");
  return lecture;
}

/**
 * Le releve tel que l'agent le fait a chaque observation : il retient,
 * d'un passage a l'autre, les noms deja traites dans le dossier en cours.
 * Seul le registre, dans le dossier de donnees, est ecrit.
 *
 * Deux sources, dans cet ordre : les replays du jeu en cours, puis les
 * fiches du mod Battle Report (`fiches-mod.js`, Phase 7), qui completent
 * une bataille quittee ou tiennent lieu de replay. Le dossier du mod
 * n'est pas dans celui du jeu : il est releve meme sans jeu en cours.
 *
 * ⚠️ Le journal ne recoit ni chemin ni nom de fichier : d'une erreur,
 * seulement le code.
 *
 * @param {object} p
 * @param {string} p.chemin fichier du registre
 * @param {(message: string) => void} p.journal
 * @param {string | null} [p.dossierDuMod] dossier des fiches du mod ; `null` : jamais lu
 * @param {(chemin: string) => object} [p.lire] `replay.lireBilan`, remplacable en test
 * @param {(chemin: string) => object} [p.lireUneFiche] `fiches-mod.lireFiche`, remplacable en test
 * @returns {(dossier: string | null, maintenant: number) => boolean} vrai si le registre a change ; ne jette jamais
 */
function creerReleveur({ chemin, journal, dossierDuMod = null, lire = lireBilan, lireUneFiche = lireFiche }) {
  const memoire = { dossier: null, nomsVus: new Set(), fichesVues: new Set(), pasAvant: 0, illisibles: 0 };

  return function relever(dossier, maintenant) {
    if ((!dossier && !dossierDuMod) || maintenant < memoire.pasAvant) return false;
    try {
      const lecture = lirePourReleve(chemin, memoire, journal);
      if (!lecture) return false;
      const { depuis, bilans } = lecture.registre;
      const nomsVus = memoire.dossier === dossier ? memoire.nomsVus : new Set();
      const replays = dossier
        ? releverBilans({ dossier, bilans, nomsVus, maintenant, depuis, lire })
        : { bilans, nomsVus, refus: 0 };
      const fiches = releverFiches({ dossier: dossierDuMod, nomsVus: memoire.fichesVues, maintenant, depuis, lire: lireUneFiche });
      // Toujours : un bilan « mod-seul » se fond dans le replay arrive depuis.
      const suivants = normaliserBilans(rapprocher(replays.bilans, fiches.fiches));

      const avant = new Map(bilans.map((bilan) => [bilan.id, bilan]));
      const nouveaux = suivants.filter((bilan) => !avant.has(bilan.id)).length;
      const completes = suivants.filter((bilan) => {
        const connu = avant.get(bilan.id);
        return connu && ((bilan.complet && !connu.complet) || (bilan.equipes !== null && connu.equipes === null));
      }).length;
      const change = JSON.stringify(suivants) !== JSON.stringify(bilans);
      if (change) {
        // Efface par le joueur pendant la lecture : on ne retient rien,
        // le passage suivant repartira du nouvel effacement.
        const relu = lireRegistreDetaille(chemin);
        if (relu.etat !== lecture.etat || relu.registre.depuis !== depuis) return false;
        ecrireRegistre(chemin, { depuis, bilans: suivants });
        journal(`bilans de bataille : ${nouveaux} de plus, ${completes} completes, ${suivants.length} gardes`);
      }
      if (replays.refus > 0) journal(`replays inexploitables laisses de cote : ${replays.refus}`);
      if (fiches.refus > 0) journal(`fiches du mod inexploitables laissees de cote : ${fiches.refus}`);
      memoire.dossier = dossier;
      memoire.nomsVus = replays.nomsVus;
      memoire.fichesVues = fiches.nomsVus;
      return change;
    } catch (erreur) {
      // Rien n'est retenu : replays et fiches seront relus, mais pas avant le delai.
      memoire.pasAvant = maintenant + DELAI_APRES_ECHEC_MS;
      journal(`bilans non enregistres (${erreur?.code || "erreur"}) : nouvel essai dans ${DELAI_APRES_ECHEC_MS / 1000} s`);
      return false;
    }
  };
}

module.exports = {
  BILANS_MAX,
  DELAI_APRES_ECHEC_MS,
  DELAI_STABILITE_MS,
  LECTURES_ILLISIBLES_MAX,
  creerReleveur,
  dossierDesReplays,
  ecrireRegistre,
  importerBilans,
  lireRegistre,
  lireRegistreDetaille,
  normaliserBilans,
  registreEfface,
  releverBilans,
};
