// =====================================================================
// DRAFTELYX — F1 Manager 2024 : lecture de la sauvegarde carriere
// =====================================================================
//
// Lecture (phase 1) et ECRITURE (phase 2) de la derniere sauvegarde
// carriere : le .sav embarque des bases SQLite compressees derriere une
// signature connue. Format (fait technique, reimplemente, aucun code
// tiers ; verifie sur v1.11 le 27/12/2026) :
//   GVAS ... | signature None,None | 5 octets | i32 taille COMPRESSEE
//   | i32 taille main.db | i32 backup1 | i32 backup2
//   | bloc zlib (bases accolees, decompresse = main+b1+b2) jusqu'a la fin
// Le prefixe GVAS porte deux StrProperty `Checksum` : md5(main.db) en
// hexa (MetaData) et md5(backup2) (m_metadataBackup). A l'ecriture, le
// md5 du nouveau main remplace l'ancien, octet pour octet (meme taille).
// Garde-fous d'ecriture (MODS.md, cadrage du 27/12) : refus jeu ouvert,
// copie de secours OBLIGATOIRE et verifiee avant d'ecrire, ecriture par
// fichier temporaire puis renommage, relecture de controle apres coup.
// La base est ouverte avec sql.js (SQLite en WebAssembly, aucun module
// natif). La page ne recoit ni chemin ni empreinte : le nom du fichier,
// la date et les donnees de jeu, rien d'autre.

const crypto = require("node:crypto");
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

/**
 * Decoupe un .sav : prefixe GVAS (en-tete de tailles compris) et les
 * trois bases decompressees.
 */
function decouperSav(contenu) {
  const pos = contenu.lastIndexOf(SIGNATURE);
  if (pos < 0) throw new Error("signature introuvable dans la sauvegarde");
  const entete = pos + SIGNATURE.length + 5;
  const tailleMain = contenu.readInt32LE(entete + 4);
  const tailleB1 = contenu.readInt32LE(entete + 8);
  const brut = zlib.inflateSync(contenu.subarray(entete + 16));
  return {
    avant: Buffer.from(contenu.subarray(0, entete)),
    main: brut.subarray(0, tailleMain),
    backup1: brut.subarray(tailleMain, tailleMain + tailleB1),
    backup2: brut.subarray(tailleMain + tailleB1),
  };
}

/** Extrait la base principale (octets SQLite) du contenu d'un .sav. */
function deplierMainDb(contenu) {
  return decouperSav(contenu).main;
}

const md5Hex = (octets) => crypto.createHash("md5").update(octets).digest("hex");

/**
 * Reassemble un .sav apres remplacement de la base principale : bloc
 * recompresse, en-tete de tailles recalcule, checksum GVAS du main mis a
 * jour dans le prefixe (remplacement a taille egale). Jette si l'ancien
 * checksum n'est pas dans le prefixe (format inattendu : ne rien ecrire).
 */
