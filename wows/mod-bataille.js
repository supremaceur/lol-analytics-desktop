// =====================================================================
// DRAFTELYX — World of Warships : mods d'affichage, en bataille et au port
// =====================================================================
//
// Demandes du proprietaire, 16 decembre 2026. Poses dans
// `bin\<build>\res_mods\` (garde-fous : `res-mods.js`) :
//   - `gui\unbound2\draftelyx\<mod>.unbound`, a nous ;
//   - `PnFMods\Draftelyx…\`, a nous, pour les mods qui ont un programme ;
//   - UNE entree dans un fichier du jeu que d'autres mods se partagent, le
//     reste intact : `gui\battle_elements.xml`, la liste des affichages de
//     bataille, `gui\unbound2\pc\carousel.unbound`, le carrousel du port, ou
//     `…\battle\markers\ship_marker.unbound`, le marqueur au-dessus des navires.
//
// Le jeu n'affiche que ce que ce fichier nomme. Si aucun autre mod ne l'a
// pose, on part du fichier OFFICIEL de la meme version, publie par
// Wargaming : celui d'une autre version casserait l'interface. Sans
// reseau ou sans fichier de cette version, on refuse et rien n'est ecrit.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { texte, versionDe } = require("./mods-distants");
const { FICHIER_PR, LISTE_JOUEURS, SANS_PR } = require("./pr-joueurs");
const { TAILLE_MAX_INTERFACE, dossierDuClient, ecrire, lire } = require("./res-mods");
const { DOSSIER_PYTHON: PYTHON_EQUIPES, FICHIER_DEGATS, SANS_DEGATS } = require("./degats-equipes");
const { FICHIER_DU_MOD, composerFichierDuMod, estFichierDuMod, finDesAjouts, inscrireAuxAjouts, inscritAuxAjouts, retirerDesAjouts, retirerDuTableau } = require("./tableau-resultats");

/**
 * `partages` : ou le mod s'inscrit, et sous quel nom. `reglable` : opacite du fond. `redimensionnable` : taille.
 * `donnees` : fichier que l'application depose a cote du programme ; `fournisseur` : qui le compose (`navires` sinon).
 */
const MODS_BATAILLE = {
  "barres-equipes": { version: "0.1.0", partages: { bataille: "DraftelyxBarres" }, python: null, reglable: false },
  "marche-navires": { version: "0.1.0", partages: { marqueur: "DraftelyxMarche" }, python: null, reglable: false },
  "panneaux-navires": { version: "0.2.2", partages: { bataille: "DraftelyxPanneaux" }, python: "DraftelyxNavires", reglable: true, redimensionnable: true },
  "pr-joueurs": { version: "0.3.0", partages: { marqueur: "DraftelyxPRValeur", bataille: "DraftelyxPR" }, python: "DraftelyxPR", reglable: false },
  "stats-session": { version: "0.1.4", partages: { port: "DraftelyxSession" }, python: "DraftelyxSession", reglable: true, donnees: "navires.txt" },
  // Demande du 20 decembre 2026 : cartes du port plus hautes, image et chiffres du navire, charbon et acier.
  "garage-hd": { version: "0.1.4", partages: { port: "DraftelyxGarage" }, python: "DraftelyxGarage", reglable: false, donnees: "garage.txt", fournisseur: "garage" },
  // Demande du 20 decembre 2026 : degats infliges et encaisses pendant la bataille, par navire.
  "recap-degats": { version: "0.1.0", partages: { bataille: "DraftelyxDegats" }, python: "DraftelyxDegats", reglable: false },
  // Demande du 23 decembre 2026 : degats, detection et potentiel de chaque joueur dans « Score de l'equipe ».
  "degats-equipes": { version: "0.1.0", partages: { resultats: "DraftelyxEquipes" }, python: PYTHON_EQUIPES, reglable: false },
};
const source = (id, suffixe) => path.join(__dirname, "mod", `${id}.${suffixe}`);

