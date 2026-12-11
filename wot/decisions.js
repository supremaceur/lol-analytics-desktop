// =====================================================================
// DRAFTELYX — World of Tanks : decisions de l'application
// =====================================================================
//
// Ce que l'application DECIDE a partir de ce que l'agent lui annonce,
// sorti du code Electron pour etre testable : `pont.js` execute, ce
// fichier choisit.

const { BILANS_MAX, normaliserBilans } = require("./bilans");
const { MODS_MAX } = require("./mods");
const { FORME_DE_CODE } = require("./codes-mods");

/** Un mot d'une liste fermee : identifiant, etat, motif, nom de journal. */
const MOT = /^[a-z0-9_.-]{1,40}$/;
const JOURNAL_AFFICHE = 50;
const PASTILLES = ["vert", "orange", "rouge", "gris"];

/**
 * L'agent doit-il lancer l'application ? Seulement si la surveillance et
 * l'ouverture avec le jeu sont actives, que le jeu tourne ENCORE, et
 * qu'aucune application n'ecoute deja l'agent.
 *
 * Reevalue au moment d'agir : entre la detection et l'ouverture differee,
 * le jeu a pu se fermer et les reglages changer.
 *
 * @param {{ reglages: object | null, jeu: string, clients: number }} contexte
 * @returns {boolean}
 */
function doitOuvrirApplication({ reglages, jeu, clients }) {
  return (
    Boolean(reglages) &&
    reglages.surveillance === true &&
    reglages.ouvrirAvecLeJeu === true &&
    jeu === "present" &&
    clients === 0
  );
}

/**
 * Apres quel delai l'agent doit-il PREPARER l'ouverture de l'application ?
 *
 * ⚠️ Un jeu « redemarre » compte aussi (essai reel du 9 decembre 2026) :
 * ferme puis relance en moins de dix secondes, il ne produit ni
 * fermeture ni nouvelle detection -- la session continue. L'application,
 * fermee entre-temps, ne se rouvrait donc jamais. Si elle est encore
 * ouverte, `doitOuvrirApplication` dira non : rien ne change pour elle.
 *
 * @param {{ type?: string, dejaEnCours?: boolean } | null | undefined} evenement
 * @param {number} delaiDeGrace attente quand l'agent demarre apres le jeu
 * @returns {number | null} millisecondes ; `null` : cet evenement n'ouvre rien
 */
function delaiAvantOuverture(evenement, delaiDeGrace) {
  if (evenement?.type === "jeu-detecte") return evenement.dejaEnCours === true ? delaiDeGrace : 0;
  if (evenement?.type === "jeu-redemarre") return 0;
  return null;
}

const SESSIONS_AFFICHEES = 10;
/**
 * Bilans de bataille envoyes a la page : tous ceux que le poste garde
 * (20 avant la Phase 9). La page les lit sans rien renvoyer au site.
 */
const BILANS_AFFICHES = BILANS_MAX;
/** La page refuse un etat de plus de 16 installations : ne jamais en envoyer autant. */
const INSTALLATIONS_AFFICHEES = 8;

/**
 * L'appel vient-il bien d'une page du site ?
 *
 * ⚠️ L'interface est un SITE DISTANT. Un cadre tiers charge dans une
 * page, ou une page d'erreur locale, ne doit pas pouvoir lire ni
 * changer les reglages du poste. `https` est exige ; `http` n'est
 * tolere que hors empaquetage, pour le serveur local de developpement.
 *
 * @param {string | undefined | null} url adresse du cadre emetteur
 * @param {(hote: string) => boolean} estHoteAutorise
 * @param {boolean} empaquetee
 * @returns {boolean}
 */
function origineAutorisee(url, estHoteAutorise, empaquetee) {
  let adresse;
  try {
    adresse = new URL(String(url));
  } catch {
    return false;
  }
  const protocoleAccepte = adresse.protocol === "https:" || (!empaquetee && adresse.protocol === "http:");
  return protocoleAccepte && estHoteAutorise(adresse.host);
}

