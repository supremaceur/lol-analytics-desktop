// Essais du format de saison Diablo 4 (lot 1 de la Phase 1).
//
// Aucune dépendance, aucun Electron : `node --test`. Les essais
// fabriquent une saison minimale saine, puis la corrompent point par
// point — chaque corruption doit produire SON message, et une saison
// corrompue doit être refusée en bloc par `chargerSaison`.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { validerSaison, chargerSaison, TIERS } = require("../saison");

/** Saison minimale saine ; chaque essai part d'une copie fraîche. */
function saisonSaine() {
  return {
    format: 1,
    jeu: "diablo4",
    versionDonnees: 1,
    saison: {
      numero: 15,
      nom: "Héritage infernal",
      debut: "2026-09-15",
      courante: true,
      reduite: true,
    },
    classes: [{ id: "barbare", nom: "Barbare", nomEn: "Barbarian" }],
    competences: [
      { id: "barbare-tourbillon", classe: "barbare", nom: "Tourbillon", nomEn: "Whirlwind" },
      { id: "barbare-cri-de-guerre", classe: "barbare", nom: "Cri de guerre", nomEn: "War Cry" },
    ],
    affixes: [{ id: "chance-de-critique", nom: "Chance de coup critique", nomEn: "Critical Strike Chance" }],
    builds: [
      {
        id: "barbare-tourbillon-s15",
        classe: "barbare",
        nom: "Barbare Tourbillon",
        tier: "S",
        source: "https://exemple.test/barbare-tourbillon",
        competences: [{ id: "barbare-tourbillon", tier: "S" }, { id: "barbare-cri-de-guerre" }],
        affixes: [{ id: "chance-de-critique", poids: 3 }],
      },
    ],
    tiersCompetences: [
      { classe: "barbare", competence: "barbare-tourbillon", tier: "S" },
    ],
  };
}

/** La corruption `modifier` doit produire une erreur contenant `attendu`. */
function corrompt(nom, modifier, attendu) {
  test(nom, () => {
    const saison = saisonSaine();
    modifier(saison);
    const erreurs = validerSaison(saison);
    assert.ok(
      erreurs.some((e) => e.includes(attendu)),
      `attendu une erreur contenant « ${attendu} », reçu :\n${erreurs.join("\n") || "(aucune)"}`
    );
  });
}

test("une saison saine ne produit aucune erreur", () => {
  assert.deepEqual(validerSaison(saisonSaine()), []);
});

test("les tiers sont S/A/B/C/D, dans cet ordre", () => {
  assert.deepEqual([...TIERS], ["S", "A", "B", "C", "D"]);
});

