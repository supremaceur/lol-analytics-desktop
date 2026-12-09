// =====================================================================
// DRAFTELYX — World of Tanks : journal de l'agent
// =====================================================================
//
// L'agent n'a ni fenetre ni console : sans fichier, une panne ne
// laisserait aucune trace. Il ecrit donc dans SON fichier, distinct de
// celui de l'application — deux processus qui videraient le meme
// fichier au meme moment se perdraient des lignes.
//
// ⚠️ CE QUI N'Y ENTRE JAMAIS : un chemin (il peut contenir le nom du
// compte Windows), un pseudo, un contenu du jeu. Seulement des numeros
// de processus, des versions et des evenements.

const fs = require("node:fs");
const path = require("node:path");

const TAILLE_MAX_JOURNAL = 256 * 1024;

/**
 * @param {string} chemin
 * @returns {(message: string) => void} n'echoue jamais
 */
function creerJournal(chemin) {
  let dossierPret = false;
  return (message) => {
    try {
      if (!dossierPret) {
        fs.mkdirSync(path.dirname(chemin), { recursive: true });
        dossierPret = true;
      }
      // Rotation simple : au-dela de la limite on repart de zero.
      if (fs.existsSync(chemin) && fs.statSync(chemin).size > TAILLE_MAX_JOURNAL) {
        fs.writeFileSync(chemin, "");
      }
      fs.appendFileSync(chemin, `${new Date().toISOString()} ${String(message).replace(/[\r\n]+/g, " ")}\n`);
    } catch {
      // Un journal qui echoue ne doit jamais arreter l'agent.
    }
  };
}

module.exports = { TAILLE_MAX_JOURNAL, creerJournal };