/**
 * La fenetre montre-t-elle deja l'ecran demande ?
 *
 * ⚠️ « Deja dessus » inclut la page de connexion qui y RAMENE. Un
 * joueur non connecte y est redirige ; sans ce cas, chaque nouveau
 * signal rechargeait la page et effacait le mot de passe en cours de
 * saisie (constate a l'essai du 9 decembre 2026).
 *
 * @param {string | undefined | null} urlCourante
 * @param {string} urlSection adresse complete de l'ecran
 * @returns {boolean}
 */
function dejaSurLaSection(urlCourante, urlSection) {
  let courante;
  let section;
  try {
    courante = new URL(String(urlCourante));
    section = new URL(urlSection);
  } catch {
    return false;
  }
  if (courante.origin !== section.origin) return false;
  const sous = (chemin) => chemin === section.pathname || chemin.startsWith(`${section.pathname}/`);
  if (sous(courante.pathname)) return true;
  const retour = courante.searchParams.get("retour");
  if (courante.pathname !== "/connexion" || retour === null || retour.includes("..")) return false;
  return sous(retour.split(/[?#]/)[0]);
}

/**
 * Que faire quand l'etat du jeu change ?
 *
 * @param {object} contexte
 * @param {"absent" | "present" | null} contexte.avant `null` : inconnu
 * @param {"absent" | "present"} contexte.apres
 * @param {object} contexte.reglages
 * @param {boolean} contexte.ouverteParLAgent l'application a ete lancee par l'agent
 * @returns {"activer-section" | "quitter" | null}
 */
function actionSurChangement({ avant, apres, reglages, ouverteParLAgent }) {
  if (apres === "present" && avant !== "present") {
    return reglages.ouvrirAvecLeJeu ? "activer-section" : null;
  }
  if (apres === "absent" && avant === "present") {
    // ⚠️ On ne ferme JAMAIS une application que le joueur a ouverte
    // lui-meme : il peut etre en train de s'en servir pour autre chose.
    return reglages.fermerApresLeJeu && ouverteParLAgent ? "quitter" : null;
  }
  return null;
}

/**
 * Ce que la page recoit. Construit champ par champ : ni chemin, ni
 * numero de processus, ni rien que ce fichier ne nomme.
 *
 * @param {object} sources
 * @param {object} sources.reglages
 * @param {object | null} sources.etatAgent dernier etat recu, `null` si l'agent est injoignable
 * @param {object[]} sources.installations
 * @param {object[]} sources.sessions
 * @param {boolean} sources.demarrageWindows ce que Windows dit, pas ce que le reglage demande
 * @param {unknown} [sources.bilans] contenu du registre des bilans, repasse au crible ici
 * @param {object[]} [sources.mods] ce que `releverMods` rend, par installation
 * @param {object[]} [sources.sante] ce que `diagnostiquer` rend, par installation
 * @param {object | null} [sources.garage] ce que `garage.js` rend, DEJA passe a son crible
 */
function instantane({ reglages, etatAgent, installations, sessions, demarrageWindows, bilans, mods = [], pack = null, sante = [], journalMods = [], garage = null }) {
  const { version: _version, ...reglagesVisibles } = reglages;
  return {
    reglages: reglagesVisibles,
    agent: { actif: etatAgent !== null, depuis: etatAgent?.agentDepuis ?? null },
    jeu: etatAgent
      ? {
          etat: etatAgent.jeu,
          depuis: etatAgent.depuis,
          version: etatAgent.version,
          royaume: etatAgent.royaume,
          verifie: etatAgent.verifie,
        }
      : { etat: "inconnu", depuis: null, version: null, royaume: null, verifie: false },
    installations: installations
      .slice(0, INSTALLATIONS_AFFICHEES)
      .map((i) => ({ version: i.version ?? null, royaume: i.royaume ?? null })),
    sessions: reglages.suiviDeSession
      ? sessions.slice(0, SESSIONS_AFFICHEES).map((s) => ({
          debut: s.debut,
          fin: s.fin,
          version: s.version,
          royaume: s.royaume,
        }))
      : [],
    bilans: reglages.bilansDeBataille ? normaliserBilans(bilans).slice(0, BILANS_AFFICHES) : [],
    demarrageWindows: demarrageWindows === true,
    // Phase 5, lot 2 : les mods Draftelyx poses dans le jeu. Lecture seule.
    mods: (Array.isArray(mods) ? mods : []).slice(0, INSTALLATIONS_AFFICHEES).map((m) => ({
      version: m.version ?? null,
      royaume: m.royaume ?? null,
      dossier: m.dossier ?? null,
      draftelyx: (Array.isArray(m.draftelyx) ? m.draftelyx : []).slice(0, MODS_MAX).map((mod) => ({
        id: mod.id,
        version: mod.version,
        courant: mod.courant === true,
        octets: mod.octets ?? null,
      })),
      autres: Number.isSafeInteger(m.autres) ? m.autres : 0,
    })),
    // Phase 5, lot 3 : ce que l'application sait poser, ses sauvegardes et
    // son historique. `null` : cette application ne pose rien.
    packMods: pack
      ? {
          paquets: pack.paquets.map((p) => ({ id: p.id, version: p.version, octets: p.octets })),
          sauvegardes: pack.sauvegardes.map((s) => ({
            id: s.id,
            quand: s.quand,
            automatique: s.automatique === true,
            jeu: s.jeu ?? null,
            mods: s.mods.map((m) => ({ id: m.id, version: m.version })),
          })),
          historique: pack.historique.map((e) => ({
            quand: e.quand,
            action: e.action,
            mod: e.mod ?? null,
            version: e.version ?? null,
          })),
        }
      : null,
    // Phase 6, lot 2 : la sante de nos mods, par installation. Lecture
    // seule ; des mots d'une liste fermee, jamais une ligne du journal.
    santeMods: (Array.isArray(sante) ? sante : []).slice(0, INSTALLATIONS_AFFICHEES).map((s) => ({
      dossier: typeof s?.dossier === "string" ? s.dossier : null,
      journal:
        s?.journal && MOT.test(s.journal.fichier ?? "") && typeof s.journal.quand === "string"
          ? { fichier: s.journal.fichier, quand: s.journal.quand }
          : null,
      mods: (Array.isArray(s?.mods) ? s.mods : []).slice(0, MODS_MAX).flatMap((mod) =>
        MOT.test(mod?.id ?? "") && PASTILLES.includes(mod.pastille)
          ? [
              {
                id: mod.id,
                version: String(mod.version),
                pastille: mod.pastille,
                codes: (Array.isArray(mod.codes) ? mod.codes : []).filter((c) => FORME_DE_CODE.test(c)).slice(0, 12),
                controles: (Array.isArray(mod.controles) ? mod.controles : [])
                  .filter((c) => MOT.test(c?.id ?? "") && MOT.test(c.etat ?? "") && MOT.test(c.motif ?? ""))
                  .slice(0, 16)
                  .map((c) => ({ id: c.id, etat: c.etat, motif: c.motif, code: FORME_DE_CODE.test(c.code ?? "") ? c.code : null })),
              },
            ]
          : [],
      ),
    })),
    // Phase 6, lot 3 : ce qui n'a pas marche, deja passe au crible par
    // `journal-mods.js`. Des mots et des codes, rien d'autre.
    journalMods: (Array.isArray(journalMods) ? journalMods : []).slice(0, JOURNAL_AFFICHE).map((e) => ({
      quand: e.quand,
      mod: e.mod ?? null,
      version: e.version ?? null,
      service: e.service,
      operation: e.operation,
      code: e.code,
      incident: e.incident,
      diagnostic: e.diagnostic,
      action: e.action,
      resultat: e.resultat,
    })),
    // Phase 10 : la configuration des chars, ecrite par le mod Garage
    // Insight et deja passee au crible de `garage.js`. `null` : pas de
    // fichier du mod sur ce poste.
    garage: garage && Array.isArray(garage.chars) ? garage : null,
  };
}

module.exports = {
  BILANS_AFFICHES,
  SESSIONS_AFFICHEES,
  actionSurChangement,
  dejaSurLaSection,
  delaiAvantOuverture,
  doitOuvrirApplication,
  instantane,
  origineAutorisee,
};
