const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { etatInitial, observer } = require("../session");
const {
  SESSIONS_MAX,
  ajouterSession,
  ecrireHistorique,
  lireHistorique,
  normaliserHistorique,
} = require("../historique");

const T0 = Date.parse("2026-12-09T20:00:00.000Z");
const PAS = 5000;

function processus(pid, role = "jeu") {
  return { pid, role, racine: "D:\\Jeux\\WoT", version: "2.4.2.1", royaume: "EU", verifie: true };
}

/** Rejoue une suite d'observations et rend tous les evenements produits. */
function rejouer(observations, options) {
  let etat = etatInitial();
  const evenements = [];
  observations.forEach((liste, rang) => {
    const resultat = observer(etat, liste, T0 + rang * PAS, options);
    etat = resultat.etat;
    evenements.push(...resultat.evenements.map((e) => ({ ...e, rang })));
  });
  return { etat, evenements };
}

test("rien ne se passe tant que le jeu n'apparait pas", () => {
  const { etat, evenements } = rejouer([[], [], []]);

  assert.deepEqual(evenements, []);
  assert.equal(etat.phase, "absent");
});

test("le jeu qui apparait produit un seul evenement, pas un par observation", () => {
  const { evenements } = rejouer([[], [processus(100)], [processus(100)], [processus(100)]]);

  assert.equal(evenements.length, 1);
  assert.equal(evenements[0].type, "jeu-detecte");
  assert.equal(evenements[0].dejaEnCours, false);
  assert.equal(evenements[0].debut, T0 + PAS);
});

test("CAS : le jeu tourne deja quand l'agent demarre", () => {
  const { evenements } = rejouer([[processus(100)], [processus(100)]]);

  assert.equal(evenements.length, 1);
  assert.equal(evenements[0].dejaEnCours, true);
});

test("CAS : le jeu est ferme — la fin est l'instant de sa disparition", () => {
  const { etat, evenements } = rejouer([[processus(100)], [processus(100)], [], []]);

  assert.deepEqual(
    evenements.map((e) => e.type),
    ["jeu-detecte", "jeu-ferme"],
  );
  assert.equal(evenements[1].debut, T0);
  assert.equal(evenements[1].fin, T0 + 2 * PAS);
  assert.equal(etat.phase, "absent");
});

test("une seule observation vide ne ferme pas la session", () => {
  const { etat, evenements } = rejouer([[processus(100)], [], [processus(100)], [processus(100)]]);

  assert.deepEqual(
    evenements.map((e) => e.type),
    ["jeu-detecte"],
  );
  assert.equal(etat.phase, "present");
  assert.equal(etat.absences, 0);
});

test("CAS : le processus du jeu redemarre — la session continue, sans fermeture", () => {
  const { etat, evenements } = rejouer([[processus(100)], [], [processus(204)], [processus(204)]]);

  assert.deepEqual(
    evenements.map((e) => e.type),
    ["jeu-detecte", "jeu-redemarre"],
  );
  assert.equal(etat.debut, T0);
  assert.deepEqual(etat.pids, [204]);
});

test("le passage du lanceur au jeu n'est pas un redemarrage", () => {
  const { etat, evenements } = rejouer([
    [processus(100, "lanceur")],
    [processus(100, "lanceur"), processus(204, "jeu")],
    [processus(204, "jeu")],
  ]);

  assert.deepEqual(
    evenements.map((e) => e.type),
    ["jeu-detecte"],
  );
  assert.equal(etat.reference.role, "jeu");
  assert.equal(etat.reference.pid, 204);
});

test("la description de la session ne redescend pas du jeu vers le lanceur", () => {
  const { etat } = rejouer([
    [processus(204, "jeu")],
    [processus(204, "jeu"), processus(300, "lanceur")],
    [processus(300, "lanceur")],
  ]);

  assert.equal(etat.reference.role, "jeu");
});

test("CAS : plusieurs installations lancees ensemble forment une seule session", () => {
  const { evenements } = rejouer([[processus(100), processus(204)], [processus(204)], [], []]);

  assert.deepEqual(
    evenements.map((e) => e.type),
    ["jeu-detecte", "jeu-ferme"],
  );
});

