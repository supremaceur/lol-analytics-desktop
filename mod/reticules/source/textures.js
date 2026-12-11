// ============================================================
// DRAFTELYX — reticule « losange cyan » : les images du mod
// ============================================================
//
// Ecrit, dans `apercu/textures/`, un SVG par image que le mod affiche :
//
//   decor            le losange (trace valide par le proprietaire le
//                    11 decembre 2026, docs/maquette/reticule-losange-cyan
//                    du depot du site) ;
//   chiffre_0 … 9    les chiffres du compte a rebours, virgule, s ;
//   pret             le mot « PRET » ;
//   rail, plein_*    la jauge (un fond, deux couleurs de remplissage).
//
//   node mod/reticules/source/textures.js
//
// Tout est TRACE ICI, trait par trait : aucune police de caracteres,
// aucune image venue d'ailleurs. Les chiffres sont a sept segments.
//
// Les PNG de `source/textures/` (ceux que `construire.py` met dans le
// paquet) sont le rendu de ces SVG a leur taille exacte ; ils sont
// commites, comme l'image de l'icone du sixieme sens.
//
// Toutes les images ont des cotes en puissances de deux : c'est le cas
// le plus sur pour une texture du moteur.

const fs = require("node:fs");
const path = require("node:path");

const SOMBRE = "#051019";
const CYAN = "#3fd0ff";
const CYAN_CLAIR = "#a1e9ff";
const AMBRE = "#ffba68";

