// =====================================================================
// DRAFTELYX — World of Tanks : lire le bilan d'une bataille dans un replay
// =====================================================================
//
// Methode retenue par le proprietaire le 9 decembre 2026 (Phase 8) : le
// replay est lu APRES la bataille, sur le poste. Ni mod, ni capture
// d'ecran.
//
// Forme d'un fichier `.wotreplay`, relevee sur 13 fichiers (clients
// 2.3.0.1 et 2.4.2.1) :
//
//   4 octets  signature
//   4 octets  nombre de blocs
//   pour chaque bloc : 4 octets de longueur, puis du JSON en clair
//   ... puis l'enregistrement de la bataille, que l'on n'ouvre pas.
//
// Bloc 1 : le debut de la bataille (carte, char, heure). Toujours la.
// Bloc 2 : les resultats, calcules par le serveur. Present seulement si
//          le joueur est reste jusqu'a la sortie de l'arene.
//
// ⚠️ ON S'ARRETE AUX BLOCS JSON. Ce qui suit est chiffre : le lire
// supposerait de contourner une protection, ce que le CLUF interdit
// (§5.3(b)). Aucun octet n'est lu au-dela du dernier bloc utile.
//
// ⚠️ PAS PENDANT LA BATAILLE. Le client ecrit alors `temp.wotreplay`,
// qui ne porte pas la signature : il est refuse comme tout fichier
// inconnu.
//
// ⚠️ DONNEES DE TIERS. Les blocs portent le pseudonyme, le clan et
// l'identifiant de compte des trente joueurs. `construireBilan` ne
// recopie que des champs nommes ici, tous relatifs au joueur du poste ;
// des autres joueurs, il ne sort que des SOMMES par equipe et le rang
// du joueur du poste (`lireEquipes`, Phase 9) : jamais un nom, un
// compte ni un char, et aucun chiffre rattache a un joueur.
//
// ⚠️ LECTURE SEULE. Ce module ne cree, ne modifie et ne supprime rien
// dans le dossier du jeu.

const crypto = require("node:crypto");
const fs = require("node:fs");

const SIGNATURE = 0x11343212;

/** Un replay observe porte un ou deux blocs ; d'anciennes versions, trois. */
const BLOCS_ANNONCES_MAX = 4;

/** Seuls les deux premiers nous servent. */
const BLOCS_LUS_MAX = 2;

/**
 * Raisons d'un refus :
 * - `illisible` : absent, pas un fichier, trop court ;
 * - `signature` : pas un replay termine (dont `temp.wotreplay`) ;
 * - `blocs`, `longueur`, `json` : en-tete ou premier bloc incoherent ;
 * - `forme` : premier bloc lisible, mais sans date de bataille exploitable.
 */

/** Les blocs observes pesent moins de 100 Ko. */
const TAILLE_MAX_BLOC = 2 * 1024 * 1024;

const TAILLE_ENTETE = 8;
const TAILLE_LONGUEUR = 4;

const LONGUEUR_MAX_TEXTE = 64;
const TEXTE_SUR = /^[A-Za-z0-9_\-:. ]+$/;

/** Au-dela, ce n'est pas un compteur de bataille. */
const NOMBRE_MAX = 100_000_000;

/** `deathReason` vaut -1 quand le char a survecu. */
const CHAR_INTACT = -1;

/**
 * Chiffres du joueur recopies depuis le bloc de resultats. Liste
 * fermee : un champ absent d'ici ne sort jamais du module.
 */
const CHIFFRES = Object.freeze({
  degats: "damageDealt",
  destructions: "kills",
  detections: "spotted",
  tirs: "shots",
  tirsAuBut: "directHits",
  penetrations: "piercings",
  degatsBloques: "damageBlockedByArmor",
  degatsRecus: "damageReceived",
  experience: "xp",
  credits: "credits",
  survieSecondes: "lifeTime",
  distanceMetres: "mileage",
  pointsDeCapture: "capturePoints",
  pointsDeDefense: "droppedCapturePoints",
});

/** Assistance par detection et par dechenillage ; l'etourdissement n'y est pas. */
const CHAMPS_ASSISTANCE = Object.freeze(["damageAssistedRadio", "damageAssistedTrack"]);

