// Essais de péremption des VRAIES données Diablo 4 (lot 4 de la Phase 1).
//
// Même logique que les `*-generated.ts` de LoL côté site : si une
// saison committée référence une compétence ou un affixe qui n'existe
// plus, ou si plus aucune saison n'est courante, un test échoue ici —
// plutôt que de laisser l'application recommander du vide.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { chargerSaison } = require("../saison");

const DOSSIER = path.join(__dirname, "..", "donnees");

function fichiersSaison() {
  return fs
    .readdirSync(DOSSIER)
    .filter((f) => /^saison-\d+\.json$/.test(f))
    .sort();
}

test("au moins une saison est committée", () => {
  assert.ok(fichiersSaison().length >= 1, "d4/donnees/ ne contient aucune saison");
});

test("chaque saison committée se charge et se valide (péremption)", () => {
  for (const fichier of fichiersSaison()) {
    const saison = chargerSaison(path.join(DOSSIER, fichier)); // lève si périmée
    const numeroFichier = Number(/^saison-(\d+)\.json$/.exec(fichier)[1]);
    assert.equal(
      saison.saison.numero,
      numeroFichier,
      `${fichier} déclare la saison ${saison.saison.numero}`
    );
  }
});

test("exactement une saison est déclarée courante", () => {
  const courantes = fichiersSaison()
    .map((f) => chargerSaison(path.join(DOSSIER, f)))
    .filter((s) => s.saison.courante);
  assert.equal(
    courantes.length,
    1,
    `saisons courantes : ${courantes.map((s) => s.saison.numero).join(", ") || "aucune"}`
  );
});

test("la saison courante couvre les huit classes, chacune avec au moins un build", () => {
  const courante = fichiersSaison()
    .map((f) => chargerSaison(path.join(DOSSIER, f)))
    .find((s) => s.saison.courante);
  assert.ok(courante, "aucune saison courante");
  assert.equal(courante.classes.length, 8);
  for (const classe of courante.classes) {
    const builds = courante.builds.filter((b) => b.classe === classe.id);
    assert.ok(builds.length >= 1, `${classe.nom} : aucun build dans la saison courante`);
  }
});