test("apres une fermeture, un nouveau lancement ouvre une nouvelle session", () => {
  const { evenements } = rejouer([[processus(100)], [], [], [], [processus(300)]]);

  assert.deepEqual(
    evenements.map((e) => e.type),
    ["jeu-detecte", "jeu-ferme", "jeu-detecte"],
  );
  assert.equal(evenements[2].dejaEnCours, false);
  assert.equal(evenements[2].debut, T0 + 4 * PAS);
});

test("la tolerance se regle, et l'etat recu n'est jamais modifie", () => {
  const depart = observer(etatInitial(), [processus(100)], T0).etat;
  const copie = structuredClone(depart);

  const { evenements } = observer(depart, [], T0 + PAS, { tolerance: 1 });

  assert.equal(evenements[0].type, "jeu-ferme");
  assert.deepEqual(depart, copie);
});

test("l'historique garde les sessions valides, de la plus recente a la plus ancienne", () => {
  const historique = normaliserHistorique([
    { debut: "2026-12-01T10:00:00.000Z", fin: "2026-12-01T11:00:00.000Z", version: "2.4.2.1", royaume: "EU" },
    { debut: T0, fin: T0 + 60000, version: "2.4.2.1", royaume: "EU" },
    { debut: "2026-12-02T10:00:00.000Z", fin: "2026-12-02T09:00:00.000Z" },
    { debut: "pas une date", fin: "2026-12-02T09:00:00.000Z" },
    { debut: "2026-12-03T10:00:00.000Z", fin: "2026-12-03T10:30:00.000Z", version: "<script>", royaume: "eu" },
    null,
    "session",
  ]);

  assert.deepEqual(
    historique.map((s) => s.debut),
    ["2026-12-09T20:00:00.000Z", "2026-12-03T10:00:00.000Z", "2026-12-01T10:00:00.000Z"],
  );
  assert.deepEqual(historique[1], {
    debut: "2026-12-03T10:00:00.000Z",
    fin: "2026-12-03T10:30:00.000Z",
    version: null,
    royaume: null,
  });
});

test("une session ne garde que quatre champs, quoi qu'on lui donne", () => {
  const [session] = ajouterSession([], {
    debut: T0,
    fin: T0 + 1000,
    version: "2.4.2.1",
    royaume: "EU",
    pseudo: "Joueur_42",
    racine: "D:\\Jeux\\WoT",
  });

  assert.deepEqual(Object.keys(session).sort(), ["debut", "fin", "royaume", "version"]);
});

test("l'historique est borne : la plus ancienne session sort quand la liste est pleine", () => {
  let historique = [];
  for (let rang = 0; rang < SESSIONS_MAX + 5; rang += 1) {
    historique = ajouterSession(historique, { debut: T0 + rang * 3600000, fin: T0 + rang * 3600000 + 1000 });
  }

  assert.equal(historique.length, SESSIONS_MAX);
  assert.equal(historique[0].debut, new Date(T0 + (SESSIONS_MAX + 4) * 3600000).toISOString());
  assert.equal(historique.at(-1).debut, new Date(T0 + 5 * 3600000).toISOString());
});

test("ajouter une session invalide ne change rien, et n'altere pas la liste recue", () => {
  const historique = ajouterSession([], { debut: T0, fin: T0 + 1000 });
  const copie = structuredClone(historique);

  const apres = ajouterSession(historique, { debut: T0, fin: T0 - 1 });

  assert.deepEqual(apres, copie);
  assert.deepEqual(historique, copie);
});

test("l'historique ecrit se relit ; un fichier absent ou abime rend une liste vide", () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "dfx-historique-"));
  const chemin = path.join(dossier, "wot-sessions.json");
  const historique = ajouterSession([], { debut: T0, fin: T0 + 1000, version: "2.4.2.1", royaume: "EU" });
  fs.writeFileSync(path.join(dossier, "abime.json"), "[{");

  ecrireHistorique(chemin, historique);

  assert.deepEqual(lireHistorique(chemin), historique);
  assert.deepEqual(lireHistorique(path.join(dossier, "absent.json")), []);
  assert.deepEqual(lireHistorique(path.join(dossier, "abime.json")), []);
});
