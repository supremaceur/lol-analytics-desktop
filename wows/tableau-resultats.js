// =====================================================================
// DRAFTELYX — World of Warships : trois colonnes dans « Score de l'equipe »
// =====================================================================
//
// Demande du proprietaire, 23 decembre 2026. L'ecran des resultats n'est pas
// en Unbound 2 : il est decrit dans `gui/unbound/markup.xml`, un seul gros
// fichier (5,8 Mo en 15.11) que d'autres mods remplacent parfois. Comme pour
// le carrousel, on n'y ajoute que NOS lignes, a des reperes qui doivent s'y
// trouver exactement comme prevu ; au moindre ecart on refuse, rien n'est ecrit.
//
// Ce qui est ajoute, pour chaque equipe :
//   - la liste s'elargit de LARGEUR pixels (et l'ensemble est recentre) ;
//   - trois titres dans le bandeau (DGT, SPOT, POT) ;
//   - trois cases par ligne, lues dans le composant du mod par le numero de
//     compte du joueur (`player.dbId`) ; vides tant que le mod n'a rien donne ;
//   - trois petits blocs a nous, a la fin du fichier.
//
// ⚠️ Syntaxe calquee sur celle du fichier. Le jeu ne lit pas `markup.xml` depuis `res_mods` :
// voir plus bas le fichier d ajouts, seule voie posee depuis la 1.2.50.

const COMPOSANT = "draftelyxEquipes";
const CASES = [
  ["d", "DGT", 50],
  ["s", "SPOT", 44],
  ["p", "POT", 46],
];
const LARGEUR = CASES.reduce((s, [, , l]) => s + l, 0);

/** Largeurs du jeu → les notres. Chaque texte du jeu doit s'y trouver une seule fois. */
const LARGEURS = [
  ["isResourcesEnabled ? '572px' : '606px'", `isResourcesEnabled ? '${572 + LARGEUR}px' : '${606 + LARGEUR}px'`],
  ["isResourcesEnabled ? '575px' : '609px'", `isResourcesEnabled ? '${575 + LARGEUR}px' : '${609 + LARGEUR}px'`],
];

const enveloppe = (retrait, nom, parametres) =>
  [
    `${retrait}<block>`,
    `${retrait}\t<style>`,
    `${retrait}\t\t<width value="${LARGEUR}px"/>`,
    `${retrait}\t\t<hitTest value="false"/>`,
    `${retrait}\t</style>`,
    `${retrait}\t<styleClass value="$MiddleVAligned"/>`,
    `${retrait}\t<bind name="instance" value="'${nom}'; ${parametres}"/>`,
    `${retrait}</block>`,
    "",
  ].join("\n");

const TITRES = { gauche: enveloppe("\t\t\t\t", "DraftelyxEquipesTitresGauche", "{}"), droite: enveloppe("\t\t\t\t", "DraftelyxEquipesTitresDroite", "{}") };
const LIGNES = {
  gauche: enveloppe("\t\t\t\t", "DraftelyxEquipesLigneGauche", "{_cle: player.dbId}"),
  droite: enveloppe("\t\t\t\t", "DraftelyxEquipesLigneDroite", "{_cle: player.dbId}"),
};

const caseDe = (largeur, texte) =>
  [
    "\t\t<block>",
    "\t\t\t<style>",
    `\t\t\t\t<width value="${largeur}px"/>`,
    '\t\t\t\t<hitTest value="false"/>',
    "\t\t\t</style>",
    '\t\t\t<block type="text">',
    "\t\t\t\t<style>",
    '\t\t\t\t\t<width value="100%"/>',
    '\t\t\t\t\t<textAlign value="center"/>',
    '\t\t\t\t\t<multiline value="false"/>',
    "\t\t\t\t</style>",
    '\t\t\t\t<styleClass value="$TextDefaultNM"/>',
    `\t\t\t\t<bind name="text" value="${texte}"/>`,
    "\t\t\t</block>",
    "\t\t</block>",
  ].join("\n");

