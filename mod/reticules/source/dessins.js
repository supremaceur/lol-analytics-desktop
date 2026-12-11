// ============================================================
// DRAFTELYX — reticules, dessines par le code
// ============================================================
//
// Phase 5, lot 6. Chaque reticule est DECRIT ici, trait par trait : aucun
// fichier repris d'un autre mod, d'un autre pack ni du jeu. Meme source,
// memes fichiers.
//
//   node mod/reticules/source/dessins.js
//
// Ecrit des SVG (256 x 256, fond transparent) dans `../apercu/`, plus une
// planche qui les montre tous, en quatre teintes, sur fond sombre et sur
// fond clair.
//
// ⚠️ FORME SEULE. Un reticule Draftelyx ne porte AUCUNE information : pas
// de graduation de distance, pas de calcul d'avance, pas d'indication de
// penetration ni de rechargement, et il ne touche pas au cercle de
// dispersion du jeu. Ce n'est que le dessin du repere central.
//
// Contraintes : le centre reste DEGAGE (on vise a travers), les traits
// sont fins mais cernes de sombre pour rester lisibles sur la neige comme
// dans l'ombre.

const fs = require("node:fs");
const path = require("node:path");

const T = 256;
const C = T / 2;

const trait = (forme, couleur, epaisseur = 6) =>
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
  `<g stroke="#0b0f14" stroke-opacity="0.8" stroke-width="${epaisseur + 5}">${forme}</g>` +
  `<g stroke="${couleur}" stroke-width="${epaisseur}">${forme}</g></g>`;

const point = (couleur, rayon = 5) =>
  `<circle cx="${C}" cy="${C}" r="${rayon + 2.5}" fill="#0b0f14" fill-opacity="0.8"/><circle cx="${C}" cy="${C}" r="${rayon}" fill="${couleur}"/>`;

/** Quatre fois la meme forme, tournee d'un quart de tour autour du centre. */
const quatre = (forme, depart = 0) => [0, 90, 180, 270].map((a) => `<g transform="rotate(${a + depart} ${C} ${C})">${forme}</g>`).join("");

const DESSINS = {
  // Quatre traits et un point : le reticule le plus sobre.
  croix: (c) => trait(quatre(`<path d="M${C} ${C - 78} V${C - 26}"/>`), c) + point(c),

  // Un chevron sous le point de visee : le sommet designe la cible sans la cacher.
  chevron: (c) =>
    trait(`<path d="M${C - 44} ${C + 52} L${C} ${C + 10} L${C + 44} ${C + 52}"/>`, c, 7) +
    trait(`<path d="M${C - 84} ${C} H${C - 40}"/><path d="M${C + 40} ${C} H${C + 84}"/>`, c) +
    point(c, 4),

  // Un anneau fin et quatre amorces : l'oeil se pose au centre.
  anneau: (c) => trait(`<circle cx="${C}" cy="${C}" r="34"/>`, c, 5) + trait(quatre(`<path d="M${C} ${C - 80} V${C - 52}"/>`), c) + point(c, 4),

  // Quatre equerres en diagonale : le centre et les axes restent entierement degages.
  equerres: (c) => trait(quatre(`<path d="M${C - 22} ${C - 62} H${C - 62} V${C - 22}"/>`), c, 6) + point(c, 4),

  // Le viseur en T : deux barres laterales et une barre basse, epaisses au bord.
  te: (c) =>
    trait(`<path d="M${C - 90} ${C} H${C - 30}"/><path d="M${C + 30} ${C} H${C + 90}"/><path d="M${C} ${C + 30} V${C + 90}"/>`, c, 8) +
    point(c, 4),

  // Un losange ouvert aux quatre pointes, tres lisible en mouvement.
  losange: (c) => trait(quatre(`<path d="M${C + 12} ${C - 58} L${C + 58} ${C - 12}"/>`), c, 6) + point(c, 4),
};

const TEINTES = { ambre: "#ffb020", vert: "#5dff8a", cyan: "#3fd0ff", blanc: "#f2f5f7" };

const svg = (contenu) => `<svg xmlns="http://www.w3.org/2000/svg" width="${T}" height="${T}" viewBox="0 0 ${T} ${T}">${contenu}</svg>\n`;

function produire(dossier) {
  fs.mkdirSync(dossier, { recursive: true });
  const noms = Object.keys(DESSINS);
  const fichiers = [];
  for (const [rang, nom] of noms.entries()) {
    const fichier = `${rang + 1}-${nom}.svg`;
    fs.writeFileSync(path.join(dossier, fichier), svg(DESSINS[nom](TEINTES.ambre)));
    fichiers.push(fichier);
  }
  const pas = 150;
  const fonds = [
    ["#1a2a1f", "#0c141b"],
    ["#dfe6e8", "#9fb0a6"],
  ];
  const teintes = Object.keys(TEINTES);
  const largeur = 90 + noms.length * pas;
  const hauteur = 40 + fonds.length * teintes.length * pas;
  let planche = "";
  fonds.forEach(([haut, bas], f) => {
    const y0 = 40 + f * teintes.length * pas;
    planche += `<linearGradient id="f${f}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${haut}"/><stop offset="1" stop-color="${bas}"/></linearGradient>`;
    planche += `<rect x="0" y="${y0}" width="${largeur}" height="${teintes.length * pas}" fill="url(#f${f})"/>`;
    teintes.forEach((teinte, t) => {
      const y = y0 + t * pas;
      planche += `<text x="12" y="${y + pas / 2 + 5}" font-family="Segoe UI, Arial" font-size="15" fill="${f ? "#12202b" : "#dfe8ee"}">${teinte}</text>`;
      noms.forEach((nom, n) => {
        planche += `<g transform="translate(${90 + n * pas + 11} ${y + 11}) scale(0.5)">${DESSINS[nom](TEINTES[teinte])}</g>`;
      });
    });
  });
  noms.forEach((nom, n) => {
    planche += `<text x="${90 + n * pas + pas / 2}" y="26" text-anchor="middle" font-family="Segoe UI, Arial" font-size="16" font-weight="600" fill="#12202b">${n + 1} · ${nom}</text>`;
  });
  fs.writeFileSync(
    path.join(dossier, "planche.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="${hauteur}" viewBox="0 0 ${largeur} ${hauteur}"><rect width="${largeur}" height="${hauteur}" fill="#eef2f4"/>${planche}</svg>\n`,
  );
  return { fichiers: [...fichiers, "planche.svg"], largeur, hauteur };
}

if (require.main === module) {
  const { fichiers, largeur, hauteur } = produire(path.join(__dirname, "..", "apercu"));
  for (const fichier of fichiers) console.log(fichier);
  console.log(`planche ${largeur} x ${hauteur}`);
}

module.exports = { DESSINS, TEINTES, produire };
