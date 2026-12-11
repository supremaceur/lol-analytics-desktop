// ============================================================
// DRAFTELYX — icones du sixieme sens, dessinees par le code
// ============================================================
//
// Phase 5, lot 5. Chaque icone est DECRITE ici, forme par forme : aucun
// fichier repris d'un autre mod, d'un autre pack ni du jeu. Meme source,
// memes fichiers.
//
//   node mod/sixieme-sens-icone/source/dessins.js
//
// Ecrit des SVG (256 x 256, fond transparent) dans `../apercu/`, pour
// validation a l'oeil, plus une planche qui les montre tous sur un fond
// sombre et sur un fond clair : en bataille, l'icone passe devant le
// ciel comme devant un sous-bois.
//
// Contraintes d'une icone d'alerte : lisible en un quart de seconde, a
// petite taille (elle fait une centaine de pixels a l'ecran), sur tous
// les decors -- d'ou un lisere sombre autour de chaque forme claire.
// Aucune information ajoutee : ni compte a rebours, ni direction.

const fs = require("node:fs");
const path = require("node:path");

const T = 256; // cote du dessin
const C = T / 2;

/** Le lisere sombre puis la forme : un trace lisible sur fond clair comme sombre. */
const cerne = (forme, couleur, epaisseur, extra = "") =>
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
  `<g stroke="#0b0f14" stroke-opacity="0.85" stroke-width="${epaisseur + 10}">${forme}</g>` +
  `<g stroke="${couleur}" stroke-width="${epaisseur}" ${extra}>${forme}</g></g>`;

const plein = (forme, couleur) =>
  `<g stroke="#0b0f14" stroke-opacity="0.85" stroke-width="10" stroke-linejoin="round" fill="#0b0f14">${forme}</g>` +
  `<g fill="${couleur}">${forme}</g>`;

/** Arc de cercle de rayon r, de l'angle a1 a a2 (degres, 0 = vers le haut, sens horaire). */
function arc(r, a1, a2, cx = C, cy = C) {
  const p = (a) => [cx + r * Math.sin((a * Math.PI) / 180), cy - r * Math.cos((a * Math.PI) / 180)];
  const [x1, y1] = p(a1);
  const [x2, y2] = p(a2);
  return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;
}

const AMANDE = `<path d="M28 ${C} Q${C} 44 228 ${C} Q${C} 212 28 ${C} Z"/>`;

const DESSINS = {
  // Un oeil ouvert, pupille ronde : « on vous voit », sans detour.
  oeil: ({ accent }) =>
    cerne(AMANDE, accent, 14) + plein(`<circle cx="${C}" cy="${C}" r="34"/>`, accent) + `<circle cx="${C - 11}" cy="${C - 12}" r="9" fill="#0b0f14"/>`,

  // L'oeil du predateur : pupille fendue sous un sourcil fronce. Plus menacant.
  fauve: ({ accent }) =>
    cerne(`<path d="M28 152 Q${C} 92 228 152 Q${C} 212 28 152 Z"/>`, accent, 14) +
    plein(`<path d="M${C} 126 Q${C + 20} 152 ${C} 178 Q${C - 20} 152 ${C} 126 Z"/>`, accent) +
    cerne(`<path d="M30 56 L${C} 92 L226 56"/>`, accent, 14),
  // Un oeil pris dans quatre equerres de visee : vous etes dans le collimateur.
  cible: ({ accent, clair }) =>
    cerne(
      `<path d="M40 84 V40 H84"/><path d="M172 40 H216 V84"/><path d="M216 172 V216 H172"/><path d="M84 216 H40 V172"/>`,
      clair,
      12,
    ) +
    cerne(`<path d="M62 ${C} Q${C} 78 194 ${C} Q${C} 178 62 ${C} Z"/>`, accent, 12) +
    plein(`<circle cx="${C}" cy="${C}" r="20"/>`, accent),

  // Un ecran radar : deux cercles, un faisceau qui balaie, un echo. Va avec le son « radar ».
  radar: ({ accent, clair }) =>
    cerne(`<circle cx="${C}" cy="${C}" r="100"/>`, clair, 11) +
    `<circle cx="${C}" cy="${C}" r="54" fill="none" stroke="${clair}" stroke-opacity="0.7" stroke-width="6"/>` +
    `<path d="M${C} ${C} L${C} 28 A100 100 0 0 1 ${(C + 100 * Math.sin(0.9)).toFixed(1)} ${(C - 100 * Math.cos(0.9)).toFixed(1)} Z" fill="${accent}" fill-opacity="0.38"/>` +
    cerne(`<path d="M${C} ${C} L${(C + 100 * Math.sin(0.9)).toFixed(1)} ${(C - 100 * Math.cos(0.9)).toFixed(1)}"/>`, accent, 10) +
    plein(`<circle cx="74" cy="92" r="17"/>`, accent) +
    plein(`<circle cx="${C}" cy="${C}" r="10"/>`, clair),
  // Un losange d'alerte et son point d'exclamation : le signal de danger, universel.
  alerte: ({ accent }) =>
    cerne(`<path d="M${C} 22 L234 ${C} L${C} 234 L22 ${C} Z"/>`, accent, 16) +
    plein(`<path d="M${C - 13} 70 H${C + 13} L${C + 8} 146 H${C - 8} Z"/><circle cx="${C}" cy="176" r="14"/>`, accent),

  // Une onde qui part d'un point : la detection qui se propage.
  onde: ({ accent, clair }) =>
    plein(`<circle cx="${C}" cy="${C}" r="22"/>`, accent) +
    cerne(arc(58, 30, 150) + arc(58, 210, 330), accent, 13) +
    cerne(arc(98, 40, 140) + arc(98, 220, 320), clair, 11, 'stroke-opacity="0.85"'),
};

// Trois teintes proposees. L'ambre reste la plus proche de l'usage du jeu.
const TEINTES = {
  ambre: { accent: "#ffb020", clair: "#ffe2a6" },
  rouge: { accent: "#ff4b3e", clair: "#ffc2bc" },
  cyan: { accent: "#3fd0ff", clair: "#c9f1ff" },
};

const svg = (contenu, cote = T) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${cote}" height="${cote}" viewBox="0 0 ${T} ${T}">${contenu}</svg>\n`;

function produire(dossier) {
  fs.mkdirSync(dossier, { recursive: true });
  const fichiers = [];
  const noms = Object.keys(DESSINS);
  for (const [rang, nom] of noms.entries()) {
    const fichier = `${rang + 1}-${nom}.svg`;
    fs.writeFileSync(path.join(dossier, fichier), svg(DESSINS[nom](TEINTES.ambre)));
    fichiers.push(fichier);
  }
  // La planche : une ligne par teinte, sur fond sombre puis sur fond clair.
  const pas = 150;
  const fonds = [
    ["#12202b", "#0c141b"],
    ["#b9c7c9", "#8fa08f"],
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
  return [...fichiers, "planche.svg"];
}

if (require.main === module) {
  for (const fichier of produire(path.join(__dirname, "..", "apercu"))) console.log(fichier);
}

module.exports = { DESSINS, TEINTES, produire };
