const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { SIGNATURE } = require("../replay");

// Fabrique de fichiers a la forme d'un replay, pour les tests.
//
// Aucun vrai replay dans le depot : un vrai fichier porte le pseudonyme
// et l'identifiant de compte de trente joueurs. Les fichiers d'essai sont
// fabriques ici, sur la forme relevee le 9 decembre 2026 (client 2.4.2.1).

const PSEUDONYME_TIERS = "JoueurTiers_42";
const PSEUDONYME_JOUEUR = "ProprietaireDuCompte";
const COMPTE_TIERS = 501234567;

function dossierTemporaire(prefixe = "dfx-replay-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefixe));
}

function blocDebut(surcharge = {}) {
  return {
    clientVersionFromExe: "2.4.2.0",
    clientVersionFromXml: "World of Tanks v.2.4.2.1 #1011",
    dateTime: "09.12.2026 23:25:13",
    mapName: "38_mannerheim_line",
    gameplayID: "ctf",
    battleType: 1,
    playerVehicle: "ussr-R45_IS-7",
    playerName: PSEUDONYME_JOUEUR,
    playerID: 500000001,
    regionCode: "EU",
    hasMods: false,
    vehicles: {
      101: { name: PSEUDONYME_JOUEUR, team: 1, vehicleType: "ussr:R45_IS-7" },
      102: { name: PSEUDONYME_TIERS, clanAbbrev: "CLAN", team: 2, vehicleType: "usa:A85_T110E3" },
    },
    ...surcharge,
  };
}

/**
 * Quatre chars, deux par equipe, a la forme de la section `vehicles` :
 * une liste de passages par char, avec le compte de son joueur.
 */
function vehiculesParDefaut() {
  return {
    101: [{ accountDBID: 500000001, team: 1, damageDealt: 5644, kills: 4, xp: 10218, deathReason: -1 }],
    102: [{ accountDBID: COMPTE_TIERS, team: 2, damageDealt: 100, kills: 1, xp: 310, deathReason: 0 }],
    103: [{ accountDBID: 502222222, team: 1, damageDealt: 6000, kills: 1, xp: 900, deathReason: 0 }],
    104: [{ accountDBID: 503333333, team: 2, damageDealt: 2400, kills: 0, xp: 700, deathReason: 0 }],
  };
}

function blocResultats({ personnel = {}, commun = {}, equipe = 1, vehicules = vehiculesParDefaut() } = {}) {
  return [
    {
      arenaUniqueID: 123456789012345,
      common: { duration: 479, winnerTeam: 1, finishReason: 1, bonusType: 1, arenaTypeID: 19, ...commun },
      personal: {
        7169: {
          team: equipe,
          damageDealt: 5644,
          kills: 4,
          spotted: 2,
          shots: 23,
          directHits: 19,
          piercings: 14,
          damageAssistedRadio: 310,
          damageAssistedTrack: 120,
          damageBlockedByArmor: 980,
          damageReceived: 1500,
          xp: 10218,
          originalXP: 10218,
          credits: 75597,
          lifeTime: 479,
          deathReason: -1,
          mileage: 1657,
          capturePoints: 0,
          droppedCapturePoints: 12,
          champInconnuDeLaProchaineVersion: 7,
          details: { "(102, 0)": { damageDealt: 800 } },
          ...personnel,
        },
        avatar: { avatarKills: 0 },
      },
      players: { [COMPTE_TIERS]: { name: PSEUDONYME_TIERS, realName: PSEUDONYME_TIERS, clanDBID: 9 } },
      vehicles: vehicules,
      avatars: {},
    },
    { 102: { name: PSEUDONYME_TIERS } },
    { 102: { frags: 1 } },
  ];
}

/** Ecrit un fichier a la forme d'un replay : en-tete, blocs, puis une suite binaire. */
function fabriquer(dossier, { blocs = [], signature = SIGNATURE, annonces, suite = Buffer.alloc(64, 0xab), nom = "essai.wotreplay" } = {}) {
  const morceaux = [];
  const tete = Buffer.alloc(8);
  tete.writeUInt32LE(signature >>> 0, 0);
  tete.writeUInt32LE(annonces ?? blocs.length, 4);
  morceaux.push(tete);
  for (const bloc of blocs) {
    const corps = Buffer.isBuffer(bloc) ? bloc : Buffer.from(typeof bloc === "string" ? bloc : JSON.stringify(bloc), "utf8");
    const longueur = Buffer.alloc(4);
    longueur.writeUInt32LE(corps.length, 0);
    morceaux.push(longueur, corps);
  }
  morceaux.push(suite);
  const chemin = path.join(dossier, nom);
  fs.writeFileSync(chemin, Buffer.concat(morceaux));
  return chemin;
}

module.exports = {
  COMPTE_TIERS,
  PSEUDONYME_JOUEUR,
  PSEUDONYME_TIERS,
  blocDebut,
  blocResultats,
  dossierTemporaire,
  fabriquer,
  vehiculesParDefaut,
};