const HORIZONTAL = ["\t\t<style>", '\t\t\t<width value="100%"/>', '\t\t\t<flow value="horizontal"/>', '\t\t\t<hitTest value="false"/>', "\t\t</style>"].join("\n");

function blocDeTitres(nom, cases) {
  return [`\t<block className="${nom}">`, HORIZONTAL, ...cases.map(([, titre, largeur]) => caseDe(largeur, `'${titre}'`)), "\t</block>", ""].join("\n");
}

function blocDeLigne(nom, cases) {
  const valeur = (lettre) => `dfxPret &amp;&amp; dfx['${lettre}' + _cle] ? dfx['${lettre}' + _cle] : ''`;
  return [
    `\t<block className="${nom}">`,
    `\t\t<bind name="primaryEntityDH" value="'dfxEntite'; CC.mods_DataComponent; '${COMPOSANT}'"/>`,
    "\t\t<bind name=\"watchDH\" value=\"'dfx'; ['dfxEntite.mods_DataComponent.evDataChanged']; dfxEntite.mods_DataComponent.data\"/>",
    "\t\t<bind name=\"watch\" value=\"'dfxPret'; dfx ? dfx.pret == 1 : false\"/>",
    HORIZONTAL,
    ...cases.map(([lettre, , largeur]) => caseDe(largeur, valeur(lettre))),
    "\t</block>",
    "",
  ].join("\n");
}

const inverses = [...CASES].reverse();
/** Nos blocs, poses juste avant la fin du fichier. A droite, l'ordre est en miroir, comme le reste du tableau. */
const BLOCS =
  "\t<!-- draftelyx:equipes -->\n" +
  blocDeTitres("DraftelyxEquipesTitresGauche", CASES) +
  blocDeTitres("DraftelyxEquipesTitresDroite", inverses) +
  blocDeLigne("DraftelyxEquipesLigneGauche", CASES) +
  blocDeLigne("DraftelyxEquipesLigneDroite", inverses);

const NOS_TEXTES = [TITRES.gauche, TITRES.droite, LIGNES.gauche, LIGNES.droite, BLOCS];

/** Les deux listes s'elargissent vers la droite : l'ensemble est ramene d'autant a gauche, pour rester centre. */
const ENSEMBLE = '<block className="UIListTeamResult">';
const MARGE_JEU = '<marginTop value="-1px"/>';
const MARGE_NOTRE = `<marginTop value="-1px"/><marginLeft value="-${LARGEUR}px"/>`;
/** Place de la marge du jeu dans le bloc d'ensemble, ou -1. */
function placeDeLaMarge(texte) {
  if (!uneFois(texte, ENSEMBLE)) return -1;
  const debut = texte.indexOf(ENSEMBLE);
  const place = texte.indexOf(MARGE_JEU, debut);
  return place > debut && place - debut < 800 ? place : -1;
}

const FIN = "</ui>";
// Reperes du jeu. `\s` : le fichier d'un autre mod peut avoir d'autres fins de ligne.
const BOUTON_GAUCHE = /[ \t]*<block>\s*<bind name="instance" value="'TeamListSortButton';\s*\{\s*_width: '34px',\s*_sortingFieldName: 'ships_killed',\s*_tooltipText: 'IDS_BY_KILLS',\s*_sortingColumnId: sortingColumnId,/g;
const BOUTON_DROIT = /_sortingFieldName: 'ships_killed',\s*_tooltipText: 'IDS_BY_KILLS',\s*_sortingColumnId: _sortingFieldName,\s*_imageUrl: '[^'\n]{1,120}'\}"\/>\s*<\/block>[ \t]*\r?\n/g;
const CASE_DESTRUCTIONS =
  /[ \t]*<block>\s*<style>\s*<width value="34px"\/>\s*<hitTest value="false"\/>\s*<\/style>\s*<styleClass value="\$MiddleVAligned"\/>\s*<block type="text">\s*<bind name="visible" value="ships_killed != 0"\/>[\s\S]{0,400}?<bind name="text" value="ships_killed"\/>\s*<\/block>\s*<\/block>[ \t]*\r?\n/g;
