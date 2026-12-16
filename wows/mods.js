// =====================================================================
// DRAFTELYX — World of Warships : poser et retirer notre reticule
// =====================================================================
//
// ⚠️ SEUL fichier de `wows/` qui ecrit dans le dossier du jeu, a la
// demande du proprietaire (16 decembre 2026), dans cette limite :
//   - `bin\<build>\res_mods\gui\unbound2\draftelyx\reglette.unbound`, a nous ;
//   - `bin\<build>\res_mods\gui\crosshairs.xml`, la liste des reticules :
//     UNE entree ajoutee ou retiree, celles des autres mods intactes.
//
// `res_mods` est le dossier que le jeu reserve aux mods : aucun fichier
// d'origine n'est touche. Il change a chaque mise a jour du jeu ; le mod
// est alors a remettre.
//
// Garde-fous : jeu ferme, vrais dossiers et pas des liens, ecriture par
// renommage, copie de la liste avant changement, relecture apres.

const fs = require("node:fs");
const path = require("node:path");

const { DELAI_TASKLIST_MS, TASKLIST, executer } = require("../wot/agent");
const { ARGUMENTS_TASKLIST, analyserProcessus } = require("./agent");

const ID = "reglette";
const VERSION = "0.1.0";
const SOURCE = path.join(__dirname, "mod", "reglette.unbound");
const DOSSIER_SAUVEGARDES = "wows-mods-sauvegardes";
const SAUVEGARDES_MAX = 10;
const TAILLE_MAX_LISTE = 1024 * 1024;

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

/** Dossier `bin\<build>` du client installe, ou `null`. Le build est le dernier nombre de la version. */
function dossierDuClient({ racine, version }) {
  const build = /\.(\d{6,12})$/.exec(version)?.[1];
  if (!build) return null;
  const dossier = path.join(racine, "bin", build);
  return estVraiDossier(path.join(racine, "bin")) && estVraiDossier(dossier) ? dossier : null;
}

function estVraiDossier(chemin) {
  try {
    const infos = fs.lstatSync(chemin);
    return infos.isDirectory() && !infos.isSymbolicLink();
  } catch {
    return false;
  }
}

function chemins(client) {
  const gui = path.join(client, "res_mods", "gui");
  return {
    liste: path.join(gui, "crosshairs.xml"),
    notre: path.join(gui, "unbound2", "draftelyx", "reglette.unbound"),
  };
}

/** Octets gardes tels quels (`latin1`) : la liste d'un autre mod ressort identique. */
function lire(chemin) {
  try {
    const infos = fs.lstatSync(chemin);
    if (!infos.isFile() || infos.size > TAILLE_MAX_LISTE) throw Object.assign(new Error("fichier inattendu"), { code: "INATTENDU" });
    return fs.readFileSync(chemin, "latin1");
  } catch (erreur) {
    if (erreur?.code === "ENOENT") return null;
    throw erreur;
  }
}

/** Cree chaque dossier manquant, et refuse de traverser un lien. */
function preparerDossier(base, dossier) {
  let courant = base;
  for (const morceau of path.relative(base, dossier).split(path.sep)) {
    courant = path.join(courant, morceau);
    if (!fs.existsSync(courant)) fs.mkdirSync(courant);
    if (!estVraiDossier(courant)) throw Object.assign(new Error("lien refuse"), { code: "LIEN" });
  }
}

function ecrire(client, chemin, contenu) {
  preparerDossier(client, path.dirname(chemin));
  const temporaire = `${chemin}.draftelyx.tmp`;
  try {
    fs.writeFileSync(temporaire, contenu, "latin1");
    fs.renameSync(temporaire, chemin);
  } finally {
    fs.rmSync(temporaire, { force: true });
  }
  if (lire(chemin) !== contenu) throw Object.assign(new Error("relecture differente"), { code: "RELECTURE" });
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
    return inscrit && fichier === fs.readFileSync(SOURCE, "latin1") ? "installe" : "a-remettre";
  } catch {
    return "a-remettre";
  }
}

function sauvegarder(donnees, liste, maintenant) {
  const dossier = path.join(donnees, DOSSIER_SAUVEGARDES);
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, `crosshairs-${maintenant.toISOString().replace(/[:.]/g, "-")}.xml`), liste, "latin1");
  const copies = fs.readdirSync(dossier).filter((nom) => /^crosshairs-.*\.xml$/.test(nom)).sort();
  for (const nom of copies.slice(0, -SAUVEGARDES_MAX)) fs.rmSync(path.join(dossier, nom), { force: true });
}

function installer(installation, donnees, maintenant = new Date()) {
  const client = dossierDuClient(installation);
  if (!client) return { ok: false, motif: "client-introuvable" };
  const { liste, notre } = chemins(client);
  const presente = lire(liste);
  const suivante = ajouterEntree(presente ?? listeDOrigine());
  if (suivante === null) return { ok: false, motif: "liste-inattendue" };
  if (presente !== null && presente !== suivante) sauvegarder(donnees, presente, maintenant);
  // Le reticule d'abord : la liste ne doit jamais nommer un fichier absent.
  ecrire(client, notre, fs.readFileSync(SOURCE, "latin1"));
  if (presente !== suivante) ecrire(client, liste, suivante);
  return { ok: true };
}

function retirer(installation, donnees, maintenant = new Date()) {
  const client = dossierDuClient(installation);
  if (!client) return { ok: false, motif: "client-introuvable" };
  const { liste, notre } = chemins(client);
  const presente = lire(liste);
  if (presente !== null && contientEntree(presente)) {
    if (presente === ajouterEntree(listeDOrigine())) {
      // Liste que nous avions creee : le jeu reprend la sienne.
      fs.rmSync(liste);
    } else {
      sauvegarder(donnees, presente, maintenant);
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

/** Applique une action a toutes les installations trouvees. */
async function agir({ action, installations, donnees, journal, ouvert = jeuOuvert }) {
  if (installations.length === 0) return { ok: false, motif: "client-introuvable" };
  if (await ouvert()) return { ok: false, motif: "jeu-ouvert" };
  const faire = action === "installer" ? installer : retirer;
  for (const installation of installations) {
    let resultat;
    try {
      resultat = faire(installation, donnees);
    } catch (erreur) {
      journal(`wows: mod, ${action} impossible (${erreur?.code || "erreur"})`);
      resultat = { ok: false, motif: "ecriture-impossible" };
    }
    if (!resultat.ok) return resultat;
  }
  journal(`wows: mod ${ID} ${VERSION}, ${action}`);
  return { ok: true };
}

const resumerMods = (installations) => ({ id: ID, version: VERSION, etats: installations.map(etatDuMod) });

module.exports = { ID, SOURCE, VERSION, agir, ajouterEntree, etatDuMod, installer, listeDOrigine, resumerMods, retirer, retirerEntree };