function assemblerSav(morceaux, nouveauMain) {
  const ancien = Buffer.from(md5Hex(morceaux.main), "latin1");
  const nouveau = Buffer.from(md5Hex(nouveauMain), "latin1");
  const avant = Buffer.from(morceaux.avant);
  const position = avant.indexOf(ancien);
  if (position < 0) throw new Error("checksum du main introuvable dans le prefixe");
  nouveau.copy(avant, position);
  if (avant.indexOf(ancien, position + 1) >= 0) {
    throw new Error("checksum du main present deux fois : format inattendu");
  }

  const bloc = zlib.deflateSync(
    Buffer.concat([nouveauMain, morceaux.backup1, morceaux.backup2])
  );
  const entete = Buffer.alloc(16);
  entete.writeInt32LE(bloc.length, 0);
  entete.writeInt32LE(nouveauMain.length, 4);
  entete.writeInt32LE(morceaux.backup1.length, 8);
  entete.writeInt32LE(morceaux.backup2.length, 12);
  return Buffer.concat([avant, entete, bloc]);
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

    const meteo = lignes(db, `
      SELECT "TrackID" AS circuitId, "RainMin" AS pluieMin, "RainMax" AS pluieMax,
             "WeekendType" AS typeWeekend
      FROM "Races_Templates" WHERE "Disabled" = 0 ORDER BY "WeekOfYear"`)
      .map(({ typeWeekend, ...m }) => ({
        ...m,
        circuit: CIRCUITS[m.circuitId] ?? `Circuit ${m.circuitId}`,
        sprint: typeWeekend === 1,
      }));

    // Evolutions voiture de l'ecurie jouee : pieces montees sur la
    // voiture 1 (les deux voitures partagent les memes designs) et
    // leurs stats (DRSDelta, appuis, preservation des pneus...).
    // UnitValue = valeur affichee par le jeu ; Value (interne) suit
    // proportionnellement a l'ecriture. Stats 11/12 : obsoletes.
    const evolutions = [];
    if (joueur) {
      const parType = new Map();
      for (const v of lignes(db, `
        SELECT l."PartType" AS type, l."DesignID" AS designId,
               v."PartStat" AS stat, v."UnitValue" AS unite
        FROM "Parts_CarLoadout" l
        JOIN "Parts_Designs_StatValues" v ON v."DesignID" = l."DesignID"
        WHERE l."TeamID" = $equipe AND l."LoadoutID" = 1
          AND v."PartStat" NOT IN (11, 12)
        ORDER BY l."PartType", v."PartStat"`, { $equipe: joueur.id })) {
        if (!parType.has(v.type)) {
          parType.set(v.type, { type: v.type, designId: v.designId, stats: [] });
          evolutions.push(parType.get(v.type));
        }
        parType.get(v.type).stats.push({ stat: v.stat, unite: v.unite });
      }
    }

    const saison = lignes(db, 'SELECT MAX("SeasonID") AS saison FROM "Races"')[0]?.saison ?? null;
    const calendrier = lignes(db, `
      SELECT "RaceID" AS mancheId, "TrackID" AS circuitId, "Day" AS jour, "State" AS etat,
             "WeatherStatePractice" AS essais, "WeatherStateQualifying" AS qualifs,
             "WeatherStateRace" AS course
      FROM "Races" WHERE "SeasonID" = $saison ORDER BY "Day"`, { $saison: saison })
      .map((course, rang) => ({
        manche: rang + 1,
        mancheId: course.mancheId,
        circuit: CIRCUITS[course.circuitId] ?? `Circuit ${course.circuitId}`,
        date: jourEnDate(course.jour),
        etat: course.etat === 2 ? "finie" : course.etat === 1 ? "en-cours" : "a-venir",
        // Meteo d'ouverture par seance : bitmask 1/2/4 sec, 8/16/32 pluie.
        meteo: { essais: course.essais, qualifs: course.qualifs, course: course.course },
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
        meteo,
        evolutions,
      },
    };
  } catch {
    return { ok: false, motif: "sauvegarde-illisible" };
  } finally {
    db.close();
  }
}

// --------------------------------------------------------------------
// Phase 2 : ecriture
// --------------------------------------------------------------------

const STAT_ID = Object.fromEntries(Object.entries(STATS_PILOTE).map(([id, nom]) => [nom, Number(id)]));
const MODIFS_MAX = 300;

/** Etats meteo acceptes (bitmask du jeu) : sec 1/2/4, pluie 8/16/32. */
const ETATS_METEO = [1, 2, 4, 8, 16, 32];

/** Colonnes de Races par seance (rain + etat). */
const SEANCES = {
  essais: ["RainPractice", "WeatherStatePractice"],
  qualifs: ["RainQualifying", "WeatherStateQualifying"],
  course: ["RainRace", "WeatherStateRace"],
};

const estEntier = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const estTaux = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

/**
 * Valide la forme et les bornes des modifications demandees par la page.
 * Rend la liste a plat `{sql, params}` ou null si quelque chose cloche.
 */
