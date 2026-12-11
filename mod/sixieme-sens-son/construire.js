// ============================================================
// DRAFTELYX — construire le paquet « Son du sixieme sens »
// ============================================================
//
//   node mod/sixieme-sens-son/construire.js
//
// Le mod ne contient AUCUN code : un seul fichier son, que le jeu lit
// quand le joueur choisit le son « personnalise » du sixieme sens dans
// ses reglages. Le paquet est un ZIP sans compression :
//
//   meta.xml
//   res/audioww/sixthSense.mp3
//
// ⚠️ L'emplacement `res/audioww/` est DEDUIT de la lecture des scripts du
// client (2.4.2) : il n'a jamais ete essaye en jeu.
//
// Le son vient de `source/sixthSense.mp3`, converti une fois depuis le
// WAV calcule par `source/synthese.js` (son « radar ») :
//
//   ffmpeg -i ecoute/6-radar.wav -map_metadata -1 -fflags +bitexact
//          -id3v2_version 0 -write_xing 0 -b:a 192k source/sixthSense.mp3
//
// Ce script ne copie rien dans le dossier du jeu.

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const ID_MOD = "fr.draftelyx.sixieme_sens_son";
const VERSION = "0.1.0";

const META = `<root>
    <id>${ID_MOD}</id>
    <version>${VERSION}</version>
    <name>DRAFTELYX Sixth Sense Sound</name>
    <description>An original sound for the Sixth Sense alert. One audio file, no code, no network, no advertising.</description>
</root>
`;

// Date fixe des entrees (1er janvier 2026) : meme source, meme paquet.
const HEURE_DOS = 0;
const DATE_DOS = ((2026 - 1980) << 9) | (1 << 5) | 1;

/** Un ZIP sans compression, ecrit a la main : aucune dependance. */
function zipSansCompression(entrees) {
  const morceaux = [];
  const repertoire = [];
  let position = 0;
  for (const { nom, contenu } of entrees) {
    const octetsDuNom = Buffer.from(nom, "utf8");
    const dossier = nom.endsWith("/");
    const somme = zlib.crc32(contenu);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // sans compression
    local.writeUInt16LE(HEURE_DOS, 10);
    local.writeUInt16LE(DATE_DOS, 12);
    local.writeUInt32LE(somme, 14);
    local.writeUInt32LE(contenu.length, 18);
    local.writeUInt32LE(contenu.length, 22);
    local.writeUInt16LE(octetsDuNom.length, 26);
    morceaux.push(local, octetsDuNom, contenu);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(HEURE_DOS, 12);
    central.writeUInt16LE(DATE_DOS, 14);
    central.writeUInt32LE(somme, 16);
    central.writeUInt32LE(contenu.length, 20);
    central.writeUInt32LE(contenu.length, 24);
    central.writeUInt16LE(octetsDuNom.length, 28);
    central.writeUInt32LE((((dossier ? 0o40755 : 0o100644) << 16) | (dossier ? 0x10 : 0)) >>> 0, 38);
    central.writeUInt32LE(position, 42);
    repertoire.push(central, octetsDuNom);
    position += 30 + octetsDuNom.length + contenu.length;
  }
  const tailleDuRepertoire = repertoire.reduce((somme, b) => somme + b.length, 0);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(entrees.length, 8);
  fin.writeUInt16LE(entrees.length, 10);
  fin.writeUInt32LE(tailleDuRepertoire, 12);
  fin.writeUInt32LE(position, 16);
  return Buffer.concat([...morceaux, ...repertoire, fin]);
}

function construire(sortie = path.join(__dirname, "dist")) {
  const son = fs.readFileSync(path.join(__dirname, "source", "sixthSense.mp3"));
  const vide = Buffer.alloc(0);
  const paquet = zipSansCompression([
    { nom: "meta.xml", contenu: Buffer.from(META, "utf8") },
    { nom: "res/", contenu: vide },
    { nom: "res/audioww/", contenu: vide },
    { nom: "res/audioww/sixthSense.mp3", contenu: son },
  ]);
  fs.mkdirSync(sortie, { recursive: true });
  const chemin = path.join(sortie, `${ID_MOD}_${VERSION}.wotmod`);
  fs.writeFileSync(chemin, paquet);
  return chemin;
}

if (require.main === module) console.log(construire());

module.exports = { ID_MOD, VERSION, construire, zipSansCompression };
