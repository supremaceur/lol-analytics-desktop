const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { agir, analyserProcessus, empreinte, estUnMod, paquets, resumerMods } = require("../mods");

const ferme = async () => false;
const ouvert = async () => true;
const muet = () => {};

/** Un faux dossier de paquets : deux mods, un triplet et un pak seul. */
function fauxPaquets() {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-paquets-"));
  const fichiers = {
    "zz_draftelyx_hud_P.pak": Buffer.from("faux pak du hud"),
    "zz_draftelyx_tyres_P.pak": Buffer.from("pak des pneus"),
    "zz_draftelyx_tyres_P.ucas": Buffer.from("donnees des pneus"),
    "zz_draftelyx_tyres_P.utoc": Buffer.from("table des pneus"),
  };
  for (const [nom, contenu] of Object.entries(fichiers)) fs.writeFileSync(path.join(dossier, nom), contenu);
  const paquet = (id, noms) => ({
    id,
    version: "1.0.0",
    fichiers: noms.map((nom) => ({ nom, octets: fichiers[nom].length, sha256: empreinte(fichiers[nom]) })),
  });
  fs.writeFileSync(
    path.join(dossier, "manifeste.json"),
    JSON.stringify({
      paquets: [
        paquet("hud", ["zz_draftelyx_hud_P.pak"]),
        paquet("tyres", ["zz_draftelyx_tyres_P.pak", "zz_draftelyx_tyres_P.ucas", "zz_draftelyx_tyres_P.utoc"]),
        // Entree d'un autre auteur : ignoree, jamais posee.
        { id: "intrus", version: "1.0.0", fichiers: [{ nom: "autre_mod.pak", octets: 4, sha256: empreinte(Buffer.from("boum")) }] },
      ],
    }),
  );
  return { dossier, fichiers };
}

/** Une fausse installation du jeu. */
function fausseInstallation() {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-jeu-"));
  const paks = path.join(racine, "F1Manager24", "Content", "Paks");
  fs.mkdirSync(paks, { recursive: true });
  return { installation: { racine, build: null }, paks };
}

test("paquets lit le manifeste et ignore les entrees hors de nos noms", () => {
  const { dossier } = fauxPaquets();
  const lus = paquets(dossier);
  assert.deepEqual(
    lus.map((p) => [p.id, p.fichiers.length]),
    [
      ["hud", 1],
      ["tyres", 3],
    ],
  );
  assert.equal(estUnMod("tyres", dossier), true);
  assert.equal(estUnMod("intrus", dossier), false);
  assert.equal(estUnMod("../hud", dossier), false);
});

test("installer pose les fichiers du paquet, retirer les supprime, et rien d'autre", async () => {
  const { dossier, fichiers } = fauxPaquets();
  const { installation, paks } = fausseInstallation();
  // Un fichier etranger dans Paks : il doit survivre a tout.
  fs.writeFileSync(path.join(paks, "pakchunk0-Windows.pak"), "au jeu");

  const pose = await agir({ id: "tyres", action: "installer", installations: [installation], journal: muet, ouvert: ferme, dossierPaquets: dossier });
  assert.deepEqual(pose, { ok: true, version: "1.0.0" });
  for (const nom of ["zz_draftelyx_tyres_P.pak", "zz_draftelyx_tyres_P.ucas", "zz_draftelyx_tyres_P.utoc"]) {
    assert.deepEqual(fs.readFileSync(path.join(paks, nom)), fichiers[nom]);
  }
  assert.deepEqual(
    resumerMods([installation], dossier).map((p) => [p.id, p.etat]),
    [
      ["hud", "absent"],
      ["tyres", "installe"],
    ],
  );

  // Un fichier abime sur place : l'etat le dit, reinstaller repare.
  fs.writeFileSync(path.join(paks, "zz_draftelyx_tyres_P.ucas"), "abime");
  assert.equal(resumerMods([installation], dossier).find((p) => p.id === "tyres").etat, "a-reparer");
  await agir({ id: "tyres", action: "installer", installations: [installation], journal: muet, ouvert: ferme, dossierPaquets: dossier });
  assert.equal(resumerMods([installation], dossier).find((p) => p.id === "tyres").etat, "installe");

  const retrait = await agir({ id: "tyres", action: "retirer", installations: [installation], journal: muet, ouvert: ferme, dossierPaquets: dossier });
  assert.deepEqual(retrait, { ok: true, version: "1.0.0" });
  assert.deepEqual(fs.readdirSync(paks), ["pakchunk0-Windows.pak"]);
});

test("les refus : jeu ouvert, mod inconnu, mod absent, installation absente", async () => {
  const { dossier } = fauxPaquets();
  const { installation } = fausseInstallation();
  assert.deepEqual(
    await agir({ id: "tyres", action: "installer", installations: [installation], journal: muet, ouvert, dossierPaquets: dossier }),
    { ok: false, motif: "jeu-ouvert" },
  );
  assert.deepEqual(
    await agir({ id: "inconnu", action: "installer", installations: [installation], journal: muet, ouvert: ferme, dossierPaquets: dossier }),
    { ok: false, motif: "paquet-inconnu" },
  );
  assert.deepEqual(
    await agir({ id: "hud", action: "retirer", installations: [installation], journal: muet, ouvert: ferme, dossierPaquets: dossier }),
    { ok: false, motif: "mod-absent" },
  );
  assert.deepEqual(
    await agir({ id: "hud", action: "installer", installations: [], journal: muet, ouvert: ferme, dossierPaquets: dossier }),
    { ok: false, motif: "client-introuvable" },
  );
  const sansPaks = { racine: fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-nu-")), build: null };
  assert.deepEqual(
    await agir({ id: "hud", action: "installer", installations: [sansPaks], journal: muet, ouvert: ferme, dossierPaquets: dossier }),
    { ok: false, motif: "dossier-paks-absent" },
  );
});

test("un paquet embarque abime n'est jamais pose, une ecriture trahie non plus", async () => {
  const { dossier } = fauxPaquets();
  const { installation, paks } = fausseInstallation();
  fs.writeFileSync(path.join(dossier, "zz_draftelyx_hud_P.pak"), "contenu remplace");
  assert.deepEqual(
    await agir({ id: "hud", action: "installer", installations: [installation], journal: muet, ouvert: ferme, dossierPaquets: dossier }),
    { ok: false, motif: "paquet-corrompu" },
  );
  assert.deepEqual(fs.readdirSync(paks), []);

  // Le disque ecrit autre chose que demande : rien ne reste, meme pas le temporaire.
  const second = fauxPaquets();
  const trahison = (chemin) => fs.writeFileSync(chemin, "autre chose");
  assert.deepEqual(
    await agir({ id: "hud", action: "installer", installations: [installation], journal: muet, ouvert: ferme, dossierPaquets: second.dossier, ecrire: trahison }),
    { ok: false, motif: "ecriture-incomplete" },
  );
  assert.deepEqual(fs.readdirSync(paks), []);
});

test("analyserProcessus reconnait le jeu dans la sortie CSV de tasklist", () => {
  assert.equal(analyserProcessus('"F1Manager24.exe","1234","Console","1","2 000 000 Ko"\r\n').length, 1);
  assert.equal(analyserProcessus("INFO: aucune tache ne correspond.\r\n").length, 0);
  assert.equal(analyserProcessus("").length, 0);
});
