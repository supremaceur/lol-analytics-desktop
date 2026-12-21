// =====================================================================
// DRAFTELYX — World of Warships : poser et retirer nos mods
// =====================================================================
//
// ⚠️ Avec `mod-resultats.js` et `mod-bataille.js`, SEULS fichiers de `wows/` qui ecrivent dans
// le dossier du jeu, a la demande du proprietaire (16 decembre 2026). Ici,
// le reticule, dans cette limite :
//   - `bin\<build>\res_mods\gui\unbound2\draftelyx\reglette.unbound`, a nous ;
//   - `bin\<build>\res_mods\gui\crosshairs.xml`, la liste des reticules :
//     UNE entree ajoutee ou retiree, celles des autres mods intactes.
//
// Garde-fous : ceux de `res-mods.js`, jeu ferme, copie de la liste avant
// changement.

const fs = require("node:fs");
const path = require("node:path");

const { DELAI_TASKLIST_MS, TASKLIST, executer } = require("../wot/agent");
const { ARGUMENTS_TASKLIST, analyserProcessus } = require("./agent");
const { VERSIONS_DE_BATAILLE, estUneOpacite, estUneTaille, modsDeBataille } = require("./mod-bataille");
const { texte, versionDe } = require("./mods-distants");
const resultats = require("./mod-resultats");
const { dossierDuClient, ecrire, lire } = require("./res-mods");
const { ACTIONS_TOUS } = require("./tous-mods");

const ID = "reglette";
const VERSION = "0.2.2";
const SOURCE = path.join(__dirname, "mod", "reglette.unbound");
const DOSSIER_SAUVEGARDES = "wows-mods-sauvegardes";
const SAUVEGARDES_MAX = 10;

const ENTREE = `
		<crosshair name="Draftelyx" renderer="DraftelyxReglette">
			<textures>
				<texture>../crosshairs/dynamic_01.png</texture>
			</textures>
		</crosshair>`;
const NOTRE_ENTREE = /\s*<crosshair\b[^>]*\brenderer="DraftelyxReglette"[^>]*>[\s\S]*?<\/crosshair>/g;
const COMMENTAIRE = /<!--[\s\S]*?-->/g;

/** Nombre de reticules fixes du jeu 15.11. */
const FIXES = 14;

/** La liste d'origine du jeu 15.11, quand aucun autre mod n'en a pose une. */
function listeDOrigine() {
  const reticule = (nom, image, rendu) =>
    `\t\t<crosshair name="${nom}"${rendu ? ` renderer="${rendu}"` : ""}>\n\t\t\t<textures>\n` +
    `\t\t\t\t<texture>../crosshairs/${image}.png</texture>\n\t\t\t</textures>\n\t\t</crosshair>`;
  const fixes = Array.from({ length: FIXES }, (_, i) =>
    reticule(`IDS_STATIC_CROSSHAIR_${i}`, `static_${String(i + 1).padStart(2, "0")}`)
  );
  const rendu = "DynamicBinocularCrosshairRenderer_01";
  return [
    "<crosshairs>",
    "\t<static>",
    ...fixes,
    "\t</static>",
    "\t<dynamic>",
    reticule("IDS_DYNAMIC_CROSSHAIR_0", "dynamic_01", rendu),
    "\t</dynamic>",
    "\t<custom>",
    reticule("IDS_CUSTOM_CROSSHAIR_0", "dynamic_01", `${rendu}_Dark`),
    "\t</custom>",
    "</crosshairs>",
    "",
  ].join("\n");
}

/** @returns {string | null} la liste avec notre entree, en dernier des dynamiques ; `null` si elle n'a pas la forme attendue */
function ajouterEntree(liste) {
  const nue = retirerEntree(liste);
  // Un `</dynamic>` cite dans un commentaire ne compte pas.
  const visible = nue.replace(COMMENTAIRE, (c) => " ".repeat(c.length));
  const fin = visible.indexOf("</dynamic>");
  if (fin < 0 || visible.indexOf("</dynamic>", fin + 1) >= 0 || !/<dynamic>/.test(visible.slice(0, fin))) return null;
  const avant = nue.slice(0, fin).trimEnd();
  return `${avant}${ENTREE}\n\t${nue.slice(fin)}`;
}

const retirerEntree = (liste) => liste.replace(NOTRE_ENTREE, "");
const contientEntree = (liste) => liste.replace(COMMENTAIRE, "").search(NOTRE_ENTREE) >= 0;

function chemins(client) {
  const gui = path.join(client, "res_mods", "gui");
  return {
    liste: path.join(gui, "crosshairs.xml"),
    notre: path.join(gui, "unbound2", "draftelyx", "reglette.unbound"),
  };
}

/** @returns {"absent" | "installe" | "a-remettre" | "client-introuvable"} */
function etatDuMod(installation) {
  const client = dossierDuClient(installation);
  if (!client) return "client-introuvable";
  try {
    const { liste, notre } = chemins(client);
    const fichier = lire(notre);
    const inscrit = contientEntree(lire(liste) ?? "");
    if (fichier === null && !inscrit) return "absent";
    return inscrit && fichier === texte(ID, "unbound") ? "installe" : "a-remettre";
  } catch {
    return "a-remettre";
  }
}

