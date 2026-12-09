// =====================================================================
// DRAFTELYX — World of Tanks : decisions de l'application
// =====================================================================
//
// Ce que l'application DECIDE a partir de ce que l'agent lui annonce,
// sorti du code Electron pour etre testable : `pont.js` execute, ce
// fichier choisit.

const SESSIONS_AFFICHEES = 10;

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
 */
function instantane({ reglages, etatAgent, installations, sessions, demarrageWindows }) {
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
    installations: installations.map((i) => ({ version: i.version ?? null, royaume: i.royaume ?? null })),
    sessions: reglages.suiviDeSession
      ? sessions.slice(0, SESSIONS_AFFICHEES).map((s) => ({
          debut: s.debut,
          fin: s.fin,
          version: s.version,
          royaume: s.royaume,
        }))
      : [],
    demarrageWindows: demarrageWindows === true,
  };
}

module.exports = { SESSIONS_AFFICHEES, actionSurChangement, instantane, origineAutorisee };
