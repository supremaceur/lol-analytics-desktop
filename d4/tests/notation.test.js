// Diablo 4 — tests du lot 3 de la Phase 4 : notation d'un objet.
// node:test, sans Electron.

"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { VERDICTS, normaliserTexte, noterObjet } = require("../notation.js");

/** Un jeu de données minimal, à l'image de saison-16.json. */
const SAISON = {
  affixes: [
    { id: "chance-de-coups-critiques", nom: "Chance de coups critiques", nomEn: "Critical Strike Chance" },
    { id: "degats-critiques", nom: "Dégâts critiques", nomEn: "Critical Strike Damage" },
    { id: "vitesse-d-attaque", nom: "Vitesse d'attaque", nomEn: "Attack Speed" },
    { id: "points-de-vie-maximum", nom: "Points de vie maximum", nomEn: "Maximum Life" },
  ],
};

const BUILD = {
  affixes: [
    { id: "chance-de-coups-critiques", poids: 2 },
    { id: "degats-critiques", poids: 1 },
    { id: "vitesse-d-attaque", poids: 1 },
  ],
};

test("normalisation : casse, accents, chiffres, pluriels de surface (DD3)", () => {
  assert.equal(
    normaliserTexte("+ 7,5 % de Chances de Coups Critiques"),
    "de chance de coup critique"
  );
  assert.equal(normaliserTexte("Dégâts critiques"), "degat critique");
  assert.equal(normaliserTexte(42), "");
});

test("un objet portant les bons affixes est noté, pluriels du jeu compris", () => {
  const resultat = noterObjet(
    [
      "Soutien de Fer-Brise",
      "Puissance d'objet 925",
      "+ 7,5 % de chances de coups critiques",
      "+ 12,0 % de dégâts critiques",
    ],
    BUILD,
    SAISON
  );
  assert.equal(resultat.verdict, "S"); // poids 3/4 = 0,75
  assert.equal(resultat.poidsTrouve, 3);
  assert.equal(resultat.poidsTotal, 4);
  assert.deepEqual(
    resultat.correspondances.map((c) => c.id),
    ["chance-de-coups-critiques", "degats-critiques"]
  );
});

test("barème : A à mi-poids, B dès un affixe, C sans rien", () => {
  const a = noterObjet(["+ 8 % de chances de coups critiques"], BUILD, SAISON);
  assert.equal(a.verdict, "A"); // 2/4 = 0,5
  const b = noterObjet(["+ 9 % de dégâts critiques"], BUILD, SAISON);
  assert.equal(b.verdict, "B"); // 1/4
  const c = noterObjet(["+ 420 points de vie maximum"], BUILD, SAISON);
  assert.equal(c.verdict, "C"); // affixe hors build
  for (const r of [a, b, c]) assert.ok(VERDICTS.includes(r.verdict));
});

test("le nom anglais de l'affixe est reconnu (DD4)", () => {
  const resultat = noterObjet(["+7.5% Critical Strike Chance"], BUILD, SAISON);
  assert.equal(resultat.verdict, "A");
});

test("un affixe lu sur deux lignes ne compte qu'une fois", () => {
  const resultat = noterObjet(
    ["+ 5 % de chances de coups critiques", "+ 6 % de chances de coups critiques"],
    BUILD,
    SAISON
  );
  assert.equal(resultat.poidsTrouve, 2);
});

test("illisible : rien lu, lignes difformes ou entrée non-tableau → LE DIRE (fail closed)", () => {
  for (const entree of [[], null, "texte", [42, null, {}], ["", "  ", "%"]]) {
    const resultat = noterObjet(entree, BUILD, SAISON);
    assert.equal(resultat.verdict, "illisible");
    assert.equal(resultat.correspondances.length, 0);
  }
});

test("indisponible : build sans pondération saisie → pas de verdict inventé", () => {
  for (const build of [{ affixes: [] }, {}, null, { affixes: [{ id: "x", poids: 0 }] }]) {
    const resultat = noterObjet(["+ 7 % de chances de coups critiques"], build, SAISON);
    assert.equal(resultat.verdict, "indisponible");
  }
});

test("un affixe du build inconnu du catalogue n'est jamais deviné", () => {
  const build = { affixes: [{ id: "affixe-fantome", poids: 3 }] };
  const resultat = noterObjet(["+ 10 % d'affixe fantôme"], build, SAISON);
  assert.equal(resultat.verdict, "C");
  assert.equal(resultat.poidsTrouve, 0);
});

test("entrée externe bornée : des milliers de lignes énormes ne lèvent pas", () => {
  const lignes = Array.from({ length: 5000 }, () => "x".repeat(10000));
  lignes[0] = "+ 7 % de chances de coups critiques";
  const resultat = noterObjet(lignes, BUILD, SAISON);
  assert.equal(resultat.verdict, "A");
});
