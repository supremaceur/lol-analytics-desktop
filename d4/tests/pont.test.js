// Essais du branchement Diablo 4 (Phase 2) : catalogue, build actif,
// canaux du pont. Sans Electron : faux `app`, faux `ipcMain`, faux
// dossiers dans le dossier temporaire.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { chargerCatalogue, creerLecteurCatalogue } = require("../catalogue");
const { controlerDemande, normaliserReglages } = require("../build-actif");
const { FICHIER_REGLAGES, brancherD4 } = require("../pont");
const { squeletteSaison } = require("../outils/nouvelle-saison");

/** Une saison minimale avec un build, écrite dans un dossier temporaire. */
function poserSaison(dossier, { numero = 16, courante = true } = {}) {
  const saison = squeletteSaison(numero, `Saison ${numero}`, "2026-12-01");
  saison.saison.courante = courante;
  saison.competences.push({
    id: "barbare-tourbillon",
    classe: "barbare",
    nom: "Tourbillon",
    nomEn: "Whirlwind",
  });
  saison.builds.push({
    id: "barbare-tourbillon-s16",
    classe: "barbare",
    nom: "Barbare Tourbillon",
    tier: "S",
    source: "https://exemple.test/b",
    competences: [{ id: "barbare-tourbillon" }],
    affixes: [],
  });
  fs.writeFileSync(path.join(dossier, `saison-${numero}.json`), JSON.stringify(saison), "utf8");
}

function dossierTemporaire(prefixe) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefixe));
}

test("chargerCatalogue : dossier vide, saison unique, deux courantes, fichier abîmé", () => {
  const vide = dossierTemporaire("d4-cat-vide-");
  assert.equal(chargerCatalogue(vide).motif, "aucune-saison");

  const sain = dossierTemporaire("d4-cat-sain-");
  poserSaison(sain);
  const lecture = chargerCatalogue(sain);
  assert.equal(lecture.ok, true);
  assert.equal(lecture.saison.saison.numero, 16);

  const double = dossierTemporaire("d4-cat-double-");
  poserSaison(double, { numero: 16 });
  poserSaison(double, { numero: 17 });
  assert.equal(chargerCatalogue(double).motif, "plusieurs-courantes");

  const abime = dossierTemporaire("d4-cat-abime-");
  fs.writeFileSync(path.join(abime, "saison-16.json"), "{ pas du json", "utf8");
  assert.equal(chargerCatalogue(abime).motif, "saison-illisible");
});

test("le lecteur paresseux garde une réussite mais redonne sa chance à un échec", () => {
  const dossier = dossierTemporaire("d4-cat-lazy-");
  const lire = creerLecteurCatalogue(dossier);
  assert.equal(lire().ok, false); // vide : échec, non mémorisé
  poserSaison(dossier);
  assert.equal(lire().ok, true); // le correctif est vu
  fs.rmSync(path.join(dossier, "saison-16.json"));
  assert.equal(lire().ok, true); // la réussite est gardée pour la vie du processus
});

test("build actif : liste fermée au contrôle comme à la lecture", () => {
  const connus = new Set(["barbare-tourbillon-s16"]);
  assert.deepEqual(controlerDemande(null, connus), { ok: true, buildActif: null });
  assert.deepEqual(controlerDemande("barbare-tourbillon-s16", connus), {
    ok: true,
    buildActif: "barbare-tourbillon-s16",
  });
  assert.equal(controlerDemande("autre-build", connus).motif, "build-inconnu");
  assert.equal(controlerDemande(42, connus).motif, "valeur-invalide");
  // Un fichier qui pointe un build disparu (changement de saison) retombe à null.
  assert.equal(normaliserReglages({ buildActif: "disparu" }, connus).buildActif, null);
  assert.equal(
    normaliserReglages({ buildActif: "barbare-tourbillon-s16" }, connus).buildActif,
    "barbare-tourbillon-s16"
  );
});

test("le pont sert l'instantané, règle le build actif et refuse l'inconnu", async () => {
  const donnees = dossierTemporaire("d4-pont-donnees-");
  const utilisateur = dossierTemporaire("d4-pont-user-");
  poserSaison(donnees);

  /** @type {Map<string, Function>} */
  const canaux = new Map();
  const faux = {
    app: { isPackaged: false, getPath: () => utilisateur },
    ipcMain: { handle: (canal, fonction) => canaux.set(canal, fonction) },
    journal: () => {},
    estHoteAutorise: (hote) => hote === "localhost:3000",
    dossierDonnees: donnees,
  };
  brancherD4(faux);
  const evenement = { senderFrame: { url: "http://localhost:3000/d4" } };
  const intrus = { senderFrame: { url: "https://pirate.example/" } };

  const instantane = await canaux.get("rift:d4-obtenir")(evenement);
  assert.equal(instantane.ok, true);
  assert.equal(instantane.saison.saison.numero, 16);
  assert.equal(instantane.buildActif, null);
  assert.equal(await canaux.get("rift:d4-obtenir")(intrus), null);

  const refus = await canaux.get("rift:d4-build-actif")(evenement, { id: "inconnu" });
  assert.equal(refus.motif, "build-inconnu");

  const choix = await canaux.get("rift:d4-build-actif")(evenement, {
    id: "barbare-tourbillon-s16",
  });
  assert.equal(choix.ok, true);
  assert.equal(choix.instantane.buildActif, "barbare-tourbillon-s16");
  const ecrit = JSON.parse(fs.readFileSync(path.join(utilisateur, FICHIER_REGLAGES), "utf8"));
  assert.equal(ecrit.buildActif, "barbare-tourbillon-s16");

  const retrait = await canaux.get("rift:d4-build-actif")(evenement, { id: null });
  assert.equal(retrait.ok, true);
  assert.equal(retrait.instantane.buildActif, null);
});