/** Toutes les cles de `chiffres`, pour qui doit revalider un bilan stocke. */
const NOMS_DES_CHIFFRES = Object.freeze([...Object.keys(CHIFFRES), "degatsAssistes"]);

// ---- lecture des blocs ---------------------------------------------

function lireOctets(descripteur, longueur, position) {
  const tampon = Buffer.alloc(longueur);
  const lus = fs.readSync(descripteur, tampon, 0, longueur, position);
  return lus === longueur ? tampon : null;
}

function lireUnBloc(descripteur, position, taille) {
  const prefixe = lireOctets(descripteur, TAILLE_LONGUEUR, position);
  if (!prefixe) return { ok: false, raison: "longueur" };
  const longueur = prefixe.readUInt32LE(0);
  const debut = position + TAILLE_LONGUEUR;
  if (longueur < 1 || longueur > TAILLE_MAX_BLOC || debut + longueur > taille) {
    return { ok: false, raison: "longueur" };
  }
  const corps = lireOctets(descripteur, longueur, debut);
  if (!corps) return { ok: false, raison: "longueur" };
  try {
    return { ok: true, bloc: JSON.parse(corps.toString("utf8")), suite: debut + longueur };
  } catch {
    return { ok: false, raison: "json" };
  }
}

function lireBlocsOuverts(descripteur, taille) {
  const entete = lireOctets(descripteur, TAILLE_ENTETE, 0);
  if (!entete) return { ok: false, raison: "illisible" };
  if (entete.readUInt32LE(0) !== SIGNATURE) return { ok: false, raison: "signature" };

  const annonces = entete.readUInt32LE(4);
  if (annonces < 1 || annonces > BLOCS_ANNONCES_MAX) return { ok: false, raison: "blocs" };

  // Le premier bloc est indispensable. Un second bloc abime ne fait pas
  // perdre le premier : la bataille garde au moins sa fiche reduite.
  const premier = lireUnBloc(descripteur, TAILLE_ENTETE, taille);
  if (!premier.ok) return premier;
  const blocs = [premier.bloc];
  if (annonces >= BLOCS_LUS_MAX) {
    const second = lireUnBloc(descripteur, premier.suite, taille);
    if (second.ok) blocs.push(second.bloc);
  }
  return { ok: true, blocs };
}

/**
 * Lit les blocs JSON d'un replay termine. Ne jette jamais.
 *
 * @returns {{ok: true, blocs: unknown[]} | {ok: false, raison: string}}
 */
function lireBlocs(chemin) {
  let descripteur = null;
  try {
    descripteur = fs.openSync(chemin, "r");
    const etat = fs.fstatSync(descripteur);
    if (!etat.isFile() || etat.size < TAILLE_ENTETE) return { ok: false, raison: "illisible" };
    return lireBlocsOuverts(descripteur, etat.size);
  } catch {
    return { ok: false, raison: "illisible" };
  } finally {
    if (descripteur !== null) {
      try {
        fs.closeSync(descripteur);
      } catch {
        // Rien a rattraper : le fichier etait ouvert en lecture seule.
      }
    }
  }
}

// ---- construction du bilan -----------------------------------------

function estObjet(valeur) {
  return valeur !== null && typeof valeur === "object" && !Array.isArray(valeur);
}

function texte(valeur) {
  if (typeof valeur !== "string" || valeur.length > LONGUEUR_MAX_TEXTE) return null;
  return TEXTE_SUR.test(valeur) ? valeur : null;
}

function nombre(valeur) {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) return null;
  if (valeur < 0 || valeur > NOMBRE_MAX) return null;
  return Math.round(valeur);
}

