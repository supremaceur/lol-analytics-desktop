// =====================================================================
// DRAFTELYX — World of Warships : ameliorations, signaux et competences
// du joueur, dans le flux de son replay
// =====================================================================
//
// Decode le 16 decembre 2026 sur un replay EU 15.11. Deux paquets :
//
//   0x20  numero de l'entite du navire que le joueur commande
//   0x05  creation d'une entite : numero, puis ses proprietes
//
// La creation du navire du joueur porte sa configuration, en nombres de
// quatre octets :
//
//   1, navire, taille du bloc,
//   n, n modules,
//   0 (role inconnu),
//   emplacements, puis pour chacun : choisie, k, k possibles,
//   n, n signaux
//
// Plus loin, le commandant : `31`, son numero, `00`, puis le nombre de
// classes de navire (6) et, pour chacune, une liste d'octets.
//
// ⚠️ SEUL LE NAVIRE DU JOUEUR est lu ; ceux des autres sont ignores. Le
// numero du commandant ne sort pas.
//
// ⚠️ AU MOINDRE DOUTE, `null` : la forme est verifiee de bout en bout, et
// le bloc doit etre unique. Le site ne montre ensuite que ce que
// l'encyclopedie officielle sait nommer.

const PAQUET_CREATION = 0x05;
const PAQUET_NAVIRE_DU_JOUEUR = 0x20;
const ENTETE_PAQUET = 12;

const MODULES_MAX = 40;
const EMPLACEMENTS_MAX = 12;
const SIGNAUX_MAX = 20;
const CLASSES = 6;
const COMPETENCES_MAX = 30;

/** Contenu du paquet qui cree le navire du joueur, ou `null`. */
function creationDuNavire(flux) {
  const creations = new Map();
  for (let p = 0; p + ENTETE_PAQUET <= flux.length; ) {
    const taille = flux.readUInt32LE(p);
    const type = flux.readUInt32LE(p + 4);
    const debut = p + ENTETE_PAQUET;
    const fin = debut + taille;
    if (fin > flux.length) return null;
    if (type === PAQUET_CREATION && taille >= 4) creations.set(flux.readUInt32LE(debut), flux.subarray(debut, fin));
    // Le navire est toujours cree avant d'etre confie au joueur.
    if (type === PAQUET_NAVIRE_DU_JOUEUR && taille === 4) return creations.get(flux.readUInt32LE(debut)) ?? null;
    p = fin;
  }
  return null;
}

/** Lecture a la suite ; jette hors du paquet (`readUInt32LE` le fait). */
function lecteur(octets, depart) {
  let position = depart;
  const suivant = () => {
    const valeur = octets.readUInt32LE(position);
    position += 4;
    return valeur;
  };
  const liste = (max) => {
    const n = suivant();
    if (n > max) throw new RangeError("liste trop longue");
    return Array.from({ length: n }, suivant);
  };
  return { suivant, liste, position: () => position };
}

function lireConfiguration(octets, depart) {
  try {
    const l = lecteur(octets, depart);
    l.liste(MODULES_MAX);
    // Vide dans le replay observe ; lu comme une liste, sinon la suite ne tomberait pas juste.
    l.liste(MODULES_MAX);
    const emplacements = l.suivant();
    if (emplacements > EMPLACEMENTS_MAX) return null;
    const ameliorations = [];
    for (let i = 0; i < emplacements; i++) {
      const choisie = l.suivant();
      const possibles = l.liste(MODULES_MAX);
      if (choisie === 0) continue;
      if (!possibles.includes(choisie)) return null;
      ameliorations.push(choisie);
    }
    return { ameliorations, signaux: l.liste(SIGNAUX_MAX).filter((id) => id !== 0), fin: l.position() };
  } catch {
    return null;
  }
}

/** Une liste par classe de navire ; vide si le commandant n'est pas reconnu. */
function lireCompetences(octets, depart) {
  for (let p = depart; p + 7 + CLASSES <= octets.length; p++) {
    if (octets[p] !== 0x31 || octets[p + 5] !== 0 || octets[p + 6] !== CLASSES) continue;
    const listes = [];
    let q = p + 7;
    while (listes.length < CLASSES && q < octets.length) {
      const n = octets[q];
      const liste = [...octets.subarray(q + 1, q + 1 + n)];
      const juste = n <= COMPETENCES_MAX && liste.length === n && !liste.includes(0) && new Set(liste).size === n;
      if (!juste) break;
      listes.push(liste);
      q += 1 + n;
    }
    if (listes.length === CLASSES) return listes;
  }
  return [];
}

/**
 * @param {Buffer} flux flux du replay, en clair
 * @param {number | null} idNavire navire du joueur, lu dans l'en-tete du replay
 * @returns {{ ameliorations: number[], signaux: number[], competences: number[][] } | null}
 */
function lireEquipement(flux, idNavire) {
  if (!Number.isSafeInteger(idNavire) || idNavire <= 0 || idNavire > 0xffffffff) return null;
  const octets = creationDuNavire(flux);
  if (!octets) return null;
  const motif = Buffer.alloc(8);
  motif.writeUInt32LE(1, 0);
  motif.writeUInt32LE(idNavire, 4);
  const trouvees = [];
  for (let p = octets.indexOf(motif); p !== -1; p = octets.indexOf(motif, p + 1)) {
    const lue = lireConfiguration(octets, p + 12);
    if (lue) trouvees.push(lue);
  }
  if (trouvees.length !== 1) return null;
  const [{ ameliorations, signaux, fin }] = trouvees;
  return { ameliorations, signaux, competences: lireCompetences(octets, fin) };
}

module.exports = { PAQUET_CREATION, PAQUET_NAVIRE_DU_JOUEUR, lireEquipement };
