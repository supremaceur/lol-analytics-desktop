// ============================================================
// DRAFTELYX — World of Tanks : le journal structure des mods
// ============================================================
//
// Phase 6 (sante des mods), lot 3. L'historique de l'installeur note ce
// qui a REUSSI. Ce journal note ce qui ne va pas : une operation refusee,
// une anomalie vue par le diagnostic. Les deux se completent, aucun ne
// double l'autre.
//
// Une entree repond a dix questions (programme de la phase) : quand,
// quel mod, quelle version, quel service, quelle operation, quel code,
// quel incident, quel diagnostic, quelle action, quel resultat.
//
//   - le CODE dit le genre de probleme ; il vient de `codes-mods.js` et
//     son sens est au catalogue du site ;
//   - l'INCIDENT designe une occurrence, a recopier pour en parler. Meme
//     forme que sur le site : `INC-` et six signes lisibles a l'oral.
//
// Tout est une liste fermee de mots : ni chemin, ni ligne du journal du
// jeu, ni message d'erreur du systeme. Le fichier reste sur le poste,
// dans les donnees de l'application, hors du dossier du jeu.

const crypto = require("node:crypto");
const path = require("node:path");

const { CODES_MOD, FORME_DE_CODE } = require("./codes-mods");
const { lireJson, ecrireJson } = require("./fichier-json");

const FICHIER_JOURNAL = "wot-mods-journal.json";
const ENTREES_MAX = 200;
/** Une anomalie deja notee n'est pas renotee avant ce delai. */
const SILENCE_MS = 24 * 60 * 60 * 1000;

const MOT = /^[a-z0-9_.-]{1,40}$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const INCIDENT = /^INC-[A-HJ-NP-Z2-9]{6}$/;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sans I, O, 0, 1

const SERVICES = ["installeur", "diagnostic"];
const RESULTATS = ["refuse", "constate"];

/** Le code d'un refus de l'installeur ou du pont. Absent : ce n'est pas une anomalie. */
const CODE_DU_MOTIF = Object.freeze({
  "aucune-installation": CODES_MOD.INSTALLATION_INCONNUE,
  "dossier-mods-absent": CODES_MOD.DOSSIER_ABSENT,
  "dossier-inconnu": CODES_MOD.DOSSIER_ABSENT,
  "paquet-inconnu": CODES_MOD.PAQUET_EMBARQUE_ALTERE,
  "paquet-corrompu": CODES_MOD.PAQUET_EMBARQUE_ALTERE,
  "jeu-en-cours": CODES_MOD.JEU_EN_COURS,
  "fichier-verrouille": CODES_MOD.ECRITURE_REFUSEE,
  "erreur-disque": CODES_MOD.ECRITURE_REFUSEE,
  "ecriture-incomplete": CODES_MOD.ECRITURE_REFUSEE,
  "sauvegarde-inconnue": CODES_MOD.SAUVEGARDE_ALTEREE,
  "sauvegarde-corrompue": CODES_MOD.SAUVEGARDE_ALTEREE,
  "reparation-echouee": CODES_MOD.REPARATION_ECHOUEE,
  "restauration-echouee": CODES_MOD.RESTAURATION_ECHOUEE,
});

/** Ce que l'on propose au joueur pour un code. Des mots, que la page traduit. */
const ACTION_DU_CODE = Object.freeze({
  [CODES_MOD.INSTALLATION_INCONNUE]: "verifier-installation",
  [CODES_MOD.DOSSIER_ABSENT]: "verifier-installation",
  [CODES_MOD.PAQUET_EMBARQUE_ALTERE]: "reinstaller-application",
  [CODES_MOD.PAQUET_POSE_DIFFERENT]: "reparer",
  [CODES_MOD.ANCIEN_DOSSIER]: "reparer",
  [CODES_MOD.DOUBLON]: "reparer",
  [CODES_MOD.JEU_EN_COURS]: "fermer-le-jeu",
  [CODES_MOD.ECRITURE_REFUSEE]: "reessayer",
  [CODES_MOD.SAUVEGARDE_ALTEREE]: "choisir-autre-sauvegarde",
  [CODES_MOD.ERREUR_AU_JOURNAL]: "reparer",
  [CODES_MOD.REPARATION_ECHOUEE]: "reessayer",
  [CODES_MOD.RESTAURATION_ECHOUEE]: "reinstaller-mod",
});

function nouvelIncident(hasard = crypto.randomInt) {
  let suffixe = "";
  for (let i = 0; i < 6; i += 1) suffixe += ALPHABET[hasard(ALPHABET.length)];
  return `INC-${suffixe}`;
}

