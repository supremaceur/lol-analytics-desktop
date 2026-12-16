const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { agir, agirSurTous } = require("../mods");
const { brancherWows } = require("../pont");
const { contientDAutresMods, resumerTous } = require("../tous-mods");

const BUILD = "13699633";

function banc() {
  const racine = dossierTemporaire("dfx-wows-tous-");
  const client = path.join(racine, "bin", BUILD);
  const resMods = path.join(client, "res_mods");
  fs.mkdirSync(resMods, { recursive: true });
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const donnees = dossierTemporaire("dfx-wows-tous-donnees-");
  const commun = { installations: [installation], journal: () => {}, ouvert: async () => false };
  return {
    client, resMods, installation, donnees,
    poserPack: (nom = "Aslain") => {
      const fichier = path.join(resMods, "PnFMods", nom, "Main.py");
      fs.mkdirSync(path.dirname(fichier), { recursive: true });
      fs.writeFileSync(fichier, nom);
      fs.writeFileSync(path.join(resMods, "PnFModsLoader.py"), "# pack");
    },
    tous: (action, plus = {}) => agirSurTous({ action, ...commun, ...plus }),
    notre: () => agir({ id: "reglette", action: "installer", donnees, ...commun }),
    resume: () => resumerTous([installation]),
    ranges: () => fs.readdirSync(client).filter((n) => n.startsWith("res_mods-")),
  };
}

/** Chemins et contenus d'un dossier. */
const photo = (dossier) =>
  fs.readdirSync(dossier, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath ?? e.path, e.name))
    .map((f) => [path.relative(dossier, f), fs.readFileSync(f, "latin1")])
    .sort();

test("retire tout, puis remet tout a l'identique", async () => {
  const b = banc();
  b.poserPack();
  await b.notre();
  const avant = photo(b.resMods);
  assert.deepEqual(b.resume(), { autres: true, ranges: null });
  assert.deepEqual(await b.tous("retirer"), { ok: true });
  assert.deepEqual(fs.readdirSync(b.resMods), []);
  const { autres, ranges } = b.resume();
  assert.equal(autres, false);
  assert.ok(Math.abs(Date.parse(ranges) - Date.now()) < 5000);
  assert.deepEqual(await b.tous("remettre"), { ok: true });
  assert.deepEqual(photo(b.resMods), avant);
  assert.deepEqual(b.ranges(), []);
});

test("nos mods reposes entre-temps sont ranges, jamais effaces ni melanges", async () => {
  const b = banc();
  b.poserPack();
  await b.tous("retirer");
  await b.notre();
  assert.deepEqual(await b.tous("remettre"), { ok: true });
  assert.equal(photo(b.resMods).length, 2);
  assert.equal(b.ranges().length, 1);
  // Ce rangement-la n'a que nos mods : rien a proposer.
  assert.equal(b.resume().ranges, null);
});

test("un autre pack pose entre-temps : on ne melange pas, rien ne bouge", async () => {
  const b = banc();
  b.poserPack();
  await b.tous("retirer");
  b.poserPack("Autre");
  const avant = photo(b.client);
  assert.deepEqual(await b.tous("remettre"), { ok: false, motif: "autres-mods-presents" });
  assert.deepEqual(photo(b.client), avant);
});

test("rien a remettre, jeu ouvert, client absent, lien : rien ne bouge", async (t) => {
  const b = banc();
  assert.deepEqual(await b.tous("remettre"), { ok: false, motif: "rien-a-remettre" });
  b.poserPack();
  const avant = photo(b.client);
  assert.deepEqual(await b.tous("retirer", { ouvert: async () => true }), { ok: false, motif: "jeu-ouvert" });
  assert.deepEqual(await b.tous("retirer", { installations: [] }), { ok: false, motif: "client-introuvable" });
  assert.deepEqual(photo(b.client), avant);
  const ailleurs = dossierTemporaire("dfx-ailleurs-");
  fs.writeFileSync(path.join(ailleurs, "a"), "a");
  fs.rmSync(b.resMods, { recursive: true });
  try {
    fs.symlinkSync(ailleurs, b.resMods, "junction");
  } catch {
    return t.skip("liens indisponibles");
  }
  assert.deepEqual(await b.tous("retirer"), { ok: false, motif: "ecriture-impossible" });
  assert.deepEqual(fs.readdirSync(ailleurs), ["a"]);
});

test("un dossier impossible a remettre : le precedent revient", async () => {
  const b = banc();
  b.poserPack();
  await b.tous("retirer");
  await b.notre();
  const avant = photo(b.resMods);
  const vrai = fs.renameSync;
  let appels = 0;
  fs.renameSync = (...a) => {
    if (++appels === 2) throw Object.assign(new Error("occupe"), { code: "EPERM" });
    return vrai(...a);
  };
  try {
    assert.deepEqual(await b.tous("remettre"), { ok: false, motif: "ecriture-impossible" });
  } finally {
    fs.renameSync = vrai;
  }
  assert.deepEqual(photo(b.resMods), avant);
  assert.equal(b.ranges().length, 1);
});

test("nos seuls fichiers ne comptent pas pour un autre mod", async () => {
  const b = banc();
  assert.equal(contientDAutresMods(b.resMods), false);
  await b.notre();
  assert.equal(contientDAutresMods(b.resMods), false);
  fs.writeFileSync(path.join(b.resMods, "gui", "crosshairs.xml"), "<crosshairs/>");
  assert.equal(contientDAutresMods(b.resMods), true);
});

test("pont : seul le site, action connue, ni nom ni chemin rendu", async (t) => {
  const b = banc();
  b.poserPack();
  const appels = new Map();
  const pont = brancherWows({
    app: { getPath: () => b.donnees, isPackaged: true },
    ipcMain: { handle: (nom, f) => appels.set(nom, f) },
    journal: () => {},
    fenetre: () => null,
    estHoteAutorise: (hote) => hote === "draftelyx.fr",
    installations: () => [b.installation],
    jeuOuvert: async () => false,
  });
  t.after(() => pont.arreter());
  const demander = (action, url = "https://draftelyx.fr/") => appels.get("rift:wows-tous-les-mods")({ senderFrame: { url } }, action);
  assert.deepEqual(await demander("retirer", "https://exemple.invalid/"), { ok: false, motif: "origine-refusee" });
  for (const action of [null, "effacer", "constructor", {}]) assert.deepEqual(await demander(action), { ok: false, motif: "valeur-invalide" });
  const reponse = await demander("retirer");
  assert.equal(reponse.ok, true);
  assert.equal(reponse.instantane.tousLesMods.autres, false);
  assert.doesNotMatch(JSON.stringify(reponse), /Aslain|res_mods/);
});
