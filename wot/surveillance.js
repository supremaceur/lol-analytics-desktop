// =====================================================================
// DRAFTELYX — World of Tanks : une observation du poste
// =====================================================================
//
// Relie les trois briques du socle : la liste des processus
// (`processus.js`), la reconnaissance de l'installation
// (`installation.js`) et le suivi de session (`session.js`).
//
// Les deux appels a Windows sont INJECTES : ce module ne lance rien
// lui-meme. L'agent lui donne les vraies commandes, les tests de
// fausses.
//
// ⚠️ UNE OBSERVATION RATEE N'EST PAS UNE OBSERVATION VIDE. Si la liste
// des processus ne peut pas etre lue, on ne conclut RIEN : ni que le
// jeu tourne, ni qu'il est ferme. Sans cette distinction, une commande
// qui echoue deux fois de suite fermerait la session — et, avec
// l'option correspondante, l'application.

const { installationsDuGameCenter, reconnaitreExecutable } = require("./installation");
const { etatInitial, observer } = require("./session");

/**
 * @param {object} dependances
 * @param {() => Promise<number[]>} dependances.listerPids
 * @param {(pids: number[]) => Promise<Map<number, string | null>>} dependances.lireChemins
 * @param {(chemin: string) => object | null} [dependances.reconnaitre]
 * @param {() => object[]} [dependances.installationsConnues]
 * @param {(message: string) => void} [dependances.journal]
 * @param {number} [dependances.tolerance]
 */
function creerSurveillance(dependances) {
  const {
    listerPids,
    lireChemins,
    reconnaitre = reconnaitreExecutable,
    installationsConnues = installationsDuGameCenter,
    journal = () => {},
    tolerance,
  } = dependances;

  let etat = etatInitial();
  /** Processus reconnus a la derniere observation reussie, avec leur role. */
  let derniersReconnus = [];
  /**
   * Ce qu'on sait deja de chaque numero de processus : sa description,
   * ou `null` s'il a ete refuse. Evite de relire le chemin — l'appel
   * couteux — a chaque observation.
   * @type {Map<number, object | null>}
   */
  const connus = new Map();

  function decrire(pid, chemin) {
    if (chemin === null) {
      // Windows refuse le chemin : jeu lance en administrateur, agent
      // qui ne l'est pas. On ne peut rien verifier. On l'accepte
      // seulement si une installation est connue par ailleurs, et on le
      // dit : `verifie` reste faux.
      const [installation] = installationsConnues();
      if (!installation) {
        journal(`processus ${pid} refuse : chemin illisible et aucune installation connue`);
        return null;
      }
      journal(`processus ${pid} accepte sans verification du chemin`);
      return {
        pid,
        role: "inconnu",
        racine: null,
        version: installation.version,
        royaume: installation.royaume,
        verifie: false,
      };
    }
    const installation = reconnaitre(chemin);
    if (!installation) {
      journal(`processus ${pid} refuse : il ne vient pas d'une installation du jeu`);
      return null;
    }
    journal(`processus ${pid} reconnu : ${installation.role}, version ${installation.version}`);
    return {
      pid,
      role: installation.role,
      racine: installation.racine,
      version: installation.version,
      royaume: installation.royaume,
      verifie: true,
    };
  }

  /**
   * @param {number} maintenant horodatage en millisecondes
   * @returns {Promise<{ manquee: boolean, evenements: object[] }>}
   */
  async function observerUneFois(maintenant) {
    let pids;
    try {
      pids = await listerPids();
    } catch (erreur) {
      journal(`liste des processus illisible : ${erreur?.message || erreur}`);
      return { manquee: true, evenements: [] };
    }

    for (const pid of [...connus.keys()]) {
      if (!pids.includes(pid)) connus.delete(pid);
    }

    const nouveaux = pids.filter((pid) => !connus.has(pid));
    if (nouveaux.length > 0) {
      let chemins;
      try {
        chemins = await lireChemins(nouveaux);
      } catch (erreur) {
        // ⚠️ Observation MANQUEE, et non « aucun jeu ». Un processus
        // qu'on n'a pas pu identifier n'est pas un processus absent :
        // le compter comme tel fermait la session d'un jeu qui venait
        // de redemarrer (relecture du 9 decembre 2026). Rien n'est mis
        // en memoire : on reessaiera a l'observation suivante.
        journal(`chemins illisibles : ${erreur?.message || erreur}`);
        return { manquee: true, evenements: [] };
      }
      for (const pid of nouveaux) {
        // Absent de la reponse : le processus a disparu entre les deux
        // appels. On ne retient rien.
        if (chemins.has(pid)) connus.set(pid, decrire(pid, chemins.get(pid)));
      }
    }

    const reconnus = pids.map((pid) => connus.get(pid)).filter(Boolean);
    derniersReconnus = reconnus;
    const resultat = observer(etat, reconnus, maintenant, { tolerance });
    etat = resultat.etat;
    return { manquee: false, evenements: resultat.evenements };
  }

  return { observerUneFois, etat: () => etat, reconnus: () => [...derniersReconnus] };
}

module.exports = { creerSurveillance };