/** Une entree relue du disque, repassee au crible. `null` si elle n'est pas des notres. */
function normaliser(e) {
  if (!e || typeof e !== "object") return null;
  if (typeof e.quand !== "string" || Number.isNaN(Date.parse(e.quand))) return null;
  if (!FORME_DE_CODE.test(e.code ?? "") || !INCIDENT.test(e.incident ?? "")) return null;
  if (!SERVICES.includes(e.service) || !RESULTATS.includes(e.resultat)) return null;
  if (![e.operation, e.diagnostic, e.action].every((mot) => MOT.test(mot ?? ""))) return null;
  return {
    quand: new Date(Date.parse(e.quand)).toISOString(),
    mod: MOT.test(e.mod ?? "") ? e.mod : null,
    version: VERSION.test(e.version ?? "") ? e.version : null,
    service: e.service,
    operation: e.operation,
    code: e.code,
    incident: e.incident,
    diagnostic: e.diagnostic,
    action: e.action,
    resultat: e.resultat,
  };
}

/**
 * @param {object} p
 * @param {string} p.dossierDonnees dossier de donnees de l'application
 * @param {() => number} [p.maintenant]
 * @param {(borne: number) => number} [p.hasard]
 */
function creerJournalDesMods({ dossierDonnees, maintenant = Date.now, hasard }) {
  const chemin = path.join(dossierDonnees, FICHIER_JOURNAL);

  /** Les entrees lisibles, de la plus recente a la plus ancienne. */
  function entrees() {
    const lu = lireJson(chemin);
    return (Array.isArray(lu?.entrees) ? lu.entrees : []).slice(0, ENTREES_MAX).flatMap((e) => {
      const propre = normaliser(e);
      return propre ? [propre] : [];
    });
  }

  function ajouter(nouvelles) {
    if (nouvelles.length === 0) return;
    try {
      ecrireJson(chemin, { entrees: [...nouvelles, ...entrees()].slice(0, ENTREES_MAX) });
    } catch {
      // Le journal est une aide au diagnostic : son echec ne defait rien.
    }
  }

  function fabriquer({ mod = null, version = null, service, operation, code, diagnostic, resultat }) {
    return normaliser({
      quand: new Date(maintenant()).toISOString(),
      mod,
      version,
      service,
      operation,
      code,
      incident: nouvelIncident(hasard),
      diagnostic,
      action: ACTION_DU_CODE[code] ?? "aucune",
      resultat,
    });
  }

  /**
   * Note une operation refusee. Rend l'incident a montrer au joueur, ou
   * `null` si ce refus n'est pas une anomalie (rien a sauvegarder, etc.).
   *
   * @param {{ operation: string, motif: string, mod?: string | null }} refus
   * @returns {{ code: string, incident: string } | null}
   */
  function noterRefus({ operation, motif, mod = null }) {
    const code = CODE_DU_MOTIF[motif];
    if (!code) return null;
    const entree = fabriquer({ mod, service: "installeur", operation, code, diagnostic: motif, resultat: "refuse" });
    if (!entree) return null;
    ajouter([entree]);
    return { code: entree.code, incident: entree.incident };
  }

  /**
   * Note les anomalies d'un diagnostic. Une meme anomalie (mod, version,
   * code, controle) n'est renotee qu'apres un jour : le diagnostic est
   * refait a chaque rafraichissement de la page.
   *
   * @param {ReturnType<import("./sante-mods").diagnostiquer>[]} sante
   * @returns {number} entrees ajoutees
   */
  function constater(sante) {
    const connues = entrees();
    const limite = maintenant() - SILENCE_MS;
    const deja = (e) =>
      connues.some(
        (c) =>
          c.service === "diagnostic" &&
          c.mod === e.mod &&
          c.version === e.version &&
          c.code === e.code &&
          c.diagnostic === e.diagnostic &&
          Date.parse(c.quand) >= limite,
      );
    const nouvelles = [];
    for (const installation of Array.isArray(sante) ? sante : []) {
      for (const mod of Array.isArray(installation?.mods) ? installation.mods : []) {
        for (const controle of Array.isArray(mod.controles) ? mod.controles : []) {
          if (!controle.code) continue;
          const entree = fabriquer({
            mod: mod.id,
            version: mod.version,
            service: "diagnostic",
            operation: controle.id,
            code: controle.code,
            diagnostic: controle.motif,
            resultat: "constate",
          });
          if (!entree || deja(entree) || nouvelles.some((n) => n.mod === entree.mod && n.code === entree.code && n.diagnostic === entree.diagnostic && n.version === entree.version)) continue;
          nouvelles.push(entree);
        }
      }
    }
    ajouter(nouvelles);
    return nouvelles.length;
  }

  /** Le joueur peut effacer ce que le poste a retenu. */
  function effacer() {
    ecrireJson(chemin, { entrees: [] });
  }

  return { constater, effacer, entrees, noterRefus };
}

module.exports = { ACTION_DU_CODE, CODE_DU_MOTIF, ENTREES_MAX, SILENCE_MS, creerJournalDesMods, nouvelIncident };