function preparerModifications(modifications) {
  if (typeof modifications !== "object" || modifications === null) return null;
  const { soldes = [], stats = [], meteo = [], sprints = [], seances = [], evolutions = [] } = modifications;
  if (![soldes, stats, meteo, sprints, seances, evolutions].every(Array.isArray)) return null;
  const nombre =
    soldes.length + stats.length + meteo.length + sprints.length + seances.length + evolutions.length;
  if (nombre === 0 || nombre > MODIFS_MAX) return null;

  const ordres = [];
  for (const m of soldes) {
    if (!estEntier(m?.ecurieId, 1, 999) || !estEntier(m?.solde, -2_000_000_000, 2_000_000_000)) return null;
    ordres.push({
      sql: 'UPDATE "Finance_TeamBalance" SET "Balance" = $v WHERE "TeamID" = $id',
      params: { $v: m.solde, $id: m.ecurieId },
    });
  }
  for (const m of stats) {
    const statId = STAT_ID[m?.attribut];
    if (!statId || !estEntier(m?.numero, 1, 99) || !estEntier(m?.valeur, 0, 100)) return null;
    ordres.push({
      sql: `UPDATE "Staff_PerformanceStats"
            SET "Val" = $v, "Max" = CASE WHEN "Max" < $v THEN $v ELSE "Max" END
            WHERE "StatID" = $stat
              AND "StaffID" = (SELECT "CurrentHolder" FROM "Staff_DriverNumbers" WHERE "Number" = $n)`,
      params: { $v: m.valeur, $stat: statId, $n: m.numero },
    });
  }
  for (const m of meteo) {
    if (!estEntier(m?.circuitId, 1, 99) || !estTaux(m?.pluieMin) || !estTaux(m?.pluieMax)) return null;
    if (m.pluieMin > m.pluieMax) return null;
    ordres.push({
      sql: 'UPDATE "Races_Templates" SET "RainMin" = $a, "RainMax" = $b WHERE "TrackID" = $id',
      params: { $a: m.pluieMin, $b: m.pluieMax, $id: m.circuitId },
    });
  }
  // Meteo d'ouverture d'une seance d'un GP A VENIR (saison en cours
  // comprise) : la condition State = 0 empeche de toucher une manche
  // courue ou en cours — une manche finie compte alors 0 ligne, donc
  // cible-inconnue et rien n'est ecrit.
  for (const m of seances) {
    const colonnes = SEANCES[m?.seance];
    if (!colonnes || !estEntier(m?.mancheId, 1, 99999)) return null;
    if (!ETATS_METEO.includes(m?.etat)) return null;
    ordres.push({
      sql: `UPDATE "Races" SET "${colonnes[0]}" = $pluie, "${colonnes[1]}" = $etat
            WHERE "RaceID" = $id AND "State" = 0`,
      params: { $pluie: m.etat >= 8 ? 1 : 0, $etat: m.etat, $id: m.mancheId },
    });
  }
  // Stat d'une piece (evolutions voiture) : la page donne la nouvelle
  // valeur AFFICHEE (UnitValue) ; la valeur interne (Value) suit
  // proportionnellement, sans formule a deviner. La garde UnitValue > 0
  // protege la division (une stat a zero compte 0 ligne -> cible-inconnue).
  for (const m of evolutions) {
    if (!estEntier(m?.designId, 1, 999999) || !estEntier(m?.stat, 0, 15)) return null;
    if (typeof m?.unite !== "number" || !Number.isFinite(m.unite)) return null;
    if (m.unite <= 0 || m.unite > 10000) return null;
    ordres.push({
      sql: `UPDATE "Parts_Designs_StatValues"
            SET "Value" = "Value" * $u / "UnitValue", "UnitValue" = $u
            WHERE "DesignID" = $d AND "PartStat" = $s AND "UnitValue" > 0`,
      params: { $u: m.unite, $d: m.designId, $s: m.stat },
    });
  }
  // Week-end sprint ou classique : le gabarit, donc les saisons generees
  // APRES le changement (la saison en cours garde ses week-ends).
  for (const m of sprints) {
    if (!estEntier(m?.circuitId, 1, 99) || typeof m?.sprint !== "boolean") return null;
    ordres.push({
      sql: 'UPDATE "Races_Templates" SET "WeekendType" = $t WHERE "TrackID" = $id',
      params: { $t: m.sprint ? 1 : 0, $id: m.circuitId },
    });
  }
  return ordres;
}

