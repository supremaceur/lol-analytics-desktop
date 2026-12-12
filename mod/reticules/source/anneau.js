// ============================================================
// DRAFTELYX — reticule « losange cyan » : l'anneau de recharge
// ============================================================
//
// Demande du proprietaire, 12 decembre 2026 : le grand cercle du viseur
// du jeu, rouge puis vert selon la recharge, doit faire partie du mod,
// dans les couleurs du mod (ambre pendant la recharge, cyan quand le
// canon est charge).
//
// Ecrit DIRECTEMENT les PNG de `source/textures/` (ceux que
// `construire.py` met dans le paquet) :
//
//   anneau_rail       le cercle entier, en gris : le fond ;
//   anneau_pret       le cercle entier, en cyan : canon charge ;
//   arc_00 … arc_23   vingt-quatre arcs ambre de quinze degres, dans
//                     l'ordre des aiguilles d'une montre a partir du
//                     haut : le mod en montre autant que la recharge
//                     est avancee.
//
//   node mod/reticules/source/anneau.js
//
// Tout est TRACE ICI, point par point : aucune image venue d'ailleurs,
// aucune dependance. Cotes en puissances de deux.

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const SOMBRE = [0x05, 0x10, 0x19];
const CYAN = [0x3f, 0xd0, 0xff];
const AMBRE = [0xff, 0xba, 0x68];
const GRIS = [0x5c, 0x74, 0x80];

/** Cotes, en points de texture. Le mod affiche 256 points sur `COTE_ANNEAU` pixels. */
const COTE = 256;
const COTE_ARC = 64;
const RAYON = 100;
const DEMI_TRAIT = 3;
const LISERE = 2.2;
const ARCS = 24;
const PAS = 360 / ARCS;
const JOUR = 1.6; // degres laisses vides de chaque cote d'un arc
const SOUS_POINTS = 4;

/** Angle en degres, dans le sens des aiguilles d'une montre a partir du haut (y vers le bas). */
const angleDe = (dx, dy) => ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;

/**
 * Peint une image : `dans(dx, dy)` rend 2 (couleur), 1 (lisere sombre) ou 0 (vide),
 * pour un point donne par rapport au centre de l'anneau.
 */
function peindre(cote, origine, couleur, opacite, dans) {
  const pixels = Buffer.alloc(cote * cote * 4);
  for (let y = 0; y < cote; y += 1) {
    for (let x = 0; x < cote; x += 1) {
      let plein = 0;
      let lisere = 0;
      for (let sy = 0; sy < SOUS_POINTS; sy += 1) {
        for (let sx = 0; sx < SOUS_POINTS; sx += 1) {
          const genre = dans(x + (sx + 0.5) / SOUS_POINTS + origine[0], y + (sy + 0.5) / SOUS_POINTS + origine[1]);
          if (genre === 2) plein += 1;
          else if (genre === 1) lisere += 1;
        }
      }
      const total = SOUS_POINTS * SOUS_POINTS;
      const alphaPlein = (plein / total) * opacite;
      const alphaLisere = lisere / total;
      const alpha = alphaPlein + alphaLisere;
      if (alpha <= 0) continue;
      const i = (y * cote + x) * 4;
      for (let c = 0; c < 3; c += 1) pixels[i + c] = Math.round((couleur[c] * alphaPlein + SOMBRE[c] * alphaLisere) / alpha);
      pixels[i + 3] = Math.round(Math.min(1, alpha) * 255);
    }
  }
  return pixels;
}

/** Un PNG 8 bits RVBA non entrelace, sans filtre : ce que `construire.py` sait relire. */
function png(cote, pixels) {
  const bloc = (type, donnees) => {
    const corps = Buffer.concat([Buffer.from(type, "ascii"), donnees]);
    const taille = Buffer.alloc(4);
    taille.writeUInt32BE(donnees.length);
    const controle = Buffer.alloc(4);
    controle.writeUInt32BE(zlib.crc32(corps) >>> 0);
    return Buffer.concat([taille, corps, controle]);
  };
  const entete = Buffer.alloc(13);
  entete.writeUInt32BE(cote, 0);
  entete.writeUInt32BE(cote, 4);
  entete.set([8, 6, 0, 0, 0], 8);
  const lignes = Buffer.alloc(cote * (cote * 4 + 1));
  for (let y = 0; y < cote; y += 1) pixels.copy(lignes, y * (cote * 4 + 1) + 1, y * cote * 4, (y + 1) * cote * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloc("IHDR", entete),
    bloc("IDAT", zlib.deflateSync(lignes, { level: 9 })),
    bloc("IEND", Buffer.alloc(0)),
  ]);
}

const cercle = (dx, dy) => {
  const ecart = Math.abs(Math.hypot(dx, dy) - RAYON);
  return ecart <= DEMI_TRAIT ? 2 : ecart <= DEMI_TRAIT + LISERE ? 1 : 0;
};

/** L'arc numero `rang` : meme trait que le cercle, entre deux angles. */
const arc = (rang) => {
  const debut = rang * PAS + JOUR;
  const fin = (rang + 1) * PAS - JOUR;
  const marge = (LISERE / RAYON) * (180 / Math.PI);
  return (dx, dy) => {
    const ecart = Math.abs(Math.hypot(dx, dy) - RAYON);
    if (ecart > DEMI_TRAIT + LISERE) return 0;
    const angle = angleDe(dx, dy);
    if (ecart <= DEMI_TRAIT && angle >= debut && angle <= fin) return 2;
    return angle >= debut - marge && angle <= fin + marge ? 1 : 0;
  };
};

/** Centre de l'arc `rang`, par rapport au centre de l'anneau (y vers le bas). */
const centreDeLArc = (rang) => {
  const angle = ((rang + 0.5) * PAS * Math.PI) / 180;
  return [RAYON * Math.sin(angle), -RAYON * Math.cos(angle)];
};

const sortie = path.join(__dirname, "textures");
const ecrire = (nom, cote, pixels) => fs.writeFileSync(path.join(sortie, `${nom}.png`), png(cote, pixels));

ecrire("anneau_rail", COTE, peindre(COTE, [-COTE / 2, -COTE / 2], GRIS, 0.55, cercle));
ecrire("anneau_pret", COTE, peindre(COTE, [-COTE / 2, -COTE / 2], CYAN, 1, cercle));
for (let rang = 0; rang < ARCS; rang += 1) {
  const [cx, cy] = centreDeLArc(rang);
  const nom = `arc_${String(rang).padStart(2, "0")}`;
  ecrire(nom, COTE_ARC, peindre(COTE_ARC, [cx - COTE_ARC / 2, cy - COTE_ARC / 2], AMBRE, 1, arc(rang)));
}
console.log(`${ARCS + 2} images de l'anneau ecrites dans ${sortie}`);

module.exports = { ARCS, COTE, COTE_ARC, RAYON };
