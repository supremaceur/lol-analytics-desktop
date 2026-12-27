const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { test } = require("node:test");

const {
  SIGNATURE,
  deplierMainDb,
  derniereSauvegarde,
  ecrireSauvegarde,
  lireSauvegarde,
  nettoyerNom,
} = require("../sauvegarde");

const md5 = (octets) => crypto.createHash("md5").update(octets).digest("hex");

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
    CREATE TABLE Races (RaceID INTEGER, SeasonID INTEGER, Day INTEGER, TrackID INTEGER, State INTEGER,
      RainPractice INTEGER, WeatherStatePractice INTEGER,
      RainQualifying INTEGER, WeatherStateQualifying INTEGER,
      RainRace INTEGER, WeatherStateRace INTEGER);
    INSERT INTO Races VALUES
      (199, 2026, 46089, 1, 2, 0, 1, 0, 2, 0, 4),
      (215, 2026, 46291, 4, 1, 0, 2, 1, 16, 0, 1),
      (216, 2026, 46305, 18, 0, 0, 4, 0, 2, 1, 32),
      (100, 2025, 45700, 1, 2, 0, 1, 0, 1, 0, 1);
    CREATE TABLE Races_Templates (TrackID INTEGER, RainMin decimal(4,3), RainMax decimal(4,3),
      WeekOfYear INTEGER, Disabled INTEGER, WeekendType INTEGER);
    INSERT INTO Races_Templates VALUES
      (2, 0, 0, 8, 0, 0), (1, 0.214, 0.214, 11, 0, 1), (16, 0.3, 0.3, 30, 1, 0);
    CREATE TABLE Parts_CarLoadout (TeamID INTEGER, LoadoutID INTEGER, PartType INTEGER,
      DesignID INTEGER, ItemID INTEGER);
    INSERT INTO Parts_CarLoadout VALUES
      (3, 1, 4, 585, 2953), (3, 1, 7, 516, 2631), (3, 2, 4, 585, 2924), (1, 1, 4, 99, 10);
    CREATE TABLE Parts_Designs_StatValues (DesignID INTEGER, PartStat INTEGER,
      Value FLOAT, UnitValue FLOAT, DesignFocus INTEGER, ExpertiseGain FLOAT, ExpertiseEffect FLOAT);
    INSERT INTO Parts_Designs_StatValues VALUES
      (585, 3, 675.7, 67.57, 1, 36.3, 0.7), (585, 11, 1, 1, 0, 0, 0), (585, 15, 0, 3800, 0, 0, 0),
      (516, 7, 800, 4.0, 1, 20, 0.8), (99, 3, 500, 50, 1, 10, 0.5);
  `);
  const octets = Buffer.from(db.export());
  db.close();
  return octets;
}

/**
 * Emballe la base comme un .sav : préfixe (bourrage + checksum GVAS du
 * main en hexa, comme le vrai fichier), signature, entête, bloc zlib.
 */
function fauxSav(base) {
  const bloc = zlib.deflateSync(base);
  const entete = Buffer.alloc(5 + 16);
  entete.writeInt32LE(bloc.length, 5); // taille compressée
  entete.writeInt32LE(base.length, 9); // taille de main.db
  return Buffer.concat([
    Buffer.alloc(101_000, 7),
    Buffer.from(`Checksum\0StrProperty\0${md5(base)}\0`, "latin1"),
    SIGNATURE,
    entete,
    bloc,
  ]);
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
  // Météo par séance : identifiant de manche + bitmask par séance.
  assert.equal(s.calendrier[2].mancheId, 216);
  assert.deepEqual(s.calendrier[2].meteo, { essais: 4, qualifs: 2, course: 32 });

  // Gabarits météo : ordre calendaire, circuit désactivé exclu, sprint lu.
  assert.deepEqual(s.meteo, [
    { circuitId: 2, circuit: "Bahreïn", pluieMin: 0, pluieMax: 0, sprint: false },
    { circuitId: 1, circuit: "Albert Park", pluieMin: 0.214, pluieMax: 0.214, sprint: true },
  ]);

  // Évolutions : écurie jouée, voiture 1 seulement, stat obsolète (11) exclue.
  assert.deepEqual(s.evolutions, [
    { type: 4, designId: 585, stats: [{ stat: 3, unite: 67.57 }, { stat: 15, unite: 3800 }] },
    { type: 7, designId: 516, stats: [{ stat: 7, unite: 4 }] },
  ]);
});

// ---------------------------------------------------------------------
// Écriture (phase 2)
// ---------------------------------------------------------------------

async function contexteEcriture() {
  const dossier = await fauxDossier();
  const dossierBackups = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-backups-"));
  const chemin = path.join(dossier, "autosave.sav");
  return { dossier, dossierBackups, chemin, avant: fs.readFileSync(chemin) };
}

test("ecrireSauvegarde modifie solde, stat et météo, avec copie de secours", async () => {
  const { dossier, dossierBackups, chemin, avant } = await contexteEcriture();
  const resultat = await ecrireSauvegarde({
    modifications: {
      soldes: [{ ecurieId: 3, solde: 123_456_789 }],
      stats: [
        { numero: 69, attribut: "cornering", valeur: 99 },
        { numero: 6, attribut: "cornering", valeur: 97 }, // dépasse Max (95) : Max suit
      ],
      meteo: [{ circuitId: 2, pluieMin: 0, pluieMax: 0.4 }],
      sprints: [{ circuitId: 2, sprint: true }, { circuitId: 1, sprint: false }],
      seances: [{ mancheId: 216, seance: "course", etat: 16 }],
      evolutions: [{ designId: 585, stat: 3, unite: 80 }],
    },
    dossier,
    dossierBackups,
    ouvert: async () => false,
  });
  assert.equal(resultat.ok, true);
  assert.equal(resultat.changements, 8);

  // Copie de secours identique à l'original, octet pour octet.
  const backup = fs.readFileSync(path.join(dossierBackups, resultat.backup));
  assert.equal(md5(backup), md5(avant));

  // Les nouvelles valeurs se relisent dans le fichier réécrit.
  const relu = await lireSauvegarde({ dossier });
  assert.equal(relu.ok, true);
  assert.equal(relu.sauvegarde.ecuries.find((e) => e.id === 3).solde, 123_456_789);
  const ver = relu.sauvegarde.pilotes.find((p) => p.numero === 69);
  assert.deepEqual(ver.stats.cornering, { valeur: 99, maximum: 100 });
  const had = relu.sauvegarde.pilotes.find((p) => p.numero === 6);
  assert.deepEqual(had.stats.cornering, { valeur: 97, maximum: 97 });
  assert.deepEqual(relu.sauvegarde.meteo[0], {
    circuitId: 2, circuit: "Bahreïn", pluieMin: 0, pluieMax: 0.4, sprint: true,
  });
  assert.equal(relu.sauvegarde.meteo[1].sprint, false);
  // La séance course de la manche à venir est passée de forte pluie (32) à pluie (16).
  assert.deepEqual(relu.sauvegarde.calendrier[2].meteo, { essais: 4, qualifs: 2, course: 16 });
  // L'évolution : UnitValue posée à 80, Value interne suit le même rapport.
  const aileron = relu.sauvegarde.evolutions.find((p) => p.designId === 585);
  assert.deepEqual(aileron.stats.find((st) => st.stat === 3), { stat: 3, unite: 80 });
  const SQL = await require("sql.js")();
  const relecture = new SQL.Database(new Uint8Array(deplierMainDb(fs.readFileSync(chemin))));
  const [valeur] = relecture.exec(
    "SELECT Value FROM Parts_Designs_StatValues WHERE DesignID = 585 AND PartStat = 3"
  )[0].values[0];
  relecture.close();
  assert.ok(Math.abs(valeur - (675.7 * 80) / 67.57) < 1e-6);

  // Le checksum GVAS du préfixe suit la nouvelle base.
  const contenu = fs.readFileSync(chemin);
  assert.ok(contenu.includes(Buffer.from(md5(deplierMainDb(contenu)), "latin1")));
});

test("ecrireSauvegarde refuse quand le jeu tourne, sans toucher au fichier", async () => {
  const { dossier, dossierBackups, chemin, avant } = await contexteEcriture();
  const resultat = await ecrireSauvegarde({
    modifications: { soldes: [{ ecurieId: 3, solde: 1 }] },
    dossier,
    dossierBackups,
    ouvert: async () => true,
  });
  assert.deepEqual(resultat, { ok: false, motif: "jeu-ouvert" });
  assert.equal(md5(fs.readFileSync(chemin)), md5(avant));
});

test("ecrireSauvegarde refuse une cible inconnue sans rien écrire", async () => {
  const { dossier, dossierBackups, chemin, avant } = await contexteEcriture();
  const resultat = await ecrireSauvegarde({
    modifications: { soldes: [{ ecurieId: 42, solde: 1 }] },
    dossier,
    dossierBackups,
    ouvert: async () => false,
  });
  assert.deepEqual(resultat, { ok: false, motif: "cible-inconnue" });
  assert.equal(md5(fs.readFileSync(chemin)), md5(avant));
});

test("ecrireSauvegarde refuse la météo d'une manche déjà courue", async () => {
  const { dossier, dossierBackups, chemin, avant } = await contexteEcriture();
  const resultat = await ecrireSauvegarde({
    // 199 est finie (State 2) : la condition State = 0 ne matche aucune ligne.
    modifications: { seances: [{ mancheId: 199, seance: "course", etat: 16 }] },
    dossier,
    dossierBackups,
    ouvert: async () => false,
  });
  assert.deepEqual(resultat, { ok: false, motif: "cible-inconnue" });
  assert.equal(md5(fs.readFileSync(chemin)), md5(avant));
});

test("ecrireSauvegarde valide bornes et formes avant tout", async () => {
  const { dossier, dossierBackups } = await contexteEcriture();
  const cas = [
    {},
    { stats: [{ numero: 69, attribut: "cornering", valeur: 101 }] },
    { stats: [{ numero: 69, attribut: "chassis", valeur: 50 }] },
    { meteo: [{ circuitId: 2, pluieMin: 0.6, pluieMax: 0.4 }] },
    { soldes: [{ ecurieId: 3, solde: 1.5 }] },
    { sprints: [{ circuitId: 2, sprint: 1 }] },
    { seances: [{ mancheId: 216, seance: "course", etat: 3 }] },
    { seances: [{ mancheId: 216, seance: "warmup", etat: 16 }] },
  ];
  for (const modifications of cas) {
    const resultat = await ecrireSauvegarde({
      modifications,
      dossier,
      dossierBackups,
      ouvert: async () => false,
    });
    assert.deepEqual(resultat, { ok: false, motif: "valeur-invalide" }, JSON.stringify(modifications));
  }
});

test("lireSauvegarde dit quand il n'y a pas de sauvegarde", async () => {
  const vide = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-vide-"));
  assert.deepEqual(await lireSauvegarde({ dossier: vide }), {
    ok: false,
    motif: "sauvegarde-introuvable",
  });
});
