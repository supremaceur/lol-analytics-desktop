// =====================================================================
// DRAFTELYX — etat de la mise a jour, sans Electron
// =====================================================================
//
// Demande du proprietaire du 12 decembre 2026 : numero de version
// visible, bouton « rechercher une mise a jour », et une proposition de
// redemarrage qui s'integre a l'application au lieu d'une boite Windows.
//
// La page (le site) affiche donc l'etat ; ce module le calcule. Il ne
// connait ni Electron ni le reseau : `maj.js` lui passe des evenements,
// il rend l'etat suivant. C'est ce qui le rend testable.
//
// ⚠️ Ce que la page recoit est une LISTE FERMEE de champs, tous des
// nombres, des booleens ou des textes courts verifies : ni chemin, ni
// message d'erreur, ni adresse.

/** Les etats que la page peut afficher. */
const ETATS = Object.freeze([
  // Lancee depuis les sources : `electron-updater` ne fonctionne pas.
  "inactive",
  // Aucune verification encore faite depuis le lancement.
  "repos",
  "verification",
  "a-jour",
  "telechargement",
  // Telechargee : il ne manque que l'accord pour redemarrer.
  "prete",
  // La derniere verification a echoue (reseau, depot injoignable).
  "erreur",
]);

const FORME_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.]{1,20})?$/;

/** Un numero de version publiable tel quel, ou `null`. */
function versionPropre(valeur) {
  return typeof valeur === "string" && FORME_VERSION.test(valeur) ? valeur : null;
}

function instantPropre(valeur) {
  return Number.isSafeInteger(valeur) && valeur > 0 ? valeur : null;
}

/**
 * @param {string} version version qui tourne
 * @param {boolean} active faux hors paquet (developpement)
 */
function etatInitial(version, active) {
  return {
    version: versionPropre(version),
    etat: active ? "repos" : "inactive",
    // Version publiee en cours de telechargement ou prete.
    disponible: null,
    // Pourcentage entier du telechargement, 0 a 100.
    progression: null,
    // Instant (ms) de la derniere verification ABOUTIE.
    verifieLe: null,
    // « Plus tard » a ete choisi : ne plus reproposer de soi-meme.
    reportee: false,
  };
}

/** Une verification peut-elle partir maintenant ? */
function peutVerifier(etat) {
  return etat.etat === "repos" || etat.etat === "a-jour" || etat.etat === "erreur";
}

/**
 * L'etat apres un evenement. Ne modifie jamais l'etat recu.
 *
 * ⚠️ Une mise a jour PRETE le reste : ni une verification relancee, ni
 * une panne de reseau survenue apres ne doivent la faire disparaitre de
 * l'ecran.
 */
function suivant(etat, evenement) {
  const type = evenement && typeof evenement === "object" ? evenement.type : null;
  if (etat.etat === "inactive") return etat;
  if (etat.etat === "prete") {
    return type === "reportee" ? { ...etat, reportee: true } : etat;
  }
  switch (type) {
    case "verification":
      return etat.etat === "telechargement" ? etat : { ...etat, etat: "verification" };
    case "a-jour":
      return { ...etat, etat: "a-jour", disponible: null, progression: null, verifieLe: instantPropre(evenement.maintenant) };
    case "disponible": {
      const disponible = versionPropre(evenement.version);
      return { ...etat, etat: "telechargement", disponible, progression: 0, verifieLe: instantPropre(evenement.maintenant) ?? etat.verifieLe };
    }
    case "progression": {
      if (etat.etat !== "telechargement") return etat;
      const pourcent = Number(evenement.pourcent);
      if (!Number.isFinite(pourcent)) return etat;
      return { ...etat, progression: Math.max(0, Math.min(100, Math.floor(pourcent))) };
    }
    case "prete":
      return { ...etat, etat: "prete", disponible: versionPropre(evenement.version) ?? etat.disponible, progression: 100, reportee: false };
    case "erreur":
      return { ...etat, etat: "erreur", progression: null };
    default:
      return etat;
  }
}

module.exports = { ETATS, etatInitial, peutVerifier, suivant, versionPropre };