const LIGNE_GAUCHE = '<block className="SimpleUIListTeamResultRowRendererLeft">';
const LIGNE_DROITE = '<block className="SimpleUIListTeamResultRowRendererRight">';

const uneFois = (texte, morceau) => texte.split(morceau).length === 2;

function retirerDuTableau(texte) {
  const nu = NOS_TEXTES.reduce((t, notre) => t.split(notre).join(""), texte).split(MARGE_NOTRE).join(MARGE_JEU);
  return LARGEURS.reduce((t, [jeu, notre]) => t.split(notre).join(jeu), nu);
}

/** @returns {string | null} le fichier avec nos colonnes ; `null` s'il n'a pas la forme attendue */
function ajouterAuTableau(texte) {
  let nu = retirerDuTableau(texte);
  if (nu.includes("DraftelyxEquipes") || nu.includes("dfxEntite")) return null;
  for (const [jeu] of LARGEURS) if (!uneFois(nu, jeu)) return null;
  if (!uneFois(nu, LIGNE_GAUCHE) || !uneFois(nu, LIGNE_DROITE) || nu.indexOf(LIGNE_GAUCHE) > nu.indexOf(LIGNE_DROITE)) return null;
  if (placeDeLaMarge(nu) < 0) return null;
  const fin = nu.lastIndexOf(FIN);
  if (fin < 0 || nu.slice(fin + FIN.length).trim() !== "" || nu[fin - 1] !== "\n") return null;

  const boutonsGauche = [...nu.matchAll(BOUTON_GAUCHE)];
  const boutonsDroits = [...nu.matchAll(BOUTON_DROIT)];
  const cases = [...nu.matchAll(CASE_DESTRUCTIONS)];
  if (boutonsGauche.length !== 1 || boutonsDroits.length !== 1 || cases.length !== 2) return null;
  const gauche = nu.indexOf(LIGNE_GAUCHE);
  const droite = nu.indexOf(LIGNE_DROITE);
  // Une case de destructions dans chaque ligne, les titres avant les lignes.
  if (!(gauche < cases[0].index && cases[0].index < droite && droite < cases[1].index)) return null;
  if (!(boutonsGauche[0].index < boutonsDroits[0].index && boutonsDroits[0].index < gauche)) return null;

  // De la fin vers le debut : les positions relevees restent valables.
  const ajouts = [
    { place: fin, texte: BLOCS },
    // A droite, nos cases suivent celle des destructions ; a gauche, elles la precedent.
    { place: cases[1].index + cases[1][0].length, texte: LIGNES.droite },
    { place: cases[0].index, texte: LIGNES.gauche },
    { place: boutonsDroits[0].index + boutonsDroits[0][0].length, texte: TITRES.droite },
    { place: boutonsGauche[0].index, texte: TITRES.gauche },
  ];
  for (const { place, texte: ajout } of ajouts) nu = nu.slice(0, place) + ajout + nu.slice(place);
  for (const [jeu, notre] of LARGEURS) nu = nu.replace(jeu, () => notre);
  const marge = placeDeLaMarge(nu);
  return nu.slice(0, marge) + MARGE_NOTRE + nu.slice(marge + MARGE_JEU.length);
}

const contientLeTableau = (texte) => [...NOS_TEXTES, MARGE_NOTRE].every((notre) => uneFois(texte, notre)) && LARGEURS.every(([, notre]) => uneFois(texte, notre));

