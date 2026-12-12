// ============================================================
// DRAFTELYX — mod Penetration : les images
// ============================================================
//
// Ecrit DIRECTEMENT les PNG de `source/textures/` :
//
//   obus      un obus pointe vers la droite, cyan : la penetration ;
//   plaque    une plaque inclinee, ambre : le blindage effectif ;
//   chiffre_0 … chiffre_9   recopies du mod Reticules, pour que les deux
//             mods aient la meme ecriture.
//
//   node mod/penetration/source/dessins.js
//
// Les deux pictogrammes sont TRACES ICI, point par point : aucune image
// venue d'ailleurs, aucune dependance.

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const SOMBRE = [0x05, 0x10, 0x19];
const CYAN = [0x3f, 0xd0, 0xff];
const AMBRE = [0xff, 0xba, 0x68];

const COTE = 64;
const LISERE = 2.4;
const SOUS_POINTS = 4;

/** Vrai si le point est dans le polygone (regle pair-impair). */
function dedans(points, x, y) {
  let oui = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) oui = !oui;
  }
  return oui;
}

/** Distance du point au bord du polygone. */
function auBord(points, x, y) {
  let proche = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [ax, ay] = points[j];
    const [bx, by] = points[i];
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    proche = Math.min(proche, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
  }
  return proche;
}

/** Peint des polygones pleins, chacun borde d'un lisere sombre. */
function peindre(formes, couleur) {
  const pixels = Buffer.alloc(COTE * COTE * 4);
  for (let y = 0; y < COTE; y += 1) {
    for (let x = 0; x < COTE; x += 1) {
      let plein = 0;
      let lisere = 0;
      for (let sy = 0; sy < SOUS_POINTS; sy += 1) {
        for (let sx = 0; sx < SOUS_POINTS; sx += 1) {
          const px = x + (sx + 0.5) / SOUS_POINTS;
          const py = y + (sy + 0.5) / SOUS_POINTS;
          if (formes.some((forme) => dedans(forme, px, py))) plein += 1;
          else if (formes.some((forme) => auBord(forme, px, py) <= LISERE)) lisere += 1;
        }
      }
      const total = SOUS_POINTS * SOUS_POINTS;
      const alpha = (plein + lisere) / total;
      if (alpha <= 0) continue;
      const i = (y * COTE + x) * 4;
      for (let c = 0; c < 3; c += 1) pixels[i + c] = Math.round((couleur[c] * plein + SOMBRE[c] * lisere) / (plein + lisere));
      pixels[i + 3] = Math.round(alpha * 255);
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

// Un obus : la douille, puis l'ogive, pointe a droite.
const OBUS = [
  [
    [8, 23],
    [36, 23],
    [57, 32],
    [36, 41],
    [8, 41],
  ],
];
// Une plaque de blindage inclinee, et la petite fleche qui vient la frapper.
const PLAQUE = [
  [
    [30, 7],
    [41, 7],
    [53, 57],
    [42, 57],
  ],
  [
    [7, 28],
    [22, 28],
    [22, 23],
    [32, 32],
    [22, 41],
    [22, 36],
    [7, 36],
  ],
];

const sortie = path.join(__dirname, "textures");
fs.mkdirSync(sortie, { recursive: true });
fs.writeFileSync(path.join(sortie, "obus.png"), png(COTE, peindre(OBUS, CYAN)));
fs.writeFileSync(path.join(sortie, "plaque.png"), png(COTE, peindre(PLAQUE, AMBRE)));
const reticules = path.join(__dirname, "..", "..", "reticules", "source", "textures");
for (let chiffre = 0; chiffre < 10; chiffre += 1) {
  fs.copyFileSync(path.join(reticules, `chiffre_${chiffre}.png`), path.join(sortie, `chiffre_${chiffre}.png`));
}
console.log(`12 images ecrites dans ${sortie}`);
