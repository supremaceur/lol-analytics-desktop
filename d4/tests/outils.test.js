// Essais de l'outillage de saisie Diablo 4 (lot 2 de la Phase 1).

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { validerSaison } = require("../saison");
const { CLASSES, squeletteSaison } = require("../outils/nouvelle-saison");
const { rapporterSaison, verifierFichier } = require("../outils/verifier-saison");

test("le squelette d'une nouvelle saison est valide et porte les huit classes", () => {
  const saison = squeletteSaison(17, "Saison dix-sept", "2027-03-01");
  assert.deepEqual(validerSaison(saison), []);
  assert.equal(saison.classes.length, 8);
  assert.deepEqual(
    saison.classes.map((c) => c.id),
    CLASSES.map((c) => c.id)
  );
  assert.equal(saison.saison.courante, true);
  assert.equal(saison.builds.length, 0);
});

test("le squelette refuse des paramètres qui le rendraient invalide", () => {
  assert.throws(() => squeletteSaison(0, "Zéro", "2027-01-20"), /squelette invalide/);
  assert.throws(() => squeletteSaison(16, "Seize", "20 janvier"), /squelette invalide/);
});

test("le rapport compte builds, compétences et grille par classe, et liste les manques", () => {
  const saison = squeletteSaison(16, "Saison seize", "2027-01-20");
  saison.competences.push({ id: "barbare-tourbillon", classe: "barbare", nom: "Tourbillon", nomEn: "Whirlwind" });
  saison.builds.push({
    id: "barbare-tourbillon-s16",
    classe: "barbare",
    nom: "Barbare Tourbillon",
    tier: "A",
    source: "https://exemple.test/b",
    competences: [{ id: "barbare-tourbillon" }],
    affixes: [],
  });
  const { lignes, manques } = rapporterSaison(saison);
  const ligneBarbare = lignes.find((l) => l.includes("Barbare :"));
  assert.ok(ligneBarbare.includes("1 build(s) [A]"), ligneBarbare);
  assert.ok(ligneBarbare.includes("grille 0/1"), ligneBarbare);
  assert.ok(manques.some((m) => m.includes("Barbare : grille incomplète")));
  assert.ok(manques.some((m) => m.includes("Druide : aucun build")));
});

test("verifierFichier accepte un fichier sain et refuse un fichier corrompu", () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "d4-outils-"));
  try {
    const saison = squeletteSaison(16, "Saison seize", "2027-01-20");
    const sain = path.join(dossier, "saison-16.json");
    fs.writeFileSync(sain, JSON.stringify(saison), "utf8");
    /** @type {string[]} */
    const sorties = [];
    assert.equal(verifierFichier(sain, (l) => sorties.push(l)), true);
    assert.ok(sorties[0].startsWith("✔"));

    const corrompue = { ...saison, jeu: "diablo3" };
    const mauvais = path.join(dossier, "saison-99.json");
    fs.writeFileSync(mauvais, JSON.stringify(corrompue), "utf8");
    const sortiesMauvaises = [];
    assert.equal(verifierFichier(mauvais, (l) => sortiesMauvaises.push(l)), false);
    assert.ok(sortiesMauvaises.some((l) => l.includes("diablo3")));
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true });
  }
});