// ---- le fichier d'ajouts du mod (1.2.50) --------------------------------
//
// Constat du 23 decembre 2026, en jeu : `res_mods/gui/unbound/markup.xml` n'est PAS lu
// (aucune colonne). `gui/uss_settings.xml` de la trousse le dit a sa facon : une section
// `<mods>` attend des fichiers a nous, ranges dans `gui/unbound/mods/`. Nous y posons
// donc un petit fichier : les cinq blocs du tableau, repris du fichier officiel de la
// meme version et completes de nos colonnes, puis nos quatre blocs. Suppose, pas
// prouve : un bloc redefini la, sous le meme nom, remplace celui du jeu.

const BLOCS_DU_JEU = ["UIListTeamResult", "UIlistBaseLeft", "UIlistBaseRight", "SimpleUIListTeamResultRowRendererLeft", "SimpleUIListTeamResultRowRendererRight"];
const ENTETE_DU_MOD = "<ui>\n\t<!-- draftelyx:equipes 2 -->\n";
const FICHIER_DU_MOD = "gui/unbound/mods/draftelyx_equipes.xml";
/** Ligne a inscrire dans `gui/uss_settings.xml` : le chemin part de `gui/flash`. */
const LIGNE_DES_AJOUTS = "\t<xmlfile>../unbound/mods/draftelyx_equipes.xml</xmlfile>\n";

/** Un bloc de premier niveau, de sa balise a sa fermeture ; `null` s'il n'est pas seul de son nom. */
function extraire(texte, nom) {
  const debut = `\n\t<block className="${nom}">`;
  if (!uneFois(texte, debut)) return null;
  const depart = texte.indexOf(debut) + 1;
  const fin = texte.indexOf("\n\t</block>", depart);
  return fin < 0 ? null : `${texte.slice(depart, fin)}\n\t</block>\n`;
}

/** @returns {string | null} notre fichier d'ajouts, tire du fichier officiel de la version du jeu */
function composerFichierDuMod(officiel) {
  const pose = typeof officiel === "string" ? ajouterAuTableau(officiel.replace(/\r\n/g, "\n")) : null;
  if (pose === null) return null;
  const blocs = BLOCS_DU_JEU.map((nom) => extraire(pose, nom));
  return blocs.includes(null) ? null : `${ENTETE_DU_MOD}${blocs.join("")}${BLOCS}</ui>\n`;
}

const estFichierDuMod = (texte) => typeof texte === "string" && texte.startsWith(ENTETE_DU_MOD) && texte.endsWith(`${BLOCS}</ui>\n`) && BLOCS_DU_JEU.every((nom) => extraire(texte, nom) !== null);

// `uss_settings.xml` : notre ligne juste avant la fermeture de la section des mods.
const sansCommentaires = (texte) => texte.replace(/<!--[\s\S]*?-->/g, (c) => " ".repeat(c.length));
function finDesAjouts(texte) {
  const visible = sansCommentaires(texte);
  if (!uneFois(visible, "<mods>") || !uneFois(visible, "</mods>") || visible.indexOf("<mods>") > visible.indexOf("</mods>")) return -1;
  const fin = visible.indexOf("</mods>");
  const ligne = texte.lastIndexOf("\n", fin) + 1;
  return texte.slice(ligne, fin).trim() === "" ? ligne : -1;
}
const retirerDesAjouts = (texte) => texte.split(LIGNE_DES_AJOUTS).join("");
function inscrireAuxAjouts(texte) {
  const nu = retirerDesAjouts(texte);
  const place = finDesAjouts(nu);
  return place < 0 ? null : nu.slice(0, place) + LIGNE_DES_AJOUTS + nu.slice(place);
}
const inscritAuxAjouts = (texte) => sansCommentaires(texte).includes(LIGNE_DES_AJOUTS.trim());

module.exports = {
  BLOCS,
  COMPOSANT,
  FICHIER_DU_MOD,
  LARGEUR,
  LIGNE_DES_AJOUTS,
  ajouterAuTableau,
  composerFichierDuMod,
  contientLeTableau,
  estFichierDuMod,
  finDesAjouts,
  inscrireAuxAjouts,
  inscritAuxAjouts,
  retirerDesAjouts,
  retirerDuTableau,
};
