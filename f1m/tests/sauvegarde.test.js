const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { test } = require("node:test");

const { SIGNATURE, deplierMainDb, derniereSauvegarde, lireSauvegarde, nettoyerNom } = require("../sauvegarde");

/** Base SQLite minimale au format de la sauvegarde (vraies tables, 2 écuries). */
async function fausseBase() {
  const initSqlJs = require("sql.js");
  const SQL = await initSqlJs({ locateFile: (f) => require.resolve(`sql.js/dist/${f}`) });
  const db = new SQL.Database();
  db.run(`
    CREATE TABLE Player (TeamID INTEGER);
    INSERT INTO Player VALUES (3);
    CREATE TABLE Teams (TeamID INTEGER, TeamName TEXT, PredictedRanking INTEGER, Formula INTEGER);
    INSERT INTO Teams VALUES (3, 'Red Bull Racing', 2, 1), (1, '[Teams_Ferrari]', 6, 1), (11, 'Prema (F2)', 1, 2);
    CREATE TABLE Finance_TeamBalance (TeamID INTEGER, Balance INTEGER);
    INSERT INTO Finance_TeamBalance VALUES (3, 10000000), (1, -500000);
    CREATE TABLE Staff_DriverNumbers (Number INTEGER, CurrentHolder INTEGER);
    INSERT INTO Staff_DriverNumbers VALUES (69, 10), (6, 20), (16, 30);
    CREATE TABLE Staff_Contracts_View (StaffID INTEGER, FirstName TEXT, LastName TEXT,
      TeamID INTEGER, PosInTeam INTEGER, Salary INTEGER, EndSeason INTEGER,
      Formula INTEGER, ContractType INTEGER);
    INSERT INTO Staff_Contracts_View VALUES
      (10, '[StaffName_Forename_Male_Max]', '[StaffName_Surname_Verstappen]', 3, 1, 59000000, 2028, 1, 0),
      (10, '[StaffName_Forename_Male_Max]', '[StaffName_Surname_Verstappen]', 1, 1, 1, 2030, 1, 3),
      (20, '[StaffName_Forename_Male_Isack]', '[StaffName_Surname_Hadjar]', 3, 2, 2000000, 2027, 1, 0),
      (30, '[STRING_LITERAL:Value=|Léo|]', '[StaffName_Surname_Wache1]', 1, 1, 100, 2027, 1, 0);
    CREATE TABLE Staff_PerformanceStats (StaffID INTEGER, StatID INTEGER, Val INTEGER, Max INTEGER);
    INSERT INTO Staff_PerformanceStats VALUES (10, 2, 92, 100), (10, 3, 91, 100), (10, 0, 50, 100), (20, 2, 80, 95);
    CREATE TABLE Races (RaceID INTEGER, SeasonID INTEGER, Day INTEGER, TrackID INTEGER, State INTEGER);
    INSERT INTO Races VALUES
      (199, 2026, 46089, 1, 2), (215, 2026, 46291, 4, 1), (216, 2026, 46305, 18, 0),
      (100, 2025, 45700, 1, 2);
  `);
  const octets = Buffer.from(db.export());
  db.close();
  return octets;
}

/** Emballe la base comme un .sav : bourrage, signature, entête, bloc zlib. */
function fauxSav(base) {
  const entete = Buffer.alloc(5 + 16);
  entete.writeInt32LE(base.length, 5);
  entete.writeInt32LE(base.length, 9); // taille de main.db
  return Buffer.concat([Buffer.alloc(101_000, 7), SIGNATURE, entete, zlib.deflateSync(base)]);
}

async function fauxDossier() {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-saves-"));
  const sav = fauxSav(await fausseBase());
  fs.writeFileSync(path.join(dossier, "autosave.sav"), sav);
  fs.writeFileSync(path.join(dossier, "petit.sav"), Buffer.alloc(10)); // ignoré : trop petit
  return dossier;
}

test("nettoyerNom déplie les clés de localisation et les littéraux", () => {
  assert.equal(nettoyerNom("[StaffName_Surname_Verstappen]"), "Verstappen");
  assert.equal(nettoyerNom("[STRING_LITERAL:Value=|McLaughlin|]"), "McLaughlin");
  assert.equal(nettoyerNom("[StaffName_Surname_Wache1]"), "Wache");
  assert.equal(nettoyerNom("Red Bull Racing"), "Red Bull Racing");
});

test("deplierMainDb retrouve la base derrière la signature", async () => {
  const base = await fausseBase();
  assert.deepEqual(deplierMainDb(fauxSav(base)), base);
});

test("derniereSauvegarde ignore les fichiers trop petits", async () => {
  const dossier = await fauxDossier();
  assert.equal(derniereSauvegarde(dossier)?.nom, "autosave.sav");
  assert.equal(derniereSauvegarde(path.join(dossier, "absent")), null);
});

test("lireSauvegarde rend écuries, pilotes et calendrier de la saison courante", async () => {
  const dossier = await fauxDossier();
  const resultat = await lireSauvegarde({ dossier });
  assert.equal(resultat.ok, true);
  const s = resultat.sauvegarde;

  assert.equal(s.nom, "autosave.sav");
  assert.equal(s.saison, 2026);
  assert.equal(s.ecurieJoueur, 3);

  // La F2 (Formula 2) reste dehors ; la clé d'écurie est dépliée.
  assert.deepEqual(s.ecuries.map((e) => e.id), [1, 3]);
  assert.equal(s.ecuries[0].nom, "Ferrari");
  assert.equal(s.ecuries[1].solde, 10000000);

  // Contrat courant seulement (le contrat futur de VER chez Ferrari est ignoré).
  assert.equal(s.pilotes.length, 3);
  const ver = s.pilotes.find((p) => p.numero === 69);
  assert.equal(ver.code, "VER");
  assert.equal(ver.ecurieId, 3);
  assert.equal(ver.salaire, 59000000);
  assert.deepEqual(ver.stats.cornering, { valeur: 92, maximum: 100 });
  assert.equal(ver.stats.chassis, undefined); // stat 0 = voiture, pas pilote
  const leo = s.pilotes.find((p) => p.prenom === "Léo");
  assert.equal(leo.nom, "Wache");

  // Saison courante seulement, ordonnée, états traduits.
  assert.deepEqual(s.calendrier.map((c) => c.circuit), ["Albert Park", "Bakou", "Mexico"]);
  assert.deepEqual(s.calendrier.map((c) => c.etat), ["finie", "en-cours", "a-venir"]);
  assert.equal(s.calendrier[1].date, "2026-09-28");
  assert.equal(s.calendrier[1].manche, 2);
});

test("lireSauvegarde dit quand il n'y a pas de sauvegarde", async () => {
  const vide = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-vide-"));
  assert.deepEqual(await lireSauvegarde({ dossier: vide }), {
    ok: false,
    motif: "sauvegarde-introuvable",
  });
});
