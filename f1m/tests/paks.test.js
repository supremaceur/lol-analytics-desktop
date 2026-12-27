// Tests de l'analyse du dossier Content\Paks : inventaire (vanilla /
// Draftelyx / tiers), chevauchements, quarantaine reversible et
// protections (vanilla et Draftelyx intouchables, refus jeu ouvert).

const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { DOSSIER_PAKS } = require("../installation");
const { analyserPaks, bougerPak } = require("../paks");

/** Une fausse installation du jeu avec un dossier Paks garni. */
function fausseInstallation(noms) {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "f1m-paks-"));
  const paks = path.join(racine, DOSSIER_PAKS);
  fs.mkdirSync(paks, { recursive: true });
  for (const nom of noms) fs.writeFileSync(path.join(paks, nom), `contenu de ${nom}`);
  return { racine, paks, quarantaine: path.join(racine, "quarantaine") };
}

const GARNITURE = [
  "pakchunk0-Windows.pak",
  "pakchunk0-Windows.ucas",
  "global.utoc",
  "zz_draftelyx_tyres_P.pak",
  "zz_draftelyx_tyres_P.ucas",
  "zz_draftelyx_tyres_P.utoc",
  "!Ferrari2026 Livery_P.pak",
  "!Ferrari2026 Livery_P.ucas",
  "!Ferrari2026 Livery_P.utoc",
  "2026 Tyres by Little0nion_P.pak",
  "LiteDatabase_P.pak",
  "notes.txt",
];

test("analyserPaks separe vanilla, Draftelyx et tiers, et signale les chevauchements", () => {
  const { racine, quarantaine } = fausseInstallation(GARNITURE);
  const analyse = analyserPaks({ installations: [{ racine }], dossierQuarantaine: quarantaine });
  assert.strictEqual(analyse.ok, true);
  assert.strictEqual(analyse.vanilla, 3);
  assert.deepStrictEqual(analyse.autresFichiers, ["notes.txt"]);
  assert.deepStrictEqual(analyse.retires, []);

  const parNom = new Map(analyse.mods.map((m) => [m.nom, m]));
  assert.strictEqual(parNom.size, 4);
  assert.strictEqual(analyse.mods[0].nom, "zz_draftelyx_tyres_P", "les mods Draftelyx d'abord");
  assert.strictEqual(parNom.get("zz_draftelyx_tyres_P").origine, "draftelyx");
  assert.strictEqual(parNom.get("zz_draftelyx_tyres_P").categorie, "pneus");

  const livree = parNom.get("!Ferrari2026 Livery_P");
  assert.strictEqual(livree.origine, "autre");
  assert.strictEqual(livree.categorie, "livrees");
  assert.strictEqual(livree.fichiers, 3);
  assert.deepStrictEqual(livree.avertissements, []);

  // Le mod pneus tiers chevauche le mod Draftelyx tyres present.
  assert.deepStrictEqual(parNom.get("2026 Tyres by Little0nion_P").avertissements, [
    "chevauche:zz_draftelyx_tyres_P",
  ]);
  // Une base de donnees tierce est toujours signalee.
  assert.deepStrictEqual(parNom.get("LiteDatabase_P").avertissements, ["base-de-donnees"]);
});

test("bougerPak met en quarantaine puis restaure, sans toucher au reste", async () => {
  const { racine, paks, quarantaine } = fausseInstallation(GARNITURE);
  const commun = { installations: [{ racine }], dossierQuarantaine: quarantaine, ouvert: async () => false };

  const retrait = await bougerPak({ action: "retirer", nom: "!Ferrari2026 Livery_P", ...commun });
  assert.strictEqual(retrait.ok, true);
  assert.strictEqual(retrait.deplaces.length, 3);
  assert.strictEqual(fs.existsSync(path.join(paks, "!Ferrari2026 Livery_P.pak")), false);
  assert.strictEqual(
    fs.readFileSync(path.join(quarantaine, "!Ferrari2026 Livery_P.ucas"), "utf8"),
    "contenu de !Ferrari2026 Livery_P.ucas",
  );
  assert.strictEqual(fs.existsSync(path.join(paks, "zz_draftelyx_tyres_P.pak")), true);

  const analyse = analyserPaks({ installations: [{ racine }], dossierQuarantaine: quarantaine });
  assert.deepStrictEqual(analyse.retires, ["!Ferrari2026 Livery_P"]);

  const retour = await bougerPak({ action: "restaurer", nom: "!Ferrari2026 Livery_P", ...commun });
  assert.strictEqual(retour.ok, true);
  assert.strictEqual(fs.existsSync(path.join(paks, "!Ferrari2026 Livery_P.utoc")), true);
  assert.deepStrictEqual(
    analyserPaks({ installations: [{ racine }], dossierQuarantaine: quarantaine }).retires,
    [],
  );
});

test("bougerPak protege vanilla et Draftelyx, refuse jeu ouvert et cible inconnue", async () => {
  const { racine, paks, quarantaine } = fausseInstallation(GARNITURE);
  const commun = { installations: [{ racine }], dossierQuarantaine: quarantaine, ouvert: async () => false };

  assert.deepStrictEqual(await bougerPak({ action: "retirer", nom: "pakchunk0-Windows", ...commun }), {
    ok: false,
    motif: "protege",
  });
  assert.deepStrictEqual(await bougerPak({ action: "retirer", nom: "zz_draftelyx_tyres_P", ...commun }), {
    ok: false,
    motif: "protege",
  });
  assert.deepStrictEqual(await bougerPak({ action: "retirer", nom: "..\\global", ...commun }), {
    ok: false,
    motif: "nom-invalide",
  });
  assert.deepStrictEqual(await bougerPak({ action: "retirer", nom: "fantome_P", ...commun }), {
    ok: false,
    motif: "cible-inconnue",
  });
  const ouvert = await bougerPak({ ...commun, action: "retirer", nom: "LiteDatabase_P", ouvert: async () => true });
  assert.deepStrictEqual(ouvert, { ok: false, motif: "jeu-ouvert" });
  assert.strictEqual(fs.existsSync(path.join(paks, "LiteDatabase_P.pak")), true, "rien n'a bouge");
});