/** « 09.12.2026 23:25:13 » devient « 2026-12-09T23:25:13 », heure du poste. */
function lireDebut(valeur) {
  if (typeof valeur !== "string") return null;
  const m = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(valeur);
  if (!m) return null;
  const [jour, mois, , heure, minute, seconde] = m.slice(1).map(Number);
  const plausible = jour >= 1 && jour <= 31 && mois >= 1 && mois <= 12 && heure < 24 && minute < 60 && seconde < 60;
  return plausible ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6]}` : null;
}

function lireVersionDuJeu(debut) {
  for (const champ of [debut.clientVersionFromXml, debut.clientVersionFromExe]) {
    if (typeof champ !== "string") continue;
    const m = /(?:^|v\.)(\d+(?:\.\d+){1,4})(?:\s|$)/.exec(champ.slice(0, LONGUEUR_MAX_TEXTE));
    if (m) return m[1];
  }
  return null;
}

/**
 * Rend la section commune et les sections personnelles du bloc de
 * resultats, ou `null`. La section personnelle a une entree par char
 * joue (une seule sur les fichiers observes), plus `avatar`.
 */
function lireResultats(bloc) {
  if (!Array.isArray(bloc) || !estObjet(bloc[0])) return null;
  const { common, personal } = bloc[0];
  if (!estObjet(common) || !estObjet(personal)) return null;
  const chars = Object.keys(personal)
    .filter((nom) => nom !== "avatar" && estObjet(personal[nom]))
    .map((nom) => personal[nom]);
  return chars.length > 0 ? { commun: common, chars } : null;
}

/** Somme d'un compteur sur les chars joues ; `null` si aucun ne le porte. */
function additionner(chars, champs) {
  const valeurs = chars.flatMap((char) => champs.map((champ) => nombre(char[champ]))).filter((n) => n !== null);
  return valeurs.length > 0 ? valeurs.reduce((somme, n) => somme + n, 0) : null;
}

function lireIssue(commun, chars) {
  const gagnante = nombre(commun.winnerTeam);
  const equipe = nombre(chars[0].team);
  if (gagnante === null || equipe === null) return null;
  if (gagnante === 0) return "nul";
  return gagnante === equipe ? "victoire" : "defaite";
}

/** Vrai si un char au moins a fini la bataille intact. */
function lireSurvie(chars) {
  const raisons = chars.map((char) => char.deathReason).filter((r) => typeof r === "number" && Number.isFinite(r));
  return raisons.length > 0 ? raisons.includes(CHAR_INTACT) : null;
}

function lireChiffres(chars) {
  const chiffres = {};
  for (const [nom, champ] of Object.entries(CHIFFRES)) chiffres[nom] = additionner(chars, [champ]);
  chiffres.degatsAssistes = additionner(chars, CHAMPS_ASSISTANCE);
  return chiffres;
}

// ---- les deux equipes, en sommes -----------------------------------

/** Trente chars par bataille ; au-dela de cette borne, la section n'est pas lue. */
const CHARS_PAR_BATAILLE_MAX = 64;

function equipeVide() {
  return { chars: 0, degats: 0, destructions: 0, survivants: 0 };
}

/** Equipe d'un char : dans ses resultats, sinon dans l'une des deux listes de depart. */
function equipeDuChar(entrees, ...listes) {
  for (const source of [...entrees, ...listes]) {
    const equipe = estObjet(source) ? nombre(source.team) : null;
    if (equipe === 1 || equipe === 2) return equipe;
  }
  return null;
}

/** Les compteurs d'UN char, tous ses passages additionnes. Aucun nom, aucun compte. */
function lireUnChar(entrees) {
  return {
    degats: additionner(entrees, ["damageDealt"]) ?? 0,
    destructions: additionner(entrees, ["kills"]) ?? 0,
    experience: additionner(entrees, ["xp"]) ?? 0,
    survivant: entrees.some((entree) => entree.deathReason === CHAR_INTACT),
  };
}

/**
 * L'experience du joueur COMPARABLE a celle des autres chars.
 *
 * ⚠️ Le `xp` du joueur porte ses bonus (compte premium, premiere victoire
 * du jour) ; celui des autres chars, dans `vehicles`, est l'experience de
 * base. Comparer les deux donnait « 1 sur 15 » a une bataille que le jeu
 * classait 9e (fiche reelle du 12 dec. 2026 : xp 2885, originalXP 769,
 * fareTeamXPPosition 9). Le rang se calcule donc sur `originalXP`, et
 * reste `null` s'il manque : rien n'est invente.
 */
function experienceDeBase(chars) {
  if (chars.some((char) => nombre(char.originalXP) === null)) return null;
  return additionner(chars, ["originalXP"]);
}
/** Rang dans l'equipe : 1 + le nombre de chars allies qui ont fait strictement mieux. */
function rang(allies, valeur, champ) {
  if (valeur === null) return null;
  return 1 + allies.filter((char) => char[champ] > valeur).length;
}

/**
 * Les deux equipes d'une bataille, reduites a des SOMMES, et le rang du
 * joueur du poste dans la sienne.
 *
 * ⚠️ DONNEES DE TIERS. La section `vehicles` porte un identifiant de
 * compte par char. Rien n'en est recopie : ni nom, ni compte, ni char,
 * ni chiffre rattache a un joueur — seulement des totaux par equipe et
 * deux rangs. `null` si la section manque ou n'a pas la forme
 * attendue : rien n'est invente.
 */
function lireEquipes(bloc, depart, chars) {
  const tete = Array.isArray(bloc) && estObjet(bloc[0]) ? bloc[0] : null;
  const equipeDuJoueur = nombre(chars[0].team);
  if (!tete || !estObjet(tete.vehicles) || (equipeDuJoueur !== 1 && equipeDuJoueur !== 2)) return null;
  const identifiants = Object.keys(tete.vehicles);
  if (identifiants.length < 2 || identifiants.length > CHARS_PAR_BATAILLE_MAX) return null;

  const effectifs = estObjet(bloc[1]) ? bloc[1] : {};
  const auDepart = estObjet(depart.vehicles) ? depart.vehicles : {};
  const alliee = equipeVide();
  const adverse = equipeVide();
  const allies = [];
  for (const identifiant of identifiants) {
    const brut = tete.vehicles[identifiant];
    const entrees = (Array.isArray(brut) ? brut : [brut]).filter(estObjet);
    const equipe = equipeDuChar(entrees, effectifs[identifiant], auDepart[identifiant]);
    // Un seul char sans equipe connue : les sommes seraient fausses.
    if (entrees.length === 0 || equipe === null) return null;
    const char = lireUnChar(entrees);
    const somme = equipe === equipeDuJoueur ? alliee : adverse;
    somme.chars += 1;
    somme.degats += char.degats;
    somme.destructions += char.destructions;
    somme.survivants += char.survivant ? 1 : 0;
    if (equipe === equipeDuJoueur) allies.push(char);
  }
  if (alliee.chars === 0 || adverse.chars === 0) return null;
  return {
    alliee,
    adverse,
    rangAuxDegats: rang(allies, additionner(chars, ["damageDealt"]), "degats"),
    rangALExperience: rang(allies, experienceDeBase(chars), "experience"),
  };
}

/**
 * Les memes sommes et les memes rangs, a partir de lignes deja reduites
 * (une par char : `team`, `damageDealt`, `kills`, `xp`, `deathReason`).
 * C'est la forme que le mod Battle Report ecrit (`fiches-mod.js`) : il
 * ne sort lui-meme ni nom ni compte. `null` au moindre doute.
 */
function equipesDepuisLignes(lignes, chars) {
  const equipeDuJoueur = nombre(chars[0].team);
  if (!Array.isArray(lignes) || (equipeDuJoueur !== 1 && equipeDuJoueur !== 2)) return null;
  if (lignes.length < 2 || lignes.length > CHARS_PAR_BATAILLE_MAX) return null;
  const alliee = equipeVide();
  const adverse = equipeVide();
  const allies = [];
  for (const ligne of lignes) {
    const equipe = estObjet(ligne) ? nombre(ligne.team) : null;
    if (equipe !== 1 && equipe !== 2) return null;
    const char = lireUnChar([ligne]);
    const somme = equipe === equipeDuJoueur ? alliee : adverse;
    somme.chars += 1;
    somme.degats += char.degats;
    somme.destructions += char.destructions;
    somme.survivants += char.survivant ? 1 : 0;
    if (equipe === equipeDuJoueur) allies.push(char);
  }
  if (alliee.chars === 0 || adverse.chars === 0) return null;
  return {
    alliee,
    adverse,
    rangAuxDegats: rang(allies, additionner(chars, ["damageDealt"]), "degats"),
    rangALExperience: rang(allies, experienceDeBase(chars), "experience"),
  };
}

/**
 * Les resultats du joueur a partir de la section commune et de ses
 * chars : la partie d'un bilan qu'un replay quitte avant la fin n'a pas.
 * Memes regles que pour un replay — c'est ce qui permet au resultat
 * remis par le mod de completer une fiche reduite sans ecart de calcul.
 */
function resultatsDuJoueur(commun, chars, lignesDEquipe) {
  return {
    resultat: lireIssue(commun, chars),
    dureeSecondes: nombre(commun.duration),
    survie: lireSurvie(chars),
    chiffres: lireChiffres(chars),
    equipes: equipesDepuisLignes(lignesDEquipe, chars),
  };
}

/** Cles d'une equipe et des rangs, pour qui doit revalider un bilan stocke. */
const NOMS_D_UNE_EQUIPE = Object.freeze(Object.keys(equipeVide()));
const NOMS_DES_RANGS = Object.freeze(["rangAuxDegats", "rangALExperience"]);

/** Identifiant local et stable d'une bataille ; rien du serveur n'y figure en clair. */
function identifiant(debut, carte, char) {
  return crypto.createHash("sha256").update(`${debut}|${carte}|${char}`).digest("hex").slice(0, 16);
}

/**
 * Construit le bilan d'une bataille a partir des blocs d'un replay.
 * Sans bloc de resultats, rend une fiche reduite (`complet: false`) :
 * rien n'est invente. Rend `null` sans date de bataille : c'est elle qui
 * distingue deux batailles sur la meme carte avec le meme char.
 */
function construireBilan(blocs) {
  if (!Array.isArray(blocs) || !estObjet(blocs[0])) return null;
  const depart = blocs[0];
  const debut = lireDebut(depart.dateTime);
  if (debut === null) return null;
  const carte = texte(depart.mapName);
  const char = texte(depart.playerVehicle);

  const resultats = lireResultats(blocs[1]);
  return {
    id: identifiant(debut, carte, char),
    complet: resultats !== null,
    debut,
    carte,
    char,
    mode: texte(depart.gameplayID),
    typeDeBataille: nombre(depart.battleType),
    versionDuJeu: lireVersionDuJeu(depart),
    resultat: resultats ? lireIssue(resultats.commun, resultats.chars) : null,
    dureeSecondes: resultats ? nombre(resultats.commun.duration) : null,
    survie: resultats ? lireSurvie(resultats.chars) : null,
    chiffres: resultats ? lireChiffres(resultats.chars) : null,
    equipes: resultats ? lireEquipes(blocs[1], depart, resultats.chars) : null,
    complement: null,
    // Ce module ne lit que des replays ; le mod Battle Report peut
    // completer une fiche reduite, et c'est alors `fiches-mod.js` qui le dit.
    source: "replay",
  };
}

/**
 * Lit un replay termine et rend son bilan. Ne jette jamais.
 *
 * @returns {{ok: true, bilan: object} | {ok: false, raison: string}}
 */
function lireBilan(chemin) {
  const lu = lireBlocs(chemin);
  if (!lu.ok) return lu;
  const bilan = construireBilan(lu.blocs);
  return bilan ? { ok: true, bilan } : { ok: false, raison: "forme" };
}

/**
 * Le premier bloc seulement, pour World of Warships (`wows/batailles.js`) :
 * meme en-tete, mais un deuxieme bloc vide.
 *
 * ⚠️ BRUT, donnees de tiers comprises : l'appelant ne recopie que des
 * champs nommes.
 *
 * @returns {{ok: true, bloc: unknown} | {ok: false, raison: string}}
 */
function lirePremierBloc(chemin) {
  const lu = lireBlocs(chemin);
  return lu.ok ? { ok: true, bloc: lu.blocs[0] } : lu;
}

// ⚠️ `lireBlocs` rend les blocs BRUTS, donnees de tiers comprises : il
// n'est expose que pour ses tests. Le reste de l'application passe par
// `lireBilan`.
module.exports = {
  CHARS_PAR_BATAILLE_MAX,
  NOMS_DES_CHIFFRES,
  NOMS_DES_RANGS,
  NOMS_D_UNE_EQUIPE,
  SIGNATURE,
  construireBilan,
  estObjet,
  identifiant,
  lireBilan,
  lirePremierBloc,
  nombre,
  resultatsDuJoueur,
  texte,
  pourLesTests: { lireBlocs },
};