corrompt("un format inconnu est refusé", (s) => { s.format = 2; }, "format 2 inconnu");
corrompt("un autre jeu est refusé", (s) => { s.jeu = "diablo3"; }, "jeu « diablo3 »");
corrompt("une versionDonnees nulle est refusée", (s) => { s.versionDonnees = 0; }, "versionDonnees");
corrompt("un numéro de saison non entier est refusé", (s) => { s.saison.numero = 15.5; }, "saison.numero");
corrompt("une date de début mal formée est refusée", (s) => { s.saison.debut = "15/09/2026"; }, "saison.debut");
corrompt("courante doit être un booléen", (s) => { s.saison.courante = "oui"; }, "saison.courante");
corrompt("un id non kebab-case est refusé", (s) => { s.classes[0].id = "Barbare"; }, "non kebab-case");
corrompt(
  "une classe sans nom anglais est refusée",
  (s) => { s.classes[0].nomEn = ""; },
  "nom et nomEn attendus"
);
corrompt(
  "une compétence d'une classe inconnue est refusée",
  (s) => { s.competences[0].classe = "paladin"; },
  "classe « paladin » inconnue"
);
corrompt(
  "deux compétences au même id sont refusées",
  (s) => { s.competences[1].id = s.competences[0].id; },
  "id en double"
);
corrompt(
  "un build d'une classe inconnue est refusé",
  (s) => { s.builds[0].classe = "sorciere"; },
  "classe « sorciere » inconnue"
);
corrompt("un tier de build fantaisiste est refusé", (s) => { s.builds[0].tier = "SS"; }, "tier « SS »");
corrompt(
  "une source non https est refusée",
  (s) => { s.builds[0].source = "notes personnelles"; },
  "source https attendue"
);
corrompt(
  "un build sans compétence est refusé",
  (s) => { s.builds[0].competences = []; },
  "au moins une compétence"
);
corrompt(
  "un build référençant une compétence absente est refusé (péremption)",
  (s) => { s.builds[0].competences[0].id = "barbare-frappe-sismique"; },
  "compétence « barbare-frappe-sismique » inconnue"
);
corrompt(
  "un build empruntant la compétence d'une autre classe est refusé",
  (s) => {
    s.classes.push({ id: "druide", nom: "Druide", nomEn: "Druid" });
    s.competences.push({ id: "druide-laceration", classe: "druide", nom: "Lacération", nomEn: "Shred" });
    s.builds[0].competences.push({ id: "druide-laceration" });
  },
  "d'une autre classe"
);
corrompt(
  "un affixe absent du référentiel est refusé (péremption)",
  (s) => { s.builds[0].affixes[0].id = "vitesse-attaque"; },
  "affixe « vitesse-attaque » inconnu"
);
corrompt(
  "un poids d'affixe négatif est refusé",
  (s) => { s.builds[0].affixes[0].poids = -1; },
  "poids d'affixe"
);
corrompt(
  "une ligne de grille sur une compétence d'une autre classe est refusée",
  (s) => {
    s.classes.push({ id: "druide", nom: "Druide", nomEn: "Druid" });
    s.tiersCompetences[0].classe = "druide";
  },
  "appartient à une autre classe"
);
corrompt(
  "deux lignes de grille pour la même compétence sont refusées",
  (s) => { s.tiersCompetences.push({ ...s.tiersCompetences[0] }); },
  "ligne en double"
);
corrompt(
  "un volet de build fantaisiste est refusé",
  (s) => { s.builds[0].volet = "eternel"; },
  "volet « eternel »"
);
corrompt(
  "un volet de grille fantaisiste est refusé",
  (s) => { s.tiersCompetences[0].volet = "campagne"; },
  "volet « campagne »"
);

test("volets : histoire accepté, et la grille admet une ligne par volet (DD10)", () => {
  const saison = saisonSaine();
  saison.builds.push({
    id: "barbare-tourbillon-histoire-s15",
    classe: "barbare",
    nom: "Barbare Tourbillon",
    tier: "A",
    source: "https://exemple.test/leveling",
    volet: "histoire",
    competences: [{ id: "barbare-tourbillon" }],
    affixes: [],
  });
  // Même couple classe/compétence que la ligne « saison » : accepté,
  // car le volet fait partie de la clé d'unicité.
  saison.tiersCompetences.push({
    classe: "barbare",
    competence: "barbare-tourbillon",
    tier: "A",
    volet: "histoire",
  });
  assert.deepEqual(validerSaison(saison), []);

  // Mais deux lignes du MÊME volet restent refusées.
  saison.tiersCompetences.push({
    classe: "barbare",
    competence: "barbare-tourbillon",
    tier: "B",
    volet: "histoire",
  });
  assert.ok(validerSaison(saison).some((e) => e.includes("ligne en double")));
});

test("chargerSaison lit un fichier sain et refuse un fichier corrompu en listant tout", () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "d4-saison-"));
  try {
    const sain = path.join(dossier, "saison-15.json");
    fs.writeFileSync(sain, JSON.stringify(saisonSaine()), "utf8");
    assert.equal(chargerSaison(sain).saison.numero, 15);

    const corrompue = saisonSaine();
    corrompue.builds[0].tier = "SS";
    corrompue.builds[0].competences[0].id = "absente";
    const mauvais = path.join(dossier, "saison-mauvaise.json");
    fs.writeFileSync(mauvais, JSON.stringify(corrompue), "utf8");
    assert.throws(
      () => chargerSaison(mauvais),
      (erreur) =>
        erreur.message.includes("saison refusée") &&
        erreur.message.includes("tier « SS »") &&
        erreur.message.includes("compétence « absente » inconnue")
    );

    const illisible = path.join(dossier, "saison-illisible.json");
    fs.writeFileSync(illisible, "{ pas du json", "utf8");
    assert.throws(() => chargerSaison(illisible), /JSON invalide/);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true });
  }
});
