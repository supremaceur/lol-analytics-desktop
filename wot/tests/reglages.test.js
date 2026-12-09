const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  REGLAGES_PAR_DEFAUT,
  appliquerModification,
  ecrireReglages,
  lireReglages,
  normaliserReglages,
} = require("../reglages");
const { TAILLE_MAX_OCTETS, ecrireJson, lireJson } = require("../fichier-json");

function dossierTemporaire() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dfx-reglages-"));
}

test("une installation neuve n'active ni la surveillance, ni le demarrage Windows, ni le suivi de session", () => {
  assert.equal(REGLAGES_PAR_DEFAUT.surveillance, false);
  assert.equal(REGLAGES_PAR_DEFAUT.agentAuDemarrage, false);
  assert.equal(REGLAGES_PAR_DEFAUT.suiviDeSession, false);
  assert.equal(REGLAGES_PAR_DEFAUT.bilansDeBataille, false);
  assert.equal(REGLAGES_PAR_DEFAUT.fermerApresLeJeu, false);
});

test("un contenu inutilisable rend les reglages par defaut", () => {
  for (const brut of [null, undefined, 42, "texte", [], [{ agentAuDemarrage: true }]]) {
    assert.deepEqual(normaliserReglages(brut), REGLAGES_PAR_DEFAUT);
  }
});

test("une valeur d'un mauvais type reprend sa valeur par defaut, les autres sont gardees", () => {
  const propres = normaliserReglages({
    agentAuDemarrage: "oui",
    ouverture: "plein-ecran",
    suiviDeSession: true,
  });

  assert.equal(propres.agentAuDemarrage, false);
  assert.equal(propres.ouverture, "visible");
  assert.equal(propres.suiviDeSession, true);
});

test("une cle inconnue ou dangereuse n'entre jamais dans les reglages", () => {
  const brut = JSON.parse('{"__proto__":{"pollue":true},"commande":"calc.exe","ouverture":"reduite"}');

  const propres = normaliserReglages(brut);

  assert.deepEqual(Object.keys(propres).sort(), Object.keys(REGLAGES_PAR_DEFAUT).sort());
  assert.equal(propres.ouverture, "reduite");
  assert.equal({}.pollue, undefined);
});

test("la version ecrite est toujours celle du code, pas celle du fichier", () => {
  assert.equal(normaliserReglages({ version: 99 }).version, REGLAGES_PAR_DEFAUT.version);
});

test("une modification valide rend de nouveaux reglages sans toucher aux anciens", () => {
  const actuels = normaliserReglages({});

  const resultat = appliquerModification(actuels, { agentAuDemarrage: true, ouverture: "reduite" });

  assert.equal(resultat.ok, true);
  assert.equal(resultat.reglages.agentAuDemarrage, true);
  assert.equal(resultat.reglages.ouverture, "reduite");
  assert.equal(actuels.agentAuDemarrage, false);
});

test("une modification est refusee, et non corrigee, quand elle est mal formee", () => {
  const actuels = normaliserReglages({});
  const cas = [
    [null, "modification-invalide"],
    [["agentAuDemarrage"], "modification-invalide"],
    [{}, "modification-vide"],
    [{ commande: "calc.exe" }, "cle-inconnue"],
    [{ version: 2 }, "cle-inconnue"],
    [{ agentAuDemarrage: 1 }, "valeur-invalide"],
    [{ ouverture: "plein-ecran" }, "valeur-invalide"],
    [{ suiviDeSession: true, inconnue: true }, "cle-inconnue"],
  ];

  for (const [modification, motif] of cas) {
    assert.deepEqual(appliquerModification(actuels, modification), { ok: false, motif });
  }
});

test("les reglages ecrits se relisent a l'identique", () => {
  const chemin = path.join(dossierTemporaire(), "sous-dossier", "wot-reglages.json");
  const voulus = normaliserReglages({ agentAuDemarrage: true, fermerApresLeJeu: true });

  ecrireReglages(chemin, voulus);

  assert.deepEqual(lireReglages(chemin), voulus);
});

test("un fichier absent, abime ou demesure rend les reglages par defaut sans jeter", () => {
  const dossier = dossierTemporaire();
  const abime = path.join(dossier, "abime.json");
  const enorme = path.join(dossier, "enorme.json");
  fs.writeFileSync(abime, '{"agentAuDemarrage": tr');
  fs.writeFileSync(enorme, `"${"x".repeat(TAILLE_MAX_OCTETS)}"`);

  assert.deepEqual(lireReglages(path.join(dossier, "absent.json")), REGLAGES_PAR_DEFAUT);
  assert.deepEqual(lireReglages(abime), REGLAGES_PAR_DEFAUT);
  assert.equal(lireJson(enorme), null);
});

test("l'ecriture ne laisse aucun fichier temporaire derriere elle", () => {
  const dossier = dossierTemporaire();

  ecrireJson(path.join(dossier, "a.json"), { a: 1 });
  ecrireJson(path.join(dossier, "a.json"), { a: 2 });

  assert.deepEqual(fs.readdirSync(dossier), ["a.json"]);
  assert.deepEqual(lireJson(path.join(dossier, "a.json")), { a: 2 });
});

test("une ecriture impossible jette, et laisse l'ancien fichier intact", () => {
  const dossier = dossierTemporaire();
  const chemin = path.join(dossier, "reglages.json");
  ecrireJson(chemin, { ancien: true });
  const circulaire = {};
  circulaire.soi = circulaire;

  assert.throws(() => ecrireJson(chemin, circulaire));

  assert.deepEqual(lireJson(chemin), { ancien: true });
  assert.deepEqual(fs.readdirSync(dossier), ["reglages.json"]);
});