const SDK = "https://raw.githubusercontent.com/wgmods/ModSDK/HEAD";
const DELAI_MS = 15_000;
const COMMENTAIRE = /<!--[\s\S]*?-->/g;

/** Affichages qui ont un bouton : sans `hitTest`, aucun clic n'arrive (1.2.38). */
const A_LA_SOURIS = ["DraftelyxPanneaux", "DraftelyxDegats"];
const entree = (element) =>
  `\n\t\t<element name="${element}" class="lesta.unbound2.UbElement" elementName="${element}">` +
  `<properties hitTest = "${A_LA_SOURIS.includes(element)}"/></element>`;
const motifEntree = (element) => new RegExp(`\\s*<element name="${element}"[^>]*>[\\s\\S]*?</element>`, "g");

const sha1 = (texte) => crypto.createHash("sha1").update(texte, "latin1").digest("hex");
/** Memes longueurs, commentaires blanchis : les positions restent valables. */
const sansCommentaires = (liste) => liste.replace(COMMENTAIRE, (c) => " ".repeat(c.length));

/** Debut de la balise de l'affichage principal du jeu, ou -1 si la liste n'a pas la forme attendue. */
function placeDuPrincipal(liste) {
  const visible = sansCommentaires(liste);
  const trouvees = [...visible.matchAll(/<element\s[^>]*\bname="mainHud"/g)];
  const seule = (balise) => visible.split(balise).length === 2;
  if (trouvees.length !== 1 || !seule("<elementList") || !seule("</elementList>")) return -1;
  const place = trouvees[0].index;
  return visible.indexOf("<elementList") < place && place < visible.indexOf("</elementList>") ? place : -1;
}

const retirerEntree = (liste, element) => liste.replace(motifEntree(element), "");
const contientEntree = (liste, element) => motifEntree(element).test(sansCommentaires(liste));

// ---- carrousel du port ------------------------------------------------

