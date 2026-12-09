// =====================================================================
// DRAFTELYX — World of Tanks : suivre une session de jeu
// =====================================================================
//
// L'agent regarde la liste des processus a intervalle regulier. Ce
// module transforme cette suite d'observations en EVENEMENTS : le jeu
// est apparu, il a redemarre, il est ferme.
//
// C'est une fonction pure : memes observations, memes evenements. Elle
// ne lit pas l'horloge et ne lance rien, ce qui permet de rejouer en
// test chaque cas particulier du programme sans jamais lancer le jeu.
//
// ⚠️ LA TOLERANCE. Entre deux observations, le jeu peut disparaitre un
// instant sans etre ferme : passage du lanceur au jeu, redemarrage du
// client apres un changement de reglages graphiques. Une seule
// observation vide ne ferme donc pas la session ; il en faut plusieurs
// de suite. Sans cela, l'application se fermerait et se rouvrirait a
// chaque redemarrage du client.

/** Observations vides consecutives avant de declarer le jeu ferme. */
const TOLERANCE_PAR_DEFAUT = 2;

/**
 * @typedef {object} ProcessusReconnu
 * @property {number} pid
 * @property {"jeu" | "lanceur" | "inconnu"} role
 * @property {string | null} racine
 * @property {string | null} version
 * @property {string | null} royaume
 * @property {boolean} verifie le chemin a ete lu et le dossier controle
 */

/**
 * @typedef {object} EtatSession
 * @property {"absent" | "present"} phase
 * @property {boolean} premiereObservation
 * @property {number[]} pids
 * @property {number | null} debut horodatage en millisecondes
 * @property {number | null} premiereAbsence
 * @property {number} absences
 * @property {ProcessusReconnu | null} reference le processus qui decrit la session
 */

/** @returns {EtatSession} */
function etatInitial() {
  return {
    phase: "absent",
    premiereObservation: true,
    pids: [],
    debut: null,
    premiereAbsence: null,
    absences: 0,
    reference: null,
  };
}

/** Le processus du jeu decrit mieux la session que son lanceur. */
function choisirReference(processus) {
  const ordre = { jeu: 0, lanceur: 1, inconnu: 2 };
  return [...processus].sort((a, b) => ordre[a.role] - ordre[b.role] || a.pid - b.pid)[0];
}

/**
 * @param {EtatSession} etat
 * @param {ProcessusReconnu[]} processus processus RECONNUS a cet instant
 * @param {number} maintenant horodatage en millisecondes
 * @param {{ tolerance?: number }} [options]
 * @returns {{ etat: EtatSession, evenements: object[] }}
 */
function observer(etat, processus, maintenant, options = {}) {
  const tolerance = options.tolerance ?? TOLERANCE_PAR_DEFAUT;
  const base = { ...etat, premiereObservation: false };
  const pids = processus.map((p) => p.pid).sort((a, b) => a - b);

  if (pids.length > 0) {
    const reference = choisirReference(processus);
    if (etat.phase === "absent") {
      return {
        etat: { ...base, phase: "present", pids, debut: maintenant, premiereAbsence: null, absences: 0, reference },
        evenements: [
          { type: "jeu-detecte", dejaEnCours: etat.premiereObservation, debut: maintenant, reference },
        ],
      };
    }
    // Aucun numero commun avec l'observation precedente : ce n'est plus
    // le meme processus, le client a redemarre. La session continue.
    const redemarre = etat.pids.length > 0 && !pids.some((pid) => etat.pids.includes(pid));
    // On garde la meilleure description connue : un lanceur vu d'abord
    // cede la place au jeu, jamais l'inverse.
    const garder = etat.reference && etat.reference.role === "jeu" && reference.role !== "jeu";
    return {
      etat: { ...base, pids, premiereAbsence: null, absences: 0, reference: garder ? etat.reference : reference },
      evenements: redemarre ? [{ type: "jeu-redemarre", reference }] : [],
    };
  }

  if (etat.phase === "absent") return { etat: base, evenements: [] };

  const absences = etat.absences + 1;
  const premiereAbsence = etat.premiereAbsence ?? maintenant;
  if (absences < tolerance) {
    return { etat: { ...base, pids: etat.pids, absences, premiereAbsence }, evenements: [] };
  }
  return {
    etat: { ...etatInitial(), premiereObservation: false },
    // La fin est l'instant ou le jeu a disparu, pas celui ou on en est
    // devenu certain.
    evenements: [{ type: "jeu-ferme", debut: etat.debut, fin: premiereAbsence, reference: etat.reference }],
  };
}

module.exports = { TOLERANCE_PAR_DEFAUT, etatInitial, observer };