/**
 * Applique des modifications a la derniere sauvegarde carriere.
 *
 * Ordre immuable : valider -> refuser jeu ouvert -> copie de secours
 * verifiee -> base modifiee en memoire -> fichier temporaire -> renommage
 * -> relecture de controle. Le moindre accroc rend {ok:false, motif} et
 * laisse la sauvegarde d'origine intacte (ou sa copie de secours a cote).
 *
 * @param {object} contexte
 * @param {object} contexte.modifications { soldes?, stats?, meteo? }
 * @param {string} contexte.dossierBackups ou poser les copies de secours
 * @param {(m: string) => void} [contexte.journal]
 * @param {() => Promise<boolean>} [contexte.ouvert] remplacable en test
 * @param {string | null} [contexte.dossier] dossier des .sav, pour les tests
 */
async function ecrireSauvegarde({ modifications, dossierBackups, journal = () => {}, ouvert, dossier }) {
  const ordres = preparerModifications(modifications);
  if (!ordres) return { ok: false, motif: "valeur-invalide" };

  const verifierJeu = ouvert ?? require("./mods").jeuOuvert;
  if (await verifierJeu()) return { ok: false, motif: "jeu-ouvert" };

  const sauvegarde = derniereSauvegarde(dossier === undefined ? dossierSauvegardes() : dossier);
  if (!sauvegarde) return { ok: false, motif: "sauvegarde-introuvable" };

  let contenu, morceaux, db;
  try {
    contenu = fs.readFileSync(sauvegarde.chemin);
    morceaux = decouperSav(contenu);
    const SQL = await moteurSql();
    db = new SQL.Database(new Uint8Array(morceaux.main));
  } catch {
    return { ok: false, motif: "sauvegarde-illisible" };
  }

  let nouveauMain;
  try {
    for (const ordre of ordres) {
      db.run(ordre.sql, ordre.params);
      if (db.getRowsModified() !== 1) return { ok: false, motif: "cible-inconnue" };
    }
    nouveauMain = Buffer.from(db.export());
  } catch {
    return { ok: false, motif: "sauvegarde-illisible" };
  } finally {
    db.close();
  }

  let assemble;
  try {
    assemble = assemblerSav(morceaux, nouveauMain);
  } catch {
    return { ok: false, motif: "format-inattendu" };
  }

  // Copie de secours obligatoire, verifiee octet pour octet avant d'ecrire.
  const horodatage = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const nomBackup = `${sauvegarde.nom}.${horodatage}.backup`;
  try {
    fs.mkdirSync(dossierBackups, { recursive: true });
    const cheminBackup = path.join(dossierBackups, nomBackup);
    fs.writeFileSync(cheminBackup, contenu);
    if (md5Hex(fs.readFileSync(cheminBackup)) !== md5Hex(contenu)) {
      return { ok: false, motif: "backup-impossible" };
    }
  } catch {
    return { ok: false, motif: "backup-impossible" };
  }

  try {
    const temporaire = `${sauvegarde.chemin}.draftelyx.tmp`;
    fs.writeFileSync(temporaire, assemble);
    fs.renameSync(temporaire, sauvegarde.chemin);
  } catch {
    return { ok: false, motif: "ecriture-impossible" };
  }

  try {
    const relu = deplierMainDb(fs.readFileSync(sauvegarde.chemin));
    if (md5Hex(relu) !== md5Hex(nouveauMain)) return { ok: false, motif: "verification-echouee" };
  } catch {
    return { ok: false, motif: "verification-echouee" };
  }

  journal(`[f1m-editeur] sauvegarde modifiee (${ordres.length} changement(s), copie ${nomBackup})`);
  return { ok: true, backup: nomBackup, changements: ordres.length };
}

module.exports = {
  lireSauvegarde,
  ecrireSauvegarde,
  derniereSauvegarde,
  deplierMainDb,
  decouperSav,
  assemblerSav,
  nettoyerNom,
  SIGNATURE,
};