/** Parenthese fermante du carrousel des navires, ou -1 si le fichier n'a pas la forme attendue. */
function finDuCarrousel(texte) {
  const debuts = [...texte.matchAll(/^\(def element ShipCarousel\s*\(/gm)];
  if (debuts.length !== 1) return -1;
  let profondeur = 0;
  let chaine = null;
  for (let i = debuts[0].index; i < texte.length; i++) {
    const c = texte[i];
    if (chaine) {
      if (c === chaine) chaine = null;
    } else if (c === '"' || c === "'") chaine = c;
    else if (c === "#") {
      const fin = texte.indexOf("\n", i);
      if (fin < 0) return -1;
      i = fin;
    } else if (c === "(") profondeur++;
    else if (c === ")" && --profondeur === 0) return i;
  }
  return -1;
}

const ligneDuPort = (element) => `\t(controller $Instance renderer='${element}')\n`;
/**
 * Le Garage HD change aussi la carte des navires : le nom de celle du jeu
 * devient le notre, et la hauteur d'une case passe de 126 a 206 (image + chiffres).
 * Chaque texte du jeu doit s'y trouver une seule fois, sinon on refuse.
 */
const GARAGE = "DraftelyxGarage";
const HAUTEUR_GARAGE = 206;
const ECHANGES_GARAGE = [
  [`'ShipCarouselSmallSlot' : 'ShipCarouselDefaultSlot'"`, `'ShipCarouselSmallSlot' : 'DraftelyxGarageCarte'"`],
  ['(def constant CAROUSEL_SLOT_DEFAULT_HEIGHT "126")', `(def constant CAROUSEL_SLOT_DEFAULT_HEIGHT "${HAUTEUR_GARAGE}")`],
  // Vue compacte du jeu (deux rangees de petites cartes) : le carrousel passe en grande vue.
  ['(bind itemHeight "isSmallCarouselView ? CAROUSEL_SLOT_SMALL_HEIGHT : CAROUSEL_SLOT_DEFAULT_HEIGHT")', '(bind itemHeight "false ? CAROUSEL_SLOT_SMALL_HEIGHT : CAROUSEL_SLOT_DEFAULT_HEIGHT")'],
  ['_isSmallCarouselView =\t"isSmallCarouselView"', '_isSmallCarouselView =\t"false"'],
  ['_isSmallCarouselView = "isSmallCarouselView"', '_isSmallCarouselView = "false"'],
  // Une ou deux rangees, selon le reglage du jeu : la hauteur suit, avec nos grandes cartes.
  ['(var carouselHeight:number = "isSmallCarouselView\t? (rowsCount * CAROUSEL_SLOT_SMALL_HEIGHT) + 6', '(var carouselHeight:number = "true\t? (rowsCount * CAROUSEL_SLOT_DEFAULT_HEIGHT) + 6'],
];
/** Textes poses par une version precedente du mod, a rendre au jeu avant de reposer. */
const ANCIENS_GARAGE = [['(var carouselHeight:number = "isSmallCarouselView\t? (rowsCount', '(var carouselHeight:number = "false\t? (rowsCount']];
function retirerDuPort(texte, element) {
  const nu = texte.split(ligneDuPort(element)).join("");
  return element === GARAGE ? [...ANCIENS_GARAGE, ...ECHANGES_GARAGE].reduce((t, [jeu, notre]) => t.split(notre).join(jeu), nu) : nu;
}
function ajouterAuPort(texte, element) {
  let nu = retirerDuPort(texte, element);
  if (element === GARAGE) {
    for (const [jeu, notre] of ECHANGES_GARAGE) {
      if (nu.split(jeu).length !== 2) return null;
      nu = nu.replace(jeu, () => notre);
    }
  }
  const fin = finDuCarrousel(nu);
  // La parenthese doit etre seule en tete de ligne : l'entree tient alors sur la sienne.
  return fin > 0 && nu[fin - 1] === "\n" ? nu.slice(0, fin) + ligneDuPort(element) + nu.slice(fin) : null;
}

// ---- marqueur au-dessus des navires ------------------------------------

const MARQUEUR = /^\(def layout WorldShipMarker\s*\(/gm;
const NOM_NAVIRE = '(element ShipNameItem "_markerEntity"';
/** Les noms du jeu, et les notres, qui y ajoutent la couleur du PR. */
const NOMS_PR = [
  [NOM_NAVIRE, '(element DraftelyxPRNavire "_markerEntity"'],
  ['(element PlayerNameItem "_markerEntity"', '(element DraftelyxPRNom "_markerEntity"'],
];
const PR = "DraftelyxPRValeur";
const ligneDuMarqueur = (element) => `\t\t(element ${element} "_markerEntity")\n`;

function retirerDuMarqueur(texte, element) {
  const nu = texte.split(ligneDuMarqueur(element)).join("");
  return element === PR ? NOMS_PR.reduce((t, [jeu, notre]) => t.split(notre).join(jeu), nu) : nu;
}

/** Notre ligne va juste au-dessus du nom du navire ; la marche passe au-dessus du PR. */
function ajouterAuMarqueur(texte, element) {
  let nu = retirerDuMarqueur(texte, element);
  const debuts = [...nu.matchAll(MARQUEUR)];
  if (debuts.length !== 1) return null;
  if (element === PR) {
    for (const [jeu, notre] of NOMS_PR) {
      if (nu.split(jeu).length !== 2 || nu.indexOf(jeu) < debuts[0].index) return null;
      nu = nu.replace(jeu, () => notre);
    }
  }
  const reperes = [element !== PR && ligneDuMarqueur(PR).trim(), NOMS_PR[0][1], NOM_NAVIRE].filter(Boolean);
  const repere = reperes.find((r) => nu.includes(r));
  const place = repere ? nu.indexOf(repere) : -1;
  if (place < debuts[0].index || nu.split(repere).length !== 2) return null;
  const ligne = nu.lastIndexOf("\n", place) + 1;
  // Le repere doit commencer sa ligne : la notre tient alors sur la sienne.
  return nu.slice(ligne, place).trim() === "" ? nu.slice(0, ligne) + ligneDuMarqueur(element) + nu.slice(ligne) : null;
}

/** @returns {string | null} la liste avec l'entree juste avant l'affichage principal ; `null` si elle est inattendue */
function ajouterEntree(liste, element) {
  const nue = retirerEntree(liste, element);
  const place = placeDuPrincipal(nue);
  if (place < 0) return null;
  const avant = nue.slice(0, place);
  const retrait = /\s*$/.exec(avant)[0];
  return avant.slice(0, avant.length - retrait.length) + entree(element) + retrait + nue.slice(place);
}

/**
 * Les fichiers partages. `marquer` y note l'empreinte de l'original,
 * en commentaire : c'est ce qui permet, au retrait, de rendre la place au jeu.
 */
const PARTAGES = {
  bataille: {
    chemin: "gui/battle_elements.xml",
    copie: "battle_elements",
    estValide: (texte) => placeDuPrincipal(texte) >= 0,
    ajouter: ajouterEntree,
    retirer: retirerEntree,
    contient: contientEntree,
    marquer(texte) {
      const fin = texte.indexOf("</elementList>");
      return `${texte.slice(0, fin)}<!-- draftelyx:origine ${sha1(texte)} -->${texte.slice(fin)}`;
    },
    marque: /<!-- draftelyx:origine ([0-9a-f]{40}) -->/,
  },
  port: {
    chemin: "gui/unbound2/pc/carousel.unbound",
    copie: "carousel",
    estValide: (texte) => ajouterAuPort(texte, "x") !== null,
    ajouter: ajouterAuPort,
    retirer: retirerDuPort,
    contient: (texte, element) => texte.includes(ligneDuPort(element)) && (element !== GARAGE || ECHANGES_GARAGE.every(([, notre]) => texte.includes(notre))),
    marquer: (texte) => `# draftelyx:origine ${sha1(texte)}\n${texte}`,
    marque: /^# draftelyx:origine ([0-9a-f]{40})\n/,
  },
  marqueur: {
    chemin: "gui/unbound2/pc/battle/markers/ship_marker.unbound",
    copie: "ship_marker",
    estValide: (texte) => ajouterAuMarqueur(texte, PR) !== null,
    ajouter: ajouterAuMarqueur,
    retirer: retirerDuMarqueur,
    contient: (texte, element) => texte.includes(ligneDuMarqueur(element)) && (element !== PR || NOMS_PR.every(([, notre]) => texte.includes(notre))),
    marquer: (texte) => `# draftelyx:origine ${sha1(texte)}\n${texte}`,
    marque: /^# draftelyx:origine ([0-9a-f]{40})\n/,
  },
  // Ajouts a l'ancien format d'interface : la section `<mods>` que le jeu prevoit (`tableau-resultats.js`).
  resultats: {
    chemin: "gui/uss_settings.xml",
    copie: "uss_settings",
    estValide: (texte) => finDesAjouts(texte) >= 0,
    ajouter: (texte) => inscrireAuxAjouts(texte),
    retirer: (texte) => retirerDesAjouts(texte),
    contient: (texte) => inscritAuxAjouts(texte),
    marquer(texte) {
      const fin = texte.lastIndexOf("</uss_settings.xml>");
      return `${texte.slice(0, fin)}<!-- draftelyx:origine ${sha1(texte)} -->\n${texte.slice(fin)}`;
    },
    marque: /<!-- draftelyx:origine ([0-9a-f]{40}) -->\n/,
  },
};

/** Le tableau officiel de la version du jeu : nous n'en gardons que cinq blocs (`composerFichierDuMod`). */
const TABLEAU_OFFICIEL = { chemin: "gui/unbound/markup.xml", tailleMax: TAILLE_MAX_INTERFACE, delaiMs: 90_000, estValide: (texte) => composerFichierDuMod(texte) !== null };
/** La 1.2.49 completait `gui/unbound/markup.xml`, que le jeu ne lit pas : cette marque dit qu'il vient de nous. */
const ANCIEN_TABLEAU = { chemin: "gui/unbound/markup.xml", marque: /\t<!-- draftelyx:origine ([0-9a-f]{40}) -->\n/ };

// ---- reglages ecrits dans nos fichiers --------------------------------

const REGLAGES = "wows-mods-reglages.json";
const OPACITE_DEFAUT = 60;
const LIGNE_OPACITE = /(\(def constant DR[PJS]_OPACITE )[\d.]+\)/;
// 120 depuis le 20 dec. 2026, a la demande du proprietaire : 100 etait trop petit.
const TAILLE_DEFAUT = 120;
/** Taille ecrite dans notre fichier source : sert a comparer le fichier pose au notre. */
const TAILLE_SOURCE = 100;
/** Avant ce drapeau, chaque pose notait 100 sans que personne l'ait choisi. */
const TAILLE_CHOISIE = "taille-choisie";
const TAILLES = { min: 70, max: 150 };
const LIGNE_TAILLE = /(\(def constant DRP_TAILLE )[\d.]+\)/;
const estUneOpacite = (v) => Number.isInteger(v) && v >= 0 && v <= 100;
const estUneTaille = (v) => Number.isInteger(v) && v >= TAILLES.min && v <= TAILLES.max;

function lireReglages(donnees) {
  try {
    const lus = JSON.parse(fs.readFileSync(path.join(donnees, REGLAGES), "utf8"));
    return lus && typeof lus === "object" ? lus : {};
  } catch {
    return {};
  }
}
/** `opacite` seule : les panneaux lateraux (1.2.35) ; les suivants portent leur nom. */
const cleOpacite = (id) => (id === "panneaux-navires" ? "opacite" : `opacite-${id}`);
/** Pourcentage choisi, garde hors du jeu : il survit a une mise a jour du jeu. */
function lireOpacite(donnees, id) {
  const opacite = lireReglages(donnees)[cleOpacite(id)];
  return estUneOpacite(opacite) ? opacite : OPACITE_DEFAUT;
}

const cleTaille = (id) => `taille-${id}`;
function lireTaille(donnees, id) {
  const reglages = lireReglages(donnees);
  const taille = reglages[cleTaille(id)];
  if (!estUneTaille(taille)) return TAILLE_DEFAUT;
  return taille === TAILLE_SOURCE && reglages[TAILLE_CHOISIE] !== true ? TAILLE_DEFAUT : taille;
}

const avecTaille = (texte, taille) => texte.replace(LIGNE_TAILLE, (_, debut) => `${debut}${taille / 100})`);
const avecOpacite = (texte, opacite) => texte.replace(LIGNE_OPACITE, (_, debut) => `${debut}${opacite / 100})`);
/** Ni l'opacite ni la taille ne sont des ecarts : sans elles, le fichier pose doit etre le notre. */
const sansReglages = (texte) => texte && avecTaille(avecOpacite(texte, OPACITE_DEFAUT), TAILLE_SOURCE);

/** Fichier partage officiel de la version installee, ou `null`. */
async function telechargerListe(version, aller = fetch, { chemin, estValide, tailleMax = 512 * 1024, delaiMs = DELAI_MS } = PARTAGES.bataille) {
  const numero = /^\d{1,3}\.\d{1,3}\.\d{1,3}(?=\.)/.exec(version)?.[0];
  if (!numero) return null;
  try {
    const reponse = await aller(`${SDK}/${numero}/${chemin}`, { signal: AbortSignal.timeout(delaiMs) });
    if (!reponse.ok) return null;
    const texte = Buffer.from(await reponse.arrayBuffer()).toString("latin1");
    return texte.length < tailleMax && estValide(texte) ? texte : null;
  } catch {
    return null;
  }
}

/** Ce que nos mods gardent a cote de leur programme. */
const A_EFFACER = ["navires.txt", "batailles.txt", "garage.txt", "ajouts.txt", LISTE_JOUEURS, FICHIER_PR, FICHIER_DEGATS];
/** Images des navires du Garage HD : `<numero>.png`, dans un dossier a nous. */
const IMAGE_NAVIRE = /^\d{1,12}\.png$/;

function chemins(client, id) {
  const resMods = path.join(client, "res_mods");
  const { python } = MODS_BATAILLE[id];
  const dossierPython = python && path.join(resMods, "PnFMods", python);
  return {
    affichage: path.join(resMods, "gui", "unbound2", "draftelyx", `${id}.unbound`),
    images: path.join(resMods, "gui", "unbound2", "draftelyx", "navires"),
    dossierPython,
    programme: dossierPython && path.join(dossierPython, "Main.py"),
    chargeur: path.join(resMods, "PnFModsLoader.py"),
  };
}

const EQUIPES = "degats-equipes";
const fichierDuMod = (client) => path.join(client, "res_mods", ...FICHIER_DU_MOD.split("/"));

/** Rend au jeu le `markup.xml` que la 1.2.49 avait complete pour rien ; celui d'un autre mod reste, sans nos colonnes. */
function rendreAncienTableau(client, donnees, sauvegarder) {
  const ancien = path.join(client, "res_mods", ...ANCIEN_TABLEAU.chemin.split("/"));
  let presente;
  try {
    presente = lire(ancien, TAILLE_MAX_INTERFACE);
  } catch {
    return; // Ni fichier ni taille attendus : pas a nous.
  }
  const rendue = presente === null ? null : retirerDuTableau(presente);
  if (rendue === presente) return;
  if (estLOriginale(rendue, ANCIEN_TABLEAU.marque)) {
    fs.rmSync(ancien);
    effacerSiVide(path.dirname(ancien));
  } else {
    sauvegarder(donnees, presente, "markup");
    ecrire(client, ancien, rendue, TAILLE_MAX_INTERFACE);
  }
}

function creerMod(id) {
  const { version, partages, python, reglable, redimensionnable, donnees: fichierDeDonnees, fournisseur = "navires" } = MODS_BATAILLE[id];
  const inscriptions = Object.entries(partages).map(([nom, element]) => ({ partage: PARTAGES[nom], element }));
  const cheminDe = (client, partage) => path.join(client, "res_mods", ...partage.chemin.split("/"));

  /** @returns {"absent" | "installe" | "a-remettre" | "client-introuvable"} */
  function etat(installation) {
    const client = dossierDuClient(installation);
    if (!client) return "client-introuvable";
    try {
      const { affichage, programme, chargeur } = chemins(client, id);
      const present = lire(affichage);
      const inscrits = inscriptions.map(({ partage, element }) => partage.contient(lire(cheminDe(client, partage), partage.tailleMax) ?? "", element));
      const tableau = id === EQUIPES ? lire(fichierDuMod(client)) : null;
      if (present === null && tableau === null && !inscrits.includes(true)) return "absent";
      const aJour =
        !inscrits.includes(false) &&
        (id !== EQUIPES || estFichierDuMod(tableau)) &&
        sansReglages(present) === sansReglages(texte(id, "unbound")) &&
        (!python || (lire(programme) === texte(id, "py") && lire(chargeur) !== null));
      return aJour ? "installe" : "a-remettre";
    } catch {
      return "a-remettre";
    }
  }

  async function installer(installation, donnees, { sauvegarder, telecharger = telechargerListe, opacite = lireOpacite(donnees, id), taille = lireTaille(donnees, id), navires, garage }) {
    const client = dossierDuClient(installation);
    if (!client) return { ok: false, motif: "client-introuvable" };
    const { affichage, images, dossierPython, programme, chargeur } = chemins(client, id);
    const depot = fichierDeDonnees && path.join(dossierPython, fichierDeDonnees);
    let table = null;
    /** Images du Garage HD : `[{ nom, contenu }]`, octets en `latin1`. */
    let visuels = [];
    if (depot) {
      const fournir = { navires, garage }[fournisseur];
      const fourni = fournir ? await fournir() : null;
      table = typeof fourni === "string" ? fourni : (fourni?.table ?? null);
      visuels = (fourni?.images ?? []).filter(({ nom, contenu }) => IMAGE_NAVIRE.test(nom) && typeof contenu === "string");
      if (table === null && lire(depot) === null) return { ok: false, motif: "site-injoignable" };
    }
    // Tout est calcule avant la premiere ecriture : un refus ne laisse rien a moitie.
    const listes = [];
    for (const { partage, element } of inscriptions) {
      const liste = cheminDe(client, partage);
      const presente = lire(liste, partage.tailleMax);
      let depart = presente;
      if (depart === null) {
        const officielle = await telecharger(installation.version, undefined, partage);
        if (officielle === null) return { ok: false, motif: "liste-officielle-indisponible" };
        depart = partage.marquer(officielle);
      }
      const suivante = partage.ajouter(depart, element);
      if (suivante === null) return { ok: false, motif: "liste-inattendue" };
      if (presente !== suivante) listes.push({ liste, presente, suivante, copie: partage.copie, tailleMax: partage.tailleMax });
    }
    // Nos colonnes partent du tableau officiel de la version installee ; sans lui, celles deja posees restent.
    let tableau = null;
    if (id === EQUIPES) {
      const officiel = await telecharger(installation.version, undefined, TABLEAU_OFFICIEL);
      tableau = officiel === null ? null : composerFichierDuMod(officiel);
      if (tableau === null && !estFichierDuMod(lire(fichierDuMod(client)))) return { ok: false, motif: officiel === null ? "liste-officielle-indisponible" : "liste-inattendue" };
    }
    for (const { presente, copie } of listes) if (presente !== null) sauvegarder(donnees, presente, copie);
    if (id === EQUIPES) rendreAncienTableau(client, donnees, sauvegarder);
    // Les fichiers d'abord : la liste ne doit jamais nommer un affichage absent.
    ecrire(client, affichage, avecTaille(avecOpacite(texte(id, "unbound"), opacite), taille));
    if (tableau !== null) ecrire(client, fichierDuMod(client), tableau);
    if (python) {
      ecrire(client, programme, texte(id, "py"));
      if (id === "pr-joueurs") ecrire(client, path.join(dossierPython, FICHIER_PR), SANS_PR);
      // Le depot existe des la pose : l'application n'y ecrit ensuite que sur place.
      if (id === "degats-equipes") ecrire(client, path.join(dossierPython, FICHIER_DEGATS), SANS_DEGATS);
      // Les images avant la table : elle ne doit nommer que des images presentes.
      for (const { nom, contenu } of visuels) ecrire(client, path.join(images, nom), contenu);
      if (table !== null) ecrire(client, depot, table);
      if (lire(chargeur) === null) ecrire(client, chargeur, "");
    }
    for (const { liste, suivante, tailleMax } of listes) ecrire(client, liste, suivante, tailleMax);
    const choisis = { ...(reglable && { [cleOpacite(id)]: opacite }), ...(redimensionnable && { [cleTaille(id)]: taille, [TAILLE_CHOISIE]: true }) };
    if (Object.keys(choisis).length > 0) fs.writeFileSync(path.join(donnees, REGLAGES), JSON.stringify({ ...lireReglages(donnees), ...choisis }));
    return { ok: true };
  }

  async function retirer(installation, donnees, { sauvegarder }) {
    const client = dossierDuClient(installation);
    if (!client) return { ok: false, motif: "client-introuvable" };
    const { affichage, images, dossierPython, programme, chargeur } = chemins(client, id);
    // Les listes d'abord, pour la meme raison.
    for (const { partage, element } of inscriptions) {
      const liste = cheminDe(client, partage);
      const presente = lire(liste, partage.tailleMax);
      const rendue = presente === null ? null : partage.retirer(presente, element);
      if (rendue === presente) continue;
      if (estLOriginale(rendue, partage.marque)) {
        fs.rmSync(liste);
        let dossier = path.dirname(liste);
        while (dossier !== path.join(client, "res_mods") && effacerSiVide(dossier)) dossier = path.dirname(dossier);
      } else {
        sauvegarder(donnees, presente, partage.copie);
        ecrire(client, liste, rendue, partage.tailleMax);
      }
    }
    if (id === EQUIPES) {
      rendreAncienTableau(client, donnees, sauvegarder);
      fs.rmSync(fichierDuMod(client), { force: true });
      // `gui/unbound/mods`, puis `gui/unbound` : seulement s'ils sont vides.
      if (effacerSiVide(path.dirname(fichierDuMod(client)))) effacerSiVide(path.dirname(path.dirname(fichierDuMod(client))));
    }
    if (lire(affichage) !== null) fs.rmSync(affichage);
    if (fournisseur === "garage") effacerImages(images);
    if (effacerSiVide(path.dirname(affichage))) effacerSiVide(path.dirname(path.dirname(affichage)));
    if (python) {
      for (const nom of ["Main.py", "Main.pyc", ...A_EFFACER]) fs.rmSync(path.join(path.dirname(programme), nom), { force: true });
      const vide = effacerSiVide(dossierPython) && effacerSiVide(path.dirname(dossierPython));
      if (vide && lire(chargeur) === "") fs.rmSync(chargeur);
    }
    return { ok: true };
  }

  return {
    /** Celle des fichiers poses : recus (`mods-distants.js`), sinon livres. */
    get version() {
      return versionDe(id, version);
    },
    etat,
    installer,
    retirer,
    ...(reglable && { opacite: (donnees) => lireOpacite(donnees, id) }),
    ...(redimensionnable && { taille: (donnees) => lireTaille(donnees, id) }),
  };
}

/** Liste creee par nous, sans plus aucune entree ni changement : le jeu reprend la sienne. */
function estLOriginale(liste, motif) {
  // Marque posee avec la liste : empreinte de l'original.
  const marque = motif.exec(liste);
  return marque !== null && sha1(liste.replace(marque[0], "")) === marque[1];
}

/** Nos images seules : un fichier d'un autre nom reste, et le dossier avec lui. */
function effacerImages(dossier) {
  let noms;
  try {
    noms = fs.readdirSync(dossier);
  } catch {
    return;
  }
  for (const nom of noms) if (IMAGE_NAVIRE.test(nom)) fs.rmSync(path.join(dossier, nom), { force: true });
  effacerSiVide(dossier);
}

function effacerSiVide(dossier) {
  try {
    fs.rmdirSync(dossier);
    return true;
  } catch {
    return false; // Absent, ou pas vide : on le laisse.
  }
}

/** Versions livrees avec l'application, par mod. */
const VERSIONS_DE_BATAILLE = Object.fromEntries(Object.entries(MODS_BATAILLE).map(([id, { version }]) => [id, version]));
const modsDeBataille = () => Object.fromEntries(Object.keys(MODS_BATAILLE).map((id) => [id, creerMod(id)]));

module.exports = { HAUTEUR_GARAGE, PARTAGES, VERSIONS_DE_BATAILLE, ajouterAuPort, ajouterEntree, estUneOpacite, estUneTaille, modsDeBataille, placeDuPrincipal, source, telechargerListe };
