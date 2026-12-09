const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { TAILLE_MAX_OCTETS, lireJson, lireJsonDetaille } = require("../fichier-json");
const { argumentsLectureChemins } = require("../processus");
const { REGLAGES_PAR_DEFAUT, creerLecteurReglages, ecrireReglages, normaliserReglages } = require("../reglages");

function dossierTemporaire(t) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "dfx-lecteur-"));
  t.after(() => fs.rmSync(dossier, { recursive: true, force: true }));
  return dossier;
}

test("un fichier absent n'est pas un fichier illisible", (t) => {
  const dossier = dossierTemporaire(t);
  const abime = path.join(dossier, "abime.json");
  const enorme = path.join(dossier, "enorme.json");
  const bon = path.join(dossier, "bon.json");
  fs.writeFileSync(abime, '{"surveillance": tr');
  fs.writeFileSync(enorme, "x".repeat(TAILLE_MAX_OCTETS + 1));
  fs.writeFileSync(bon, '{"a":1}');

  assert.deepEqual(lireJsonDetaille(path.join(dossier, "absent.json")), { etat: "absent" });
  assert.deepEqual(lireJsonDetaille(abime), { etat: "illisible" });
  assert.deepEqual(lireJsonDetaille(enorme), { etat: "illisible" });
  assert.deepEqual(lireJsonDetaille(dossier), { etat: "illisible" });
  assert.deepEqual(lireJsonDetaille(bon), { etat: "lu", valeur: { a: 1 } });
  assert.equal(lireJson(abime), null);
});

test("REGRESSION : des reglages illisibles un instant ne coupent pas la surveillance", (t) => {
  const chemin = path.join(dossierTemporaire(t), "reglages.json");
  const lire = creerLecteurReglages(chemin);
  ecrireReglages(chemin, normaliserReglages({ surveillance: true, suiviDeSession: true }));

  const avant = lire();
  fs.writeFileSync(chemin, '{"surveillance": fal');
  const pendant = lire();
  ecrireReglages(chemin, normaliserReglages({ surveillance: false }));
  const apres = lire();

  assert.equal(avant.surveillance, true);
  assert.deepEqual(pendant, avant);
  assert.equal(apres.surveillance, false);
});

test("le lecteur rend les valeurs par defaut pour un fichier absent, et rien pour un fichier jamais lisible", (t) => {
  const dossier = dossierTemporaire(t);
  const abime = path.join(dossier, "abime.json");
  fs.writeFileSync(abime, "pas du json");

  assert.deepEqual(creerLecteurReglages(path.join(dossier, "absent.json"))(), REGLAGES_PAR_DEFAUT);
  assert.equal(creerLecteurReglages(abime)(), null);
});

test("un fichier supprime apres coup ramene aux valeurs par defaut", (t) => {
  const chemin = path.join(dossierTemporaire(t), "reglages.json");
  const lire = creerLecteurReglages(chemin);
  ecrireReglages(chemin, normaliserReglages({ surveillance: true }));
  lire();
  fs.rmSync(chemin);

  assert.equal(lire().surveillance, false);
});

test("PowerShell est force en UTF-8 : sans cela un chemin accentue revient abime", () => {
  const commande = argumentsLectureChemins([100]).at(-1);

  assert.match(commande, /^\[Console\]::OutputEncoding = \[System\.Text\.Encoding\]::UTF8; Get-CimInstance /);
});
