// =====================================================================
// DRAFTELYX — World of Warships : dechiffrement Blowfish
// =====================================================================
//
// Electron ne fournit plus cet algorithme ancien. Version minimale, sans
// dependance ajoutee ; le sens « chiffrer » ne sert qu'aux tests.
// Ses tables de depart SONT les decimales hexadecimales de pi : on les
// calcule, une fois, plutot que d'en recopier mille valeurs.

const SOUS_CLES = 18;
const SUBSTITUTIONS = 1024;

/** @returns {Uint32Array} les 1042 premiers mots de la partie decimale de pi */
function decimalesDePi() {
  const mots = SOUS_CLES + SUBSTITUTIONS;
  const GARDE = 64n;
  const un = 1n << (BigInt(mots * 32) + GARDE);
  const arctanInverse = (x) => {
    const carre = BigInt(x * x);
    let terme = un / BigInt(x);
    let somme = terme;
    for (let n = 3n, signe = -1n; terme > 0n; n += 2n, signe = -signe) {
      terme /= carre;
      somme += (signe * terme) / n;
    }
    return somme;
  };
  // Formule de Machin.
  const pi = 4n * (4n * arctanInverse(5) - arctanInverse(239));
  const hexa = ((pi - 3n * un) >> GARDE).toString(16).padStart(mots * 8, "0");
  return Uint32Array.from({ length: mots }, (_, i) => parseInt(hexa.slice(i * 8, i * 8 + 8), 16));
}

let tables = null;

/**
 * @typedef {(gauche: number, droite: number) => [number, number]} Bloc
 * @param {Uint8Array} cle
 * @returns {{ chiffrer: Bloc, dechiffrer: Bloc }} sur un bloc de 8 octets, en deux mots
 */
function creerBlowfish(cle) {
  tables ??= decimalesDePi();
  const P = tables.slice(0, SOUS_CLES);
  const S = tables.slice(SOUS_CLES);
  const melanger = (x) =>
    (((S[x >>> 24] + S[256 + ((x >>> 16) & 255)]) ^ S[512 + ((x >>> 8) & 255)]) + S[768 + (x & 255)]) >>> 0;

  for (let i = 0, k = 0; i < SOUS_CLES; i++) {
    let mot = 0;
    for (let j = 0; j < 4; j++) mot = (mot << 8) | cle[k++ % cle.length];
    P[i] ^= mot;
  }
  // Le meme reseau sert dans les deux sens : seul l'ordre des sous-cles change.
  const passer = (gauche, droite, premiere, pas) => {
    let g = gauche;
    let d = droite;
    let k = premiere;
    for (let i = 0; i < 8; i++) {
      g = (g ^ P[k]) >>> 0;
      d = (d ^ melanger(g) ^ P[k + pas]) >>> 0;
      g = (g ^ melanger(d)) >>> 0;
      k += 2 * pas;
    }
    return [(d ^ P[k + pas]) >>> 0, (g ^ P[k]) >>> 0];
  };
  let g = 0;
  let d = 0;
  for (const table of [P, S]) {
    for (let i = 0; i < table.length; i += 2) {
      [g, d] = passer(g, d, 0, 1);
      table[i] = g;
      table[i + 1] = d;
    }
  }
  return {
    chiffrer: (gauche, droite) => passer(gauche, droite, 0, 1),
    dechiffrer: (gauche, droite) => passer(gauche, droite, SOUS_CLES - 1, -1),
  };
}

module.exports = { creerBlowfish };
