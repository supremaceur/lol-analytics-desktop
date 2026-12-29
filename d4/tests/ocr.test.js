// Diablo 4 — Phase 4 : essais du module OCR (sans capture réelle).
// L'exécuteur PowerShell est une doublure : on éprouve le contrat
// (arguments, délai) et le contrôle fail closed de la sortie.

"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { SCRIPT_OCR, analyserSortie, lireEcran } = require("../ocr.js");

test("la sortie de l'aide est contrôlée champ par champ (fail closed)", () => {
  const bonne = analyserSortie(
    JSON.stringify({ ok: true, langue: "fr-FR", lignes: ["Soutien de Fer-Brise", "+ 925"] })
  );
  assert.deepEqual(bonne, { ok: true, langue: "fr-FR", lignes: ["Soutien de Fer-Brise", "+ 925"] });

  assert.equal(analyserSortie("pas du JSON").motif, "sortie-illisible");
  assert.equal(analyserSortie("null").motif, "sortie-illisible");
  assert.equal(analyserSortie(JSON.stringify({ ok: "oui" })).motif, "sortie-illisible");
  assert.equal(analyserSortie(JSON.stringify({ ok: true, lignes: "texte" })).motif, "sortie-illisible");
  assert.equal(analyserSortie(JSON.stringify({ ok: false, motif: "aucun-pack-ocr" })).motif, "aucun-pack-ocr");
  assert.equal(analyserSortie(JSON.stringify({ ok: false })).motif, "echec-ocr");

  // Lignes bornées en nombre et en longueur, non-chaînes ignorées.
  const trop = analyserSortie(
    JSON.stringify({ ok: true, lignes: [...Array(500).fill("x".repeat(1000)), 42, null] })
  );
  assert.equal(trop.ok, true);
  assert.equal(trop.lignes.length, 200);
  assert.equal(trop.lignes[0].length, 300);
});

test("lireEcran lance PowerShell sur l'aide embarquée, image optionnelle", async () => {
  const appels = [];
  const executer = (programme, args, options, rappel) => {
    appels.push({ programme, args, options });
    rappel(null, JSON.stringify({ ok: true, langue: "fr-FR", lignes: ["ligne"] }));
  };

  const direct = await lireEcran({ executer });
  assert.deepEqual(direct, { ok: true, langue: "fr-FR", lignes: ["ligne"] });
  assert.equal(appels[0].programme, "powershell.exe");
  assert.deepEqual(appels[0].args.slice(0, 4), [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
  ]);
  assert.equal(appels[0].args[5], SCRIPT_OCR);
  assert.equal(appels[0].args.includes("-Image"), false);
  assert.equal(appels[0].options.windowsHide, true);

  await lireEcran({ executer, cheminImage: "C:\\captures\\objet.png" });
  assert.deepEqual(appels[1].args.slice(-2), ["-Image", "C:\\captures\\objet.png"]);
});

test("délai dépassé et échec de lancement deviennent des refus motivés", async () => {
  const tue = await lireEcran({
    executer: (_p, _a, _o, rappel) => rappel(Object.assign(new Error("tué"), { killed: true }), ""),
  });
  assert.deepEqual(tue, { ok: false, motif: "delai-depasse" });

  const absent = await lireEcran({
    executer: (_p, _a, _o, rappel) => rappel(new Error("introuvable"), ""),
  });
  assert.deepEqual(absent, { ok: false, motif: "echec-lancement" });
});
