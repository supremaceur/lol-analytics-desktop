// =====================================================================
// DRAFTELYX — F1 Manager 2024 : lecture de la sauvegarde carriere
// =====================================================================
//
// LECTURE SEULE (phase 1 de l'editeur). La derniere sauvegarde carriere
// est deplie en memoire : le .sav embarque des bases SQLite compressees
// derriere une signature connue. Format (fait technique, reimplemente,
// aucun code tiers) :
//   ... | signature None,None | 5 octets | i32 total | i32 taille main.db
//   | i32 backup1 | i32 backup2 | bloc zlib (bases accolees)
// La base est ouverte avec sql.js (SQLite en WebAssembly, aucun module
// natif) ; rien n'est ecrit, ni dans le dossier du jeu ni ailleurs.
// La page ne recoit ni chemin ni empreinte : le nom du fichier, la date
// et les donnees de jeu, rien d'autre.

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const SIGNATURE = Buffer.concat([
  Buffer.from([0x00, 0x05, 0x00, 0x00, 0x00]),
  Buffer.from("None", "latin1"),
  Buffer.from([0x00, 0x05, 0x00, 0x00, 0x00]),
  Buffer.from("None", "latin1"),
]);

/** Une sauvegarde plus petite n'est pas une carriere (fichiers de config). */
const TAILLE_MIN = 100_000;

/** Jour 0 des sauvegardes = 1er janvier 1900 (verifie sur le calendrier 2026). */
const EPOQUE_MS = Date.UTC(1900, 0, 1);

/** TrackID -> nom du circuit (releve du chantier F1M, telemetry/reader.py). */
const CIRCUITS = {
  1: "Albert Park", 2: "Bahreïn", 3: "Shanghai", 4: "Bakou", 5: "Barcelone",
  6: "Monaco", 7: "Montréal", 8: "Paul Ricard", 9: "Red Bull Ring",
  10: "Silverstone", 11: "Djeddah", 12: "Hungaroring", 13: "Spa-Francorchamps",
  14: "Monza", 15: "Marina Bay", 16: "Sotchi", 17: "Suzuka", 18: "Mexico",
  19: "Austin", 20: "Interlagos", 21: "Yas Marina", 22: "Miami",
  23: "Zandvoort", 24: "Imola", 25: "Las Vegas", 26: "Qatar",
};

/** StatID -> attribut pilote (Staff_Enum_PerformanceStatTypes). */
const STATS_PILOTE = {
  2: "cornering", 3: "braking", 4: "control", 5: "smoothness",
  6: "adaptability", 7: "overtaking", 8: "defence", 9: "acceleration",
  10: "accuracy",
};

function dossierSauvegardes() {
  const base = process.env.LOCALAPPDATA;
  if (!base) return null;
  return path.join(base, "F1Manager24", "Saved", "SaveGames");
}

/** La sauvegarde carriere la plus recente du dossier, ou null. */
function derniereSauvegarde(dossier = dossierSauvegardes()) {
  if (!dossier || !fs.existsSync(dossier)) return null;
  let meilleure = null;
  for (const nom of fs.readdirSync(dossier)) {
    if (!nom.toLowerCase().endsWith(".sav")) continue;
    const chemin = path.join(dossier, nom);
    let infos;
    try {
      infos = fs.statSync(chemin);
    } catch {
      continue;
    }
    if (!infos.isFile() || infos.size <= TAILLE_MIN) continue;
    if (!meilleure || infos.mtimeMs > meilleure.modifieeMs) {
      meilleure = { chemin, nom, modifieeMs: infos.mtimeMs };
    }
  }
  return meilleure;
}

/** Extrait la base principale (octets SQLite) du contenu d'un .sav. */
function deplierMainDb(contenu) {
  const pos = contenu.lastIndexOf(SIGNATURE);
  if (pos < 0) throw new Error("signature introuvable dans la sauvegarde");
  const entete = pos + SIGNATURE.length + 5;
  const tailleMain = contenu.readInt32LE(entete + 4);
  const brut = zlib.inflateSync(contenu.subarray(entete + 16));
  return brut.subarray(0, tailleMain);
}

// "[StaffName_Surname_Verstappen]" -> "Verstappen" ;
// "[STRING_LITERAL:Value=|McLaughlin|]" -> "McLaughlin".
// Le suffixe numerique des doublons du pool de noms ("Wache1") est retire.
function nettoyerNom(cle) {
  if (typeof cle !== "string") return "";
  let s = cle.replace(/^\[|\]$/g, "");
  const litteral = s.match(/Value=\|(.*?)\|/);
  s = litteral ? litteral[1] : s.split("_").pop();
  return s.replace(/\d+$/, "");
}

function codePilote(nomFamille) {
  return nomFamille
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .slice(0, 3);
}

function jourEnDate(jour) {
  return new Date(EPOQUE_MS + jour * 86_400_000).toISOString().slice(0, 10);
}

function lignes(db, sql, params = {}) {
  const stmt = db.prepare(sql);
  const resultat = [];
  try {
    stmt.bind(params);
    while (stmt.step()) resultat.push(stmt.getAsObject());
  } finally {
    stmt.free();
  }
  return resultat;
}

