// =====================================================================
// DRAFTELYX — regenerer le manifeste des paks F1 Manager 2024
// =====================================================================
//
// `node outils/manifeste-f1m.js` apres tout changement dans
// `f1m/paquets/`. L'outil groupe les fichiers `zz_draftelyx_<id>_P.*`
// par mod, recalcule tailles et empreintes, et GARDE la version de
// chaque mod : quand le contenu d'un mod change sans que sa version
// ait ete montee a la main dans le manifeste, il echoue — c'est le
// meme garde-fou que pour World of Warships.

const fs = require("node:fs");
const path = require("node:path");

const { DOSSIER_PAQUETS, FICHIER_MANIFESTE, NOM_DE_FICHIER, empreinte } = require("../f1m/mods");

const ORDRE = [".pak", ".ucas", ".utoc"];
const chemin = path.join(DOSSIER_PAQUETS, FICHIER_MANIFESTE);

let ancien = { paquets: [] };
try {
  ancien = JSON.parse(fs.readFileSync(chemin, "utf8"));
} catch {
  // Premier passage : tout le monde demarre en 1.0.0.
}
const anciens = new Map((Array.isArray(ancien?.paquets) ? ancien.paquets : []).map((p) => [p.id, p]));

const parMod = new Map();
for (const nom of fs.readdirSync(DOSSIER_PAQUETS).sort()) {
  const lu = NOM_DE_FICHIER.exec(nom);
  if (!lu) continue;
  const contenu = fs.readFileSync(path.join(DOSSIER_PAQUETS, nom));
  const fichiers = parMod.get(lu[1]) ?? [];
  fichiers.push({ nom, octets: contenu.length, sha256: empreinte(contenu) });
  parMod.set(lu[1], fichiers);
}
if (parMod.size === 0) {
  console.error("aucun paquet dans f1m/paquets/");
  process.exit(1);
}

let inchangeable = false;
const paquets = [...parMod.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([id, fichiers]) => {
    fichiers.sort((a, b) => ORDRE.indexOf(path.extname(a.nom)) - ORDRE.indexOf(path.extname(b.nom)));
    const precedent = anciens.get(id);
    const version = precedent?.version ?? "1.0.0";
    if (precedent && JSON.stringify(precedent.fichiers) !== JSON.stringify(fichiers) && precedent.version === version) {
      console.error(`le mod ${id} a change : monter sa version dans ${FICHIER_MANIFESTE} d'abord`);
      inchangeable = true;
    }
    return { id, version, fichiers };
  });
if (inchangeable) process.exit(1);

fs.writeFileSync(chemin, JSON.stringify({ paquets }, null, 2) + "\n");
console.log(`${paquets.length} mods, ${[...parMod.values()].flat().length} fichiers -> ${FICHIER_MANIFESTE}`);