const svg = (largeur, hauteur, corps) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="${hauteur}" viewBox="0 0 ${largeur} ${hauteur}">${corps}</svg>\n`;

/** Un trace lisible sur fond clair comme sombre : lisere sombre, puis la couleur. */
const trait = (d, couleur, epaisseur = 2.6) =>
  `<g fill="none" stroke-linecap="square" stroke-linejoin="miter">` +
  `<path d="${d}" stroke="${SOMBRE}" stroke-width="${epaisseur + 3.4}"/>` +
  `<path d="${d}" stroke="${couleur}" stroke-width="${epaisseur}"/></g>`;

// ---------- le losange : trace de la maquette validee, inchange ----------

const decor = svg(
  128,
  128,
  `<g transform="translate(64 64)" fill="none" stroke-linecap="square" stroke-linejoin="miter">` +
    `<path d="M-10 -38 L-38 -10 M10 -38 L38 -10 M38 10 L10 38 M-10 38 L-38 10" stroke="${SOMBRE}" stroke-width="7"/>` +
    `<path d="M-10 -38 L-38 -10 M10 -38 L38 -10 M38 10 L10 38 M-10 38 L-38 10" stroke="${CYAN}" stroke-width="2.5"/>` +
    `<path d="M-19 -47 L-47 -19 M19 -47 L47 -19 M47 19 L19 47 M-19 47 L-47 19" stroke="${CYAN}" stroke-width="1" opacity=".35"/>` +
    `<path d="M0 -57 V-50 M50 0 H57 M0 50 V57 M-57 0 H-50" stroke="${CYAN_CLAIR}" stroke-width="1.5"/>` +
    `</g>`,
);

// ---------- chiffres a sept segments, dans une case de 32 x 32 ----------

const G = 10; // bord gauche
const D = 22; // bord droit
const H = 5; // haut
const M = 16; // milieu
const B = 27; // bas
const R = 2.2; // retrait : les segments ne se touchent pas

const SEGMENTS = {
  a: `M${G + R} ${H} H${D - R}`,
  b: `M${D} ${H + R} V${M - R}`,
  c: `M${D} ${M + R} V${B - R}`,
  d: `M${G + R} ${B} H${D - R}`,
  e: `M${G} ${M + R} V${B - R}`,
  f: `M${G} ${H + R} V${M - R}`,
  g: `M${G + R} ${M} H${D - R}`,
};
const ALLUMES = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcdfg"];

const chiffre = (n) =>
  svg(32, 32, trait([...ALLUMES[n]].map((s) => SEGMENTS[s]).join(" "), AMBRE));

const virgule = svg(32, 32, trait("M17 24 L14.5 30", AMBRE));

// « s » : un petit cinq, sur la moitie basse de la case.
const lettreS = svg(32, 32, trait("M12.2 15 H19.8 M10 17.2 V18.8 M12.2 21 H19.8 M22 23.2 V24.8 M12.2 27 H19.8", AMBRE, 2.4));

// ---------- « PRET », dans une case de 128 x 32 ----------

const lettre = {
  P: (x) => `M${x} 28 V10 H${x + 12} V19 H${x}`,
  R: (x) => `M${x} 28 V10 H${x + 12} V19 H${x} M${x + 6} 19 L${x + 12} 28`,
  E: (x) => `M${x + 12} 10 H${x} V28 H${x + 12} M${x} 19 H${x + 9} M${x + 2.5} 5.5 L${x + 6} 3 L${x + 9.5} 5.5`,
  T: (x) => `M${x} 10 H${x + 12} M${x + 6} 10 V28`,
};
const pret = svg(128, 32, trait([lettre.P(26), lettre.R(48), lettre.E(70), lettre.T(92)].join(" "), CYAN, 2.4));

// ---------- la jauge : trois aplats, etires par le mod ----------

const aplat = (couleur, opacite = 1) =>
  svg(8, 8, `<rect width="8" height="8" fill="${SOMBRE}"/><rect x="1.5" width="5" height="8" fill="${couleur}" opacity="${opacite}"/>`);

const IMAGES = {
  decor: [128, 128, decor],
  virgule: [32, 32, virgule],
  s: [32, 32, lettreS],
  pret: [128, 32, pret],
  rail: [8, 8, aplat("#5c7480", 0.55)],
  plein_ambre: [8, 8, aplat(AMBRE)],
  plein_cyan: [8, 8, aplat(CYAN)],
};
for (let n = 0; n < 10; n += 1) IMAGES[`chiffre_${n}`] = [32, 32, chiffre(n)];

const sortie = path.join(__dirname, "..", "apercu", "textures");
fs.mkdirSync(sortie, { recursive: true });
const liste = [];
for (const [nom, [largeur, hauteur, contenu]] of Object.entries(IMAGES)) {
  fs.writeFileSync(path.join(sortie, `${nom}.svg`), contenu);
  liste.push({ nom, largeur, hauteur });
}

// ---------- planche de controle : ce que le mod assemble, sur fond de jeu simule ----------

const interieur = (contenu) => contenu.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const pose = (nom, x, y, echelle = 1) =>
  `<g transform="translate(${x} ${y}) scale(${echelle})">${interieur(IMAGES[nom][2])}</g>`;
const texte = (noms, x, y) => noms.map((nom, i) => pose(nom, x + i * 16, y)).join("");
const jauge = (x, y, part, couleur) =>
  `<g transform="translate(${x} ${y})"><g transform="scale(.75 7)">${interieur(IMAGES.rail[2])}</g>` +
  `<g transform="translate(0 ${56 - 56 * part}) scale(.75 ${7 * part})">${interieur(IMAGES[couleur][2])}</g></g>`;
const scene = (x, fond, noms, part, couleur) =>
  `<g transform="translate(${x} 0)"><rect width="300" height="200" fill="${fond}"/>` +
  `<g transform="translate(60 40) scale(.75)">${interieur(decor)}</g>` +
  jauge(186, 60, part, couleur) +
  texte(noms, 190, 72) +
  `</g>`;
const planche = svg(
  900,
  200,
  scene(0, "#22323a", ["chiffre_4", "virgule", "chiffre_2", "s"], 0.51, "plein_ambre") +
    scene(300, "#c9d4c0", ["chiffre_1", "chiffre_0", "virgule", "chiffre_8", "s"], 0.2, "plein_ambre") +
    `<g transform="translate(600 0)"><rect width="300" height="200" fill="#6b7d5a"/>` +
    `<g transform="translate(60 40) scale(.75)">${interieur(decor)}</g>` +
    jauge(186, 60, 1, "plein_cyan") +
    pose("pret", 176, 72) +
    `</g>`,
);
fs.writeFileSync(path.join(sortie, "..", "planche-mod.svg"), planche);
fs.writeFileSync(path.join(sortie, "liste.json"), `${JSON.stringify(liste, null, 2)}\n`);
console.log(`${liste.length} images ecrites dans ${sortie}`);