let sqlJsPret = null;
function moteurSql() {
  if (!sqlJsPret) {
    const initSqlJs = require("sql.js");
    sqlJsPret = initSqlJs({
      locateFile: (fichier) => require.resolve(`sql.js/dist/${fichier}`),
    });
  }
  return sqlJsPret;
}

/**
 * Lit la derniere sauvegarde carriere et en tire l'instantane de la
 * phase 1 : ecuries (solde, rang prevu), pilotes titulaires (attributs,
 * contrat), calendrier de la saison en cours.
 *
 * @param {{ dossier?: string | null }} [options] dossier remplacable en test
 * @returns {Promise<{ok: true, sauvegarde: object} | {ok: false, motif: string}>}
 */
async function lireSauvegarde({ dossier } = {}) {
  const sauvegarde = derniereSauvegarde(dossier === undefined ? dossierSauvegardes() : dossier);
  if (!sauvegarde) return { ok: false, motif: "sauvegarde-introuvable" };

  let db;
  try {
    const SQL = await moteurSql();
    db = new SQL.Database(new Uint8Array(deplierMainDb(fs.readFileSync(sauvegarde.chemin))));
  } catch {
    return { ok: false, motif: "sauvegarde-illisible" };
  }

  try {
    const joueur = lignes(db, 'SELECT "TeamID" AS id FROM "Player"')[0];

    const contrats = lignes(db, `
      SELECT n."Number" AS numero, n."CurrentHolder" AS staffId,
             c."FirstName" AS prenom, c."LastName" AS nom,
             c."TeamID" AS ecurieId, c."PosInTeam" AS poste,
             c."Salary" AS salaire, c."EndSeason" AS finContrat
      FROM "Staff_DriverNumbers" n
      JOIN "Staff_Contracts_View" c ON c."StaffID" = n."CurrentHolder"
      WHERE c."Formula" = 1 AND c."ContractType" = 0 AND c."PosInTeam" IN (1, 2)
      ORDER BY c."TeamID", c."PosInTeam"`);

    const ecuriesPilotes = new Set(contrats.map((c) => c.ecurieId));
    const ecuries = lignes(db, `
      SELECT t."TeamID" AS id, t."TeamName" AS nom,
             t."PredictedRanking" AS rangPrevu, t."Formula" AS formule,
             b."Balance" AS solde
      FROM "Teams" t
      LEFT JOIN "Finance_TeamBalance" b ON b."TeamID" = t."TeamID"
      ORDER BY t."TeamID"`)
      .filter((e) => e.formule === 1 || ecuriesPilotes.has(e.id))
      .map(({ formule: _formule, ...e }) => ({ ...e, nom: nettoyerNom(e.nom) }));

    const parStaff = new Map();
    for (const s of lignes(db, `
      SELECT "StaffID" AS staffId, "StatID" AS statId,
             "Val" AS valeur, "Max" AS maximum
      FROM "Staff_PerformanceStats" WHERE "StatID" BETWEEN 2 AND 10`)) {
      const attribut = STATS_PILOTE[s.statId];
      if (!attribut) continue;
      if (!parStaff.has(s.staffId)) parStaff.set(s.staffId, {});
      parStaff.get(s.staffId)[attribut] = { valeur: s.valeur, maximum: s.maximum };
    }

    const pilotes = contrats.map((c) => {
      const nom = nettoyerNom(c.nom);
      return {
        numero: c.numero,
        prenom: nettoyerNom(c.prenom),
        nom,
        code: codePilote(nom),
        ecurieId: c.ecurieId,
        poste: c.poste,
        salaire: c.salaire,
        finContrat: c.finContrat,
        stats: parStaff.get(c.staffId) ?? {},
      };
    });

    const saison = lignes(db, 'SELECT MAX("SeasonID") AS saison FROM "Races"')[0]?.saison ?? null;
    const calendrier = lignes(db, `
      SELECT "TrackID" AS circuitId, "Day" AS jour, "State" AS etat
      FROM "Races" WHERE "SeasonID" = $saison ORDER BY "Day"`, { $saison: saison })
      .map((course, rang) => ({
        manche: rang + 1,
        circuit: CIRCUITS[course.circuitId] ?? `Circuit ${course.circuitId}`,
        date: jourEnDate(course.jour),
        etat: course.etat === 2 ? "finie" : course.etat === 1 ? "en-cours" : "a-venir",
      }));

    return {
      ok: true,
      sauvegarde: {
        nom: sauvegarde.nom,
        modifiee: new Date(sauvegarde.modifieeMs).toISOString(),
        saison,
        ecurieJoueur: joueur ? joueur.id : null,
        ecuries,
        pilotes,
        calendrier,
      },
    };
  } catch {
    return { ok: false, motif: "sauvegarde-illisible" };
  } finally {
    db.close();
  }
}

module.exports = { lireSauvegarde, derniereSauvegarde, deplierMainDb, nettoyerNom, SIGNATURE };
