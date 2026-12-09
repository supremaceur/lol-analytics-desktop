const test = require("node:test");
const assert = require("node:assert/strict");
const { cadreHorsEcranPrincipal, choisirEcranSecondaire } = require("../ecran");

const TAILLE = { width: 1440, height: 900 };
const principal = { id: 1, workArea: { x: 0, y: 0, width: 2560, height: 1400 } };
const droite = { id: 2, workArea: { x: 2560, y: 0, width: 1920, height: 1040 } };
const gauche = { id: 3, workArea: { x: -1280, y: 200, width: 1280, height: 984 } };

test("un seul ecran : rien a deplacer", () => {
  assert.equal(cadreHorsEcranPrincipal([principal], 1, TAILLE), null);
});

test("deux ecrans : la fenetre est centree sur celui qui n'est pas principal", () => {
  const cadre = cadreHorsEcranPrincipal([principal, droite], 1, TAILLE);

  assert.deepEqual(cadre, { x: 2560 + 240, y: 70, width: 1440, height: 900 });
});

test("l'ecran principal n'est jamais choisi, meme s'il est le plus grand ou le dernier", () => {
  assert.equal(choisirEcranSecondaire([droite, principal], 1).id, 2);
  assert.equal(choisirEcranSecondaire([principal, droite], 2).id, 1);
});

test("plusieurs ecrans secondaires : le plus grand", () => {
  assert.equal(choisirEcranSecondaire([principal, gauche, droite], 1).id, 2);
  assert.equal(choisirEcranSecondaire([gauche, principal], 1).id, 3);
});

test("ecran secondaire plus petit que la fenetre : elle est reduite pour y tenir, coordonnees negatives comprises", () => {
  const cadre = cadreHorsEcranPrincipal([principal, gauche], 1, TAILLE);

  assert.deepEqual(cadre, { x: -1280, y: 200 + 42, width: 1280, height: 900 });
  assert.ok(cadre.x + cadre.width <= 0, "la fenetre ne deborde pas sur l'ecran principal");
});

test("ecran principal inconnu, liste abimee ou taille absurde : on ne deplace rien", () => {
  assert.equal(cadreHorsEcranPrincipal([principal, droite], 99, TAILLE), null);
  assert.equal(cadreHorsEcranPrincipal(null, 1, TAILLE), null);
  assert.equal(cadreHorsEcranPrincipal([principal, { id: 2, workArea: null }], 1, TAILLE), null);
  assert.equal(cadreHorsEcranPrincipal([principal, { id: 2, workArea: { x: 0, y: 0, width: 0, height: 900 } }], 1, TAILLE), null);
  assert.equal(cadreHorsEcranPrincipal([principal, droite], 1, { width: Number.NaN, height: 900 }), null);
  assert.equal(cadreHorsEcranPrincipal([principal, droite], 1, {}), null);
});

test("ecran secondaire trop petit pour la taille minimale : ecarte, on prend le suivant ou rien", () => {
  const MINIMUM = { width: 1024, height: 640 };
  const petit = { id: 4, workArea: { x: -800, y: 0, width: 800, height: 560 } };

  assert.equal(cadreHorsEcranPrincipal([principal, petit], 1, TAILLE, MINIMUM), null);
  assert.equal(choisirEcranSecondaire([principal, petit, gauche], 1, MINIMUM).id, 3);
  assert.deepEqual(cadreHorsEcranPrincipal([principal, droite], 1, TAILLE, MINIMUM), { x: 2800, y: 70, width: 1440, height: 900 });
  assert.equal(cadreHorsEcranPrincipal([principal, droite], 1, TAILLE, { width: Number.NaN, height: 640 }), null);
});