/** Copie d'une liste partagee avant de la changer ; les plus anciennes sont effacees. */
function sauvegarder(donnees, liste, nom = "crosshairs", maintenant = new Date()) {
  const dossier = path.join(donnees, DOSSIER_SAUVEGARDES);
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, `${nom}-${maintenant.toISOString().replace(/[:.]/g, "-")}.xml`), liste, "latin1");
  const copies = fs.readdirSync(dossier).filter((f) => f.startsWith(`${nom}-`) && f.endsWith(".xml")).sort();
  for (const ancienne of copies.slice(0, -SAUVEGARDES_MAX)) fs.rmSync(path.join(dossier, ancienne), { force: true });
}

function installer(installation, donnees) {
  const client = dossierDuClient(installation);
  if (!client) return { ok: false, motif: "client-introuvable" };
  const { liste, notre } = chemins(client);
  const presente = lire(liste);
  const suivante = ajouterEntree(presente ?? listeDOrigine());
  if (suivante === null) return { ok: false, motif: "liste-inattendue" };
  if (presente !== null && presente !== suivante) sauvegarder(donnees, presente);
  // Le reticule d'abord : la liste ne doit jamais nommer un fichier absent.
  ecrire(client, notre, texte(ID, "unbound"));
  if (presente !== suivante) ecrire(client, liste, suivante);
  return { ok: true };
}

function retirer(installation, donnees) {
  const client = dossierDuClient(installation);
  if (!client) return { ok: false, motif: "client-introuvable" };
  const { liste, notre } = chemins(client);
  const presente = lire(liste);
  if (presente !== null && contientEntree(presente)) {
    if (presente === ajouterEntree(listeDOrigine())) {
      // Liste que nous avions creee : le jeu reprend la sienne.
      fs.rmSync(liste);
    } else {
      sauvegarder(donnees, presente);
      ecrire(client, liste, retirerEntree(presente));
    }
  }
  if (lire(notre) !== null) fs.rmSync(notre);
  try {
    fs.rmdirSync(path.dirname(notre));
  } catch {
    // Absent, ou pas vide : on le laisse.
  }
  return { ok: true };
}

/** Le jeu ou son lanceur tourne-t-il ? Le doute compte pour oui. */
async function jeuOuvert() {
  try {
    return analyserProcessus(await executer(TASKLIST, ARGUMENTS_TASKLIST, DELAI_TASKLIST_MS)).length > 0;
  } catch {
    return true;
  }
}

/** Versions livrees avec l'application ; `version` rend celle des fichiers poses (`mods-distants.js`). */
const VERSIONS_EMBARQUEES = { [ID]: VERSION, [resultats.ID]: resultats.VERSION, ...VERSIONS_DE_BATAILLE };
const MODS = {
  [ID]: {
    get version() {
      return versionDe(ID, VERSION);
    },
    etat: etatDuMod,
    installer,
    retirer,
  },
  [resultats.ID]: {
    get version() {
      return versionDe(resultats.ID, resultats.VERSION);
    },
    etat: resultats.etat,
    installer: resultats.installer,
    retirer: resultats.retirer,
  },
  ...modsDeBataille(),
};
const estUnMod = (id) => typeof id === "string" && Object.hasOwn(MODS, id);

/** Applique une action a toutes les installations trouvees. */
async function agir({ id, action, installations, donnees, journal, ouvert = jeuOuvert, telecharger, opacite, taille, navires, garage }) {
  if (installations.length === 0) return { ok: false, motif: "client-introuvable" };
  if (await ouvert()) return { ok: false, motif: "jeu-ouvert" };
  const faire = MODS[id][action];
  for (const installation of installations) {
    let resultat;
    try {
      resultat = await faire(installation, donnees, { sauvegarder, telecharger, opacite, taille, navires, garage });
    } catch (erreur) {
      journal(`wows: mod ${id}, ${action} impossible (${erreur?.code || "erreur"})`);
      resultat = { ok: false, motif: "ecriture-impossible" };
    }
    if (!resultat.ok) return resultat;
  }
  journal(`wows: mod ${id} ${MODS[id].version}, ${action}`);
  return { ok: true };
}

/**
 * Retire ou remet tous les mods, ceux des autres compris (`tous-mods.js`).
 * Plusieurs clients : remettre ne concerne que ceux qui ont un rangement.
 */
async function agirSurTous({ action, installations, journal, ouvert = jeuOuvert }) {
  if (installations.length === 0) return { ok: false, motif: "client-introuvable" };
  if (await ouvert()) return { ok: false, motif: "jeu-ouvert" };
  let faits = 0;
  for (const installation of installations) {
    let resultat;
    try {
      resultat = ACTIONS_TOUS[action](installation);
    } catch (erreur) {
      journal(`wows: tous les mods, ${action} impossible (${erreur?.code || "erreur"})`);
      resultat = { ok: false, motif: "ecriture-impossible" };
    }
    if (resultat.ok) faits += 1;
    else if (resultat.motif !== "rien-a-remettre") return resultat;
  }
  journal(`wows: tous les mods, ${action}`);
  return faits > 0 ? { ok: true } : { ok: false, motif: "rien-a-remettre" };
}

/** `opacite` et `taille` : seulement pour un mod qui se regle. */
const resumerMods = (installations, donnees) =>
  Object.entries(MODS).map(([id, { etat, opacite, taille }]) => ({
    id,
    version: MODS[id].version,
    etats: installations.map(etat),
    ...(opacite && { opacite: opacite(donnees) }),
    ...(taille && { taille: taille(donnees) }),
  }));

module.exports = { ID, SOURCE, VERSION, VERSIONS_EMBARQUEES, agir, agirSurTous, ajouterEntree, estUnMod, estUneOpacite, estUneTaille, etatDuMod, installer, listeDOrigine, resumerMods, retirer, retirerEntree };
