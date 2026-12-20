// Recompose `wows/mod/manifeste.json` : version et empreinte de chaque fichier de mod.
// A lancer apres tout changement dans `wows/mod/` : `node outils/manifeste-mods.js`.
// Un essai echoue tant que le manifeste ne correspond pas aux fichiers.
//
// `appMin` d'un mod deja liste est garde. Le relever A LA MAIN, dans le manifeste, quand la
// nouvelle version du mod a besoin d'un changement de l'application : les applications plus
// anciennes gardent alors leur version du mod au lieu de recevoir un fichier qu'elles poseraient mal.

const fs = require("node:fs");
const path = require("node:path");

const { VERSIONS_EMBARQUEES } = require("../wows/mods");
const { MANIFESTE, composerManifeste } = require("../wows/mods-distants");

const chemin = path.join(__dirname, "..", "wows", "mod", MANIFESTE);
let precedent = null;
try {
  precedent = JSON.parse(fs.readFileSync(chemin, "utf8"));
} catch {
  // Premier manifeste.
}
const { version } = require("../package.json");
fs.writeFileSync(chemin, `${JSON.stringify(composerManifeste(VERSIONS_EMBARQUEES, precedent, version), null, 2)}\n`);
console.log(`manifeste ecrit : ${chemin}`);
