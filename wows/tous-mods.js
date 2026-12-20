// =====================================================================
// DRAFTELYX — World of Warships : retirer TOUS les mods, puis les remettre
// =====================================================================
//
// Demande du proprietaire, 16 decembre 2026 : retirer aussi les mods des
// autres, comme le pack d'Aslain. Ils vivent tous dans `bin\<build>\res_mods`.
//
// ⚠️ RIEN N'EST EFFACE. Le dossier entier est renomme a cote
// (`res_mods-draftelyx-<date>`), que le jeu ne lit pas, et un `res_mods` vide
// le remplace. Remettre, c'est le renommage inverse : les fichiers des autres
// ne sont ni lus, ni copies, ni modifies. Jeu ferme, vrais dossiers seulement.

const fs = require("node:fs");
const path = require("node:path");

const { dossierDuClient, estVraiDossier, lire } = require("./res-mods");

const RANGEMENT = /^res_mods-draftelyx-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-\d{3}Z$/;
const ENTREES_MAX = 5000;
/** Listes partagees : elles ne disent « autre mod » que sans notre entree. */
const PARTAGEES = new Set(["gui/crosshairs.xml", "gui/battle_elements.xml", "gui/unbound2/pc/carousel.unbound"]);
const A_NOUS = ["gui/unbound2/draftelyx/", ...["Resultats", "Navires", "PR", "Session", "Garage", "Degats"].map((nom) => `PnFMods/Draftelyx${nom}/`)];

function estAutre(dossier, relatif) {
  if (A_NOUS.some((debut) => relatif.startsWith(debut))) return false;
  const texte = () => lire(path.join(dossier, relatif)) ?? "";
  if (relatif === "PnFModsLoader.py") return texte() !== "";
  if (PARTAGEES.has(relatif)) return !texte().includes("Draftelyx");
  return true;
}

/** Y a-t-il un fichier qui n'est pas a nous ? S'arrete au premier ; le doute compte pour oui. */
function contientDAutresMods(dossier) {
  const aVoir = [""];
  let vues = 0;
  try {
    while (aVoir.length > 0) {
      const courant = aVoir.pop();
      for (const entree of fs.readdirSync(path.join(dossier, courant), { withFileTypes: true })) {
        const relatif = courant + entree.name;
        if (++vues > ENTREES_MAX) return true;
        if (entree.isDirectory()) aVoir.push(`${relatif}/`);
        else if (estAutre(dossier, relatif)) return true;
      }
    }
    return false;
  } catch (erreur) {
    return erreur?.code !== "ENOENT";
  }
}

const estVide = (dossier) => fs.readdirSync(dossier).length === 0;

/** Dernier rangement qui contient les mods des autres, ou `null`. */
function dernierRangement(client) {
  const noms = fs.readdirSync(client).filter((nom) => RANGEMENT.test(nom)).sort().reverse();
  const nom = noms.find((n) => estVraiDossier(path.join(client, n)) && contientDAutresMods(path.join(client, n)));
  if (!nom) return null;
  const [, jour, h, m, s] = RANGEMENT.exec(nom);
  return { chemin: path.join(client, nom), date: `${jour}T${h}:${m}:${s}Z` };
}

/** Met `res_mods` de cote ; vide, le dossier est seulement retire. */
function ranger(client, maintenant) {
  const resMods = path.join(client, "res_mods");
  if (!fs.existsSync(resMods)) return null;
  if (!estVraiDossier(resMods)) throw Object.assign(new Error("lien refuse"), { code: "LIEN" });
  if (estVide(resMods)) {
    fs.rmdirSync(resMods);
    return null;
  }
  const range = path.join(client, `res_mods-draftelyx-${maintenant.toISOString().replace(/[:.]/g, "-")}`);
  fs.renameSync(resMods, range);
  return range;
}

/** Remplace `res_mods` par ce que fait `poser` ; en cas d'echec, l'ancien revient. */
function remplacer(client, maintenant, poser) {
  const resMods = path.join(client, "res_mods");
  const range = ranger(client, maintenant);
  try {
    poser(resMods);
  } catch (erreur) {
    if (range) fs.renameSync(range, resMods);
    else fs.mkdirSync(resMods, { recursive: true });
    throw erreur;
  }
}

function toutRetirer(installation, maintenant = new Date()) {
  const client = dossierDuClient(installation);
  if (!client) return { ok: false, motif: "client-introuvable" };
  remplacer(client, maintenant, (resMods) => fs.mkdirSync(resMods));
  return { ok: true };
}

/** Remet le dernier rangement. Refuse s'il y a deja d'autres mods : on ne melange pas deux packs. */
function toutRemettre(installation, maintenant = new Date()) {
  const client = dossierDuClient(installation);
  if (!client) return { ok: false, motif: "client-introuvable" };
  const rangement = dernierRangement(client);
  if (!rangement) return { ok: false, motif: "rien-a-remettre" };
  if (contientDAutresMods(path.join(client, "res_mods"))) return { ok: false, motif: "autres-mods-presents" };
  remplacer(client, maintenant, (resMods) => fs.renameSync(rangement.chemin, resMods));
  return { ok: true };
}

/** Ce que la page peut savoir : oui ou non, et une date. Ni nom, ni chemin. */
function resumerTous(installations) {
  let autres = false;
  let ranges = null;
  for (const installation of installations) {
    const client = dossierDuClient(installation);
    if (!client) continue;
    autres ||= contientDAutresMods(path.join(client, "res_mods"));
    try {
      const date = dernierRangement(client)?.date ?? null;
      if (date && (!ranges || date > ranges)) ranges = date;
    } catch {
      continue;
    }
  }
  return { autres, ranges };
}

const ACTIONS_TOUS = { retirer: toutRetirer, remettre: toutRemettre };

module.exports = { ACTIONS_TOUS, contientDAutresMods, resumerTous, toutRemettre, toutRetirer };
