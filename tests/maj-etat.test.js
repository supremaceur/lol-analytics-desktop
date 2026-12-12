const test = require("node:test");
const assert = require("node:assert/strict");

const { ETATS, etatInitial, peutVerifier, suivant, versionPropre } = require("../maj-etat");

const MAINTENANT = 1797000000000;

test("l'etat initial porte la version qui tourne, et rien d'autre de connu", () => {
  assert.deepEqual(etatInitial("1.2.24", true), {
    version: "1.2.24", etat: "repos", disponible: null, progression: null, verifieLe: null, reportee: false,
  });
  assert.equal(etatInitial("1.2.24", false).etat, "inactive");
  assert.equal(etatInitial("C:\\Users\\quelquun", true).version, null);
});

test("une version n'est acceptee que sous sa forme de numero", () => {
  for (const bonne of ["1.2.24", "10.0.1", "2.0.0-beta.1"]) assert.equal(versionPropre(bonne), bonne);
  for (const mauvaise of ["", "1.2", "v1.2.3", "1.2.3 <b>", 123, null, undefined, "1.2.3-" + "x".repeat(40)]) {
    assert.equal(versionPropre(mauvaise), null, String(mauvaise));
  }
});

test("verification puis « a jour » : l'instant de la verification est garde", () => {
  let etat = suivant(etatInitial("1.2.24", true), { type: "verification" });
  assert.equal(etat.etat, "verification");
  assert.equal(peutVerifier(etat), false);
  etat = suivant(etat, { type: "a-jour", maintenant: MAINTENANT });
  assert.equal(etat.etat, "a-jour");
  assert.equal(etat.verifieLe, MAINTENANT);
  assert.equal(peutVerifier(etat), true);
});

test("une version disponible se telecharge, sa progression est bornee et entiere", () => {
  let etat = suivant(etatInitial("1.2.24", true), { type: "disponible", version: "1.2.25", maintenant: MAINTENANT });
  assert.equal(etat.etat, "telechargement");
  assert.equal(etat.disponible, "1.2.25");
  assert.equal(etat.progression, 0);
  assert.equal(suivant(etat, { type: "progression", pourcent: 41.8 }).progression, 41);
  assert.equal(suivant(etat, { type: "progression", pourcent: 250 }).progression, 100);
  assert.equal(suivant(etat, { type: "progression", pourcent: -3 }).progression, 0);
  assert.equal(suivant(etat, { type: "progression", pourcent: "beaucoup" }).progression, 0);
  // Une verification relancee pendant le telechargement ne le masque pas.
  assert.equal(suivant(etat, { type: "verification" }).etat, "telechargement");
  assert.equal(peutVerifier(etat), false);
  etat = suivant(etat, { type: "prete", version: "1.2.25" });
  assert.equal(etat.etat, "prete");
  assert.equal(etat.reportee, false);
});

test("une mise a jour prete le reste, quoi qu'il arrive ensuite", () => {
  const prete = suivant(etatInitial("1.2.24", true), { type: "prete", version: "1.2.25" });
  for (const type of ["verification", "a-jour", "erreur", "disponible", "progression"]) {
    assert.deepEqual(suivant(prete, { type, maintenant: MAINTENANT, version: "9.9.9", pourcent: 3 }), prete, type);
  }
  assert.equal(peutVerifier(prete), false);
  const reportee = suivant(prete, { type: "reportee" });
  assert.equal(reportee.etat, "prete");
  assert.equal(reportee.reportee, true);
});

test("une panne se dit, sans effacer la derniere verification aboutie", () => {
  const aJour = suivant(etatInitial("1.2.24", true), { type: "a-jour", maintenant: MAINTENANT });
  const panne = suivant(suivant(aJour, { type: "verification" }), { type: "erreur" });
  assert.equal(panne.etat, "erreur");
  assert.equal(panne.verifieLe, MAINTENANT);
  assert.equal(peutVerifier(panne), true);
});

test("hors paquet, rien ne bouge ; un evenement inconnu est ignore ; l'etat recu n'est pas modifie", () => {
  const inactive = etatInitial("1.2.24", false);
  assert.equal(suivant(inactive, { type: "verification" }), inactive);
  assert.equal(peutVerifier(inactive), false);
  const repos = Object.freeze(etatInitial("1.2.24", true));
  assert.equal(suivant(repos, { type: "autre-chose" }), repos);
  assert.equal(suivant(repos, null), repos);
  assert.equal(suivant(repos, { type: "reportee" }), repos);
  assert.notEqual(suivant(repos, { type: "verification" }), repos);
});

test("chaque etat rendu est dans la liste fermee, et l'etat n'a que les cles prevues", () => {
  const parcours = [
    { type: "verification" }, { type: "erreur" }, { type: "verification" },
    { type: "disponible", version: "1.2.25" }, { type: "progression", pourcent: 50 }, { type: "prete", version: "1.2.25" },
  ];
  let etat = etatInitial("1.2.24", true);
  for (const evenement of parcours) {
    etat = suivant(etat, evenement);
    assert.ok(ETATS.includes(etat.etat), etat.etat);
    assert.deepEqual(Object.keys(etat).sort(), ["disponible", "etat", "progression", "reportee", "verifieLe", "version"]);
  }
});
