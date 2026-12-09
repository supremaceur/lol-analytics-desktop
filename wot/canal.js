// =====================================================================
// DRAFTELYX — World of Tanks : canal entre l'agent et l'application
// =====================================================================
//
// L'agent ouvre un canal nomme de Windows ; l'application s'y connecte
// pour connaitre l'etat du jeu. Ce canal sert a TROIS choses.
//
// 1. INSTANCE UNIQUE. Un seul processus peut ouvrir un nom donne : un
//    second agent echoue a l'ouverture et s'arrete. Aucun fichier
//    verrou, donc aucun verrou perime apres un plantage — le canal
//    disparait avec le processus.
//
// 2. PRESENCE. L'application qui n'arrive pas a se connecter sait que
//    l'agent ne tourne pas, sans lister les processus.
//
// 3. ETAT. A la connexion puis a chaque changement, l'agent ecrit une
//    ligne JSON.
//
// ⚠️ LE CANAL EST A SENS UNIQUE : l'agent parle, il n'obeit pas. Tout ce
// qu'un client ecrit est ignore. Aucune commande ne passe par ici ;
// l'agent lit ses consignes dans le fichier de reglages, que seule
// l'application ecrit. Un autre programme du poste qui s'y connecterait
// ne peut donc rien declencher.
//
// ⚠️ AUCUN CHEMIN, AUCUN NOM. L'etat ne porte que la version et le
// royaume du client : un dossier d'installation peut contenir le nom du
// compte Windows.

const crypto = require("node:crypto");

/** Une ligne plus longue n'est pas un message de l'agent. */
const TAILLE_MAX_LIGNE = 4096;

/**
 * Le nom depend du dossier de donnees : deux comptes Windows, ou
 * l'application installee et une copie de developpement, ne se marchent
 * pas dessus.
 *
 * @param {string} dossierDonnees
 * @returns {string}
 */
function nomDuCanal(dossierDonnees) {
  const empreinte = crypto
    .createHash("sha256")
    .update(String(dossierDonnees).toLowerCase())
    .digest("hex")
    .slice(0, 16);
  return `\\\\.\\pipe\\draftelyx-wot-agent-${empreinte}`;
}

/** @param {object} message */
function encoder(message) {
  return `${JSON.stringify(message)}\n`;
}

function texteOuNull(valeur, motif) {
  return typeof valeur === "string" && motif.test(valeur) ? valeur : null;
}

function dateOuNull(valeur) {
  return typeof valeur === "string" && Number.isFinite(Date.parse(valeur))
    ? new Date(Date.parse(valeur)).toISOString()
    : null;
}

/**
 * Relit un etat recu par le canal. Ce qui arrive est une entree
 * externe : on reconstruit l'objet champ par champ, on ne le recopie
 * pas.
 *
 * @param {unknown} brut
 * @returns {object | null} `null` si ce n'est pas un etat
 */
function normaliserEtat(brut) {
  if (typeof brut !== "object" || brut === null || brut.type !== "etat") return null;
  const jeu = brut.jeu === "present" ? "present" : "absent";
  const installations = Array.isArray(brut.installations) ? brut.installations.slice(0, 8) : [];
  return {
    type: "etat",
    jeu,
    depuis: jeu === "present" ? dateOuNull(brut.depuis) : null,
    version: texteOuNull(brut.version, /^\d+(\.\d+){1,4}$/),
    royaume: texteOuNull(brut.royaume, /^[A-Z]{2,8}$/),
    verifie: brut.verifie === true,
    agentDepuis: dateOuNull(brut.agentDepuis),
    installations: installations
      .filter((i) => typeof i === "object" && i !== null)
      .map((i) => ({
        version: texteOuNull(i.version, /^\d+(\.\d+){1,4}$/),
        royaume: texteOuNull(i.royaume, /^[A-Z]{2,8}$/),
      })),
  };
}

/**
 * Decoupe un flux en lignes completes.
 *
 * @param {(message: object) => void} surMessage appele pour chaque etat valide
 * @returns {(morceau: string | Buffer) => void}
 */
function creerLecteur(surMessage) {
  let reste = "";
  return (morceau) => {
    reste += morceau.toString("utf8");
    let fin = reste.indexOf("\n");
    while (fin !== -1) {
      const ligne = reste.slice(0, fin);
      reste = reste.slice(fin + 1);
      if (ligne.length <= TAILLE_MAX_LIGNE) {
        try {
          const etat = normaliserEtat(JSON.parse(ligne));
          if (etat) surMessage(etat);
        } catch {
          // Une ligne illisible est ignoree : la suivante reste lisible.
        }
      }
      fin = reste.indexOf("\n");
    }
    // Un interlocuteur qui n'envoie jamais de fin de ligne ne doit pas
    // faire grossir la memoire.
    if (reste.length > TAILLE_MAX_LIGNE) reste = "";
  };
}

module.exports = { TAILLE_MAX_LIGNE, creerLecteur, encoder, nomDuCanal, normaliserEtat };
