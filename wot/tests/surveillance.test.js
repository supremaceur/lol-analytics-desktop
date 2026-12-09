const { test } = require("node:test");
const assert = require("node:assert/strict");

const { creerSurveillance } = require("../surveillance");

const T0 = Date.parse("2026-12-09T20:00:00.000Z");
const JEU = "D:\\Jeux\\WoT\\win64\\WorldOfTanks.exe";
const INTRUS = "C:\\Temp\\WorldOfTanks.exe";

/** Faux poste : on decide a chaque observation quels processus existent. */
function fauxPoste(options = {}) {
  const poste = {
    processus: new Map(),
    lecturesDeChemins: [],
    lignes: [],
    listeEnPanne: false,
    cheminsEnPanne: false,
  };
  const surveillance = creerSurveillance({
    listerPids: async () => {
      if (poste.listeEnPanne) throw new Error("tasklist en panne");
      return [...poste.processus.keys()];
    },
    lireChemins: async (pids) => {
      poste.lecturesDeChemins.push([...pids]);
      if (poste.cheminsEnPanne) throw new Error("powershell en panne");
      return new Map(pids.filter((pid) => poste.processus.has(pid)).map((pid) => [pid, poste.processus.get(pid)]));
    },
    reconnaitre: (chemin) =>
      chemin === JEU ? { racine: "D:\\Jeux\\WoT", role: "jeu", version: "2.4.2.1", build: "1011", royaume: "EU" } : null,
    installationsConnues: () => options.installations ?? [],
    journal: (ligne) => poste.lignes.push(ligne),
    tolerance: 2,
  });
  let rang = 0;
  poste.observer = async () => {
    const resultat = await surveillance.observerUneFois(T0 + rang * 5000);
    rang += 1;
    return resultat;
  };
  poste.etat = surveillance.etat;
  return poste;
}

test("un processus venu d'une installation reconnue ouvre une session", async () => {
  const poste = fauxPoste();
  poste.processus.set(100, JEU);

  const { evenements } = await poste.observer();

  assert.equal(evenements.length, 1);
  assert.equal(evenements[0].type, "jeu-detecte");
  assert.deepEqual(evenements[0].reference, {
    pid: 100,
    role: "jeu",
    racine: "D:\\Jeux\\WoT",
    version: "2.4.2.1",
    royaume: "EU",
    verifie: true,
  });
});

test("FAUX POSITIF : un WorldOfTanks.exe venu d'ailleurs ne declenche rien", async () => {
  const poste = fauxPoste();
  poste.processus.set(100, INTRUS);

  const premiere = await poste.observer();
  const seconde = await poste.observer();

  assert.deepEqual(premiere.evenements, []);
  assert.deepEqual(seconde.evenements, []);
  assert.equal(poste.etat().phase, "absent");
});

test("le chemin d'un processus n'est lu qu'une fois, pas a chaque observation", async () => {
  const poste = fauxPoste();
  poste.processus.set(100, JEU);
  poste.processus.set(104, INTRUS);

  await poste.observer();
  await poste.observer();
  await poste.observer();

  assert.deepEqual(poste.lecturesDeChemins, [[100, 104]]);
});

test("un numero de processus reutilise par un autre programme est relu", async () => {
  const poste = fauxPoste();
  poste.processus.set(100, INTRUS);
  await poste.observer();
  poste.processus.delete(100);
  await poste.observer();
  poste.processus.set(100, JEU);

  const { evenements } = await poste.observer();

  assert.equal(evenements[0]?.type, "jeu-detecte");
  assert.equal(poste.lecturesDeChemins.length, 2);
});

test("CAS : chemin refuse par Windows — accepte sans verification si une installation est connue", async () => {
  const poste = fauxPoste({ installations: [{ racine: "D:\\Jeux\\WoT", version: "2.4.2.1", build: "1011", royaume: "EU" }] });
  poste.processus.set(100, null);

  const { evenements } = await poste.observer();

  assert.equal(evenements[0].type, "jeu-detecte");
  assert.equal(evenements[0].reference.verifie, false);
  assert.equal(evenements[0].reference.role, "inconnu");
  assert.equal(evenements[0].reference.racine, null);
});

test("CAS : chemin refuse et aucune installation connue — rien ne se declenche", async () => {
  const poste = fauxPoste();
  poste.processus.set(100, null);

  const { evenements } = await poste.observer();

  assert.deepEqual(evenements, []);
});

test("une liste de processus illisible ne ferme pas la session", async () => {
  const poste = fauxPoste();
  poste.processus.set(100, JEU);
  await poste.observer();
  poste.listeEnPanne = true;

  const resultats = [await poste.observer(), await poste.observer(), await poste.observer()];

  assert.ok(resultats.every((r) => r.manquee && r.evenements.length === 0));
  assert.equal(poste.etat().phase, "present");
  poste.listeEnPanne = false;
  assert.deepEqual((await poste.observer()).evenements, []);
});

test("une lecture de chemins en panne est retentee a l'observation suivante", async () => {
  const poste = fauxPoste();
  poste.processus.set(100, JEU);
  poste.cheminsEnPanne = true;

  const pendant = await poste.observer();
  poste.cheminsEnPanne = false;
  const apres = await poste.observer();

  assert.deepEqual(pendant.evenements, []);
  assert.equal(apres.evenements[0]?.type, "jeu-detecte");
});

test("un processus disparu entre les deux appels n'est ni retenu ni reconnu", async () => {
  const poste = fauxPoste();
  const surveillance = creerSurveillance({
    listerPids: async () => [100],
    lireChemins: async () => new Map(),
    journal: (ligne) => poste.lignes.push(ligne),
  });

  const { evenements } = await surveillance.observerUneFois(T0);

  assert.deepEqual(evenements, []);
});

test("CAS : le jeu se ferme puis se relance — deux sessions distinctes", async () => {
  const poste = fauxPoste();
  const types = [];
  const noter = async () => types.push(...(await poste.observer()).evenements.map((e) => e.type));

  poste.processus.set(100, JEU);
  await noter();
  poste.processus.delete(100);
  await noter();
  await noter();
  poste.processus.set(204, JEU);
  await noter();

  assert.deepEqual(types, ["jeu-detecte", "jeu-ferme", "jeu-detecte"]);
});

test("le journal ne contient aucun chemin", async () => {
  const poste = fauxPoste({ installations: [{ racine: "D:\\Jeux\\WoT", version: "2.4.2.1", royaume: "EU" }] });
  poste.processus.set(100, JEU);
  poste.processus.set(104, INTRUS);
  poste.processus.set(108, null);

  await poste.observer();

  assert.equal(poste.lignes.length, 3);
  for (const ligne of poste.lignes) assert.doesNotMatch(ligne, /[A-Za-z]:\\|\\\\/);
});

test("CAS : le jeu redemarre et ses chemins sont illisibles — la session ne se ferme pas", async () => {
  const poste = fauxPoste();
  poste.processus.set(100, JEU);
  await poste.observer();
  poste.processus.delete(100);
  poste.processus.set(204, JEU);
  poste.cheminsEnPanne = true;

  const pendant = [await poste.observer(), await poste.observer(), await poste.observer(), await poste.observer()];
  poste.cheminsEnPanne = false;
  const apres = await poste.observer();

  assert.ok(pendant.every((r) => r.manquee && r.evenements.length === 0));
  assert.equal(poste.etat().phase, "present");
  assert.deepEqual(apres.evenements.map((e) => e.type), ["jeu-redemarre"]);
});
