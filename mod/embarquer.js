// ============================================================
// DRAFTELYX — embarquer les paquets de mods dans l'application
// ============================================================
//
// Copie chaque `mod/<nom>/dist/fr.draftelyx.*.wotmod` vers `wot/paquets/`
// et ecrit le manifeste (identifiant, version, taille, empreinte) que
// `wot/installeur-mods.js` verifie avant de poser un paquet dans le jeu.
//
//   node mod/embarquer.js
//
// A relancer apres chaque reconstruction d'un mod, AVANT de construire
// l'installeur de l'application. Ne touche a rien hors du depot.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const NOM_DE_PAQUET = /^fr\.draftelyx\.([a-z0-9_]{1,40})_(\d{1,4}\.\d{1,4}\.\d{1,4})\.wotmod$/;
const racine = __dirname;
const sortie = path.join(racine, "..", "wot", "paquets");

fs.mkdirSync(sortie, { recursive: true });
for (const ancien of fs.readdirSync(sortie)) {
  if (NOM_DE_PAQUET.test(ancien)) fs.unlinkSync(path.join(sortie, ancien));
}

const paquets = [];
for (const mod of fs.readdirSync(racine, { withFileTypes: true })) {
  const dist = path.join(racine, mod.name, "dist");
  if (!mod.isDirectory() || !fs.existsSync(dist)) continue;
  for (const fichier of fs.readdirSync(dist)) {
    const lu = NOM_DE_PAQUET.exec(fichier);
    if (!lu) continue;
    const contenu = fs.readFileSync(path.join(dist, fichier));
    fs.writeFileSync(path.join(sortie, fichier), contenu);
    paquets.push({
      id: lu[1],
      version: lu[2],
      fichier,
      octets: contenu.length,
      sha256: crypto.createHash("sha256").update(contenu).digest("hex"),
    });
  }
}
paquets.sort((a, b) => a.fichier.localeCompare(b.fichier));
fs.writeFileSync(path.join(sortie, "manifeste.json"), `${JSON.stringify({ paquets }, null, 2)}\n`);
for (const p of paquets) console.log(`${p.fichier}  ${p.octets} octets  ${p.sha256}`);
