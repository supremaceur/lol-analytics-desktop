const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { SIGNATURE, construireBilan, lireBilan, pourLesTests } = require("../replay");

const { lireBlocs } = pourLesTests;

// Aucun vrai replay dans le depot : un vrai fichier porte le pseudonyme
// et l'identifiant de compte de trente joueurs. Les fichiers d'essai sont
// fabriques ici, sur la forme relevee le 9 decembre 2026 (client 2.4.2.1).

const PSEUDONYME_TIERS = "JoueurTiers_42";
const PSEUDONYME_JOUEUR = "ProprietaireDuCompte";
const COMPTE_TIERS = 501234567;

function dossierTemporaire() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dfx-replay-"));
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

function blocResultats({ personnel = {}, commun = {}, equipe = 1 } = {}) {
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
      vehicles: { 102: [{ accountDBID: COMPTE_TIERS, damageDealt: 100 }] },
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

// ---- lecture des blocs ---------------------------------------------

test("une bataille suivie jusqu'au bout rend ses deux blocs", () => {
  const chemin = fabriquer(dossierTemporaire(), { blocs: [blocDebut(), blocResultats()] });
  const lu = lireBlocs(chemin);
  assert.equal(lu.ok, true);
  assert.equal(lu.blocs.length, 2);
  assert.equal(lu.blocs[0].mapName, "38_mannerheim_line");
});

test("une bataille quittee avant la fin ne rend qu'un bloc", () => {
  const chemin = fabriquer(dossierTemporaire(), { blocs: [blocDebut()] });
  const lu = lireBlocs(chemin);
  assert.equal(lu.ok, true);
  assert.equal(lu.blocs.length, 1);
});

test("le fichier temporaire ecrit pendant la bataille est refuse", () => {
  // Releve le 9 decembre 2026 : `temp.wotreplay` ne porte pas la signature.
  const chemin = fabriquer(dossierTemporaire(), { blocs: [blocDebut()], signature: 0x0000000b });
  assert.deepEqual(lireBlocs(chemin), { ok: false, raison: "signature" });
});

test("un nombre de blocs invraisemblable est refuse sans rien lire de plus", () => {
  const chemin = fabriquer(dossierTemporaire(), { blocs: [blocDebut()], annonces: 24 });
  assert.deepEqual(lireBlocs(chemin), { ok: false, raison: "blocs" });
});

test("un fichier sans bloc est refuse", () => {
  const chemin = fabriquer(dossierTemporaire(), { blocs: [] });
  assert.deepEqual(lireBlocs(chemin), { ok: false, raison: "blocs" });
});

test("une longueur de bloc qui depasse le fichier est refusee", () => {
  const dossier = dossierTemporaire();
  const chemin = path.join(dossier, "tronque.wotreplay");
  const tete = Buffer.alloc(12);
  tete.writeUInt32LE(SIGNATURE, 0);
  tete.writeUInt32LE(1, 4);
  tete.writeUInt32LE(50_000, 8);
  fs.writeFileSync(chemin, Buffer.concat([tete, Buffer.from("{}")]));
  assert.deepEqual(lireBlocs(chemin), { ok: false, raison: "longueur" });
});

test("un bloc plus gros que la limite est refuse", () => {
  const enorme = Buffer.alloc(3 * 1024 * 1024, 0x20);
  const chemin = fabriquer(dossierTemporaire(), { blocs: [enorme] });
  assert.deepEqual(lireBlocs(chemin), { ok: false, raison: "longueur" });
});

test("un bloc qui n'est pas du JSON est refuse", () => {
  const chemin = fabriquer(dossierTemporaire(), { blocs: ["ceci n'est pas du JSON"] });
  assert.deepEqual(lireBlocs(chemin), { ok: false, raison: "json" });
});

test("un fichier absent, un dossier ou un fichier trop court ne jettent pas", () => {
  const dossier = dossierTemporaire();
  assert.deepEqual(lireBlocs(path.join(dossier, "absent.wotreplay")), { ok: false, raison: "illisible" });
  assert.deepEqual(lireBlocs(dossier), { ok: false, raison: "illisible" });
  const court = path.join(dossier, "court.wotreplay");
  fs.writeFileSync(court, Buffer.from([1, 2, 3]));
  assert.deepEqual(lireBlocs(court), { ok: false, raison: "illisible" });
});

test("la suite binaire du fichier n'est jamais lue", () => {
  // La suite est volontairement enorme : si elle etait chargee, la
  // lecture depasserait de loin la somme des blocs.
  const dossier = dossierTemporaire();
  const corps = Buffer.from(JSON.stringify(blocDebut()), "utf8");
  const chemin = fabriquer(dossier, { blocs: [corps], suite: Buffer.alloc(4 * 1024 * 1024, 0xcd) });
  const lectures = [];
  const origine = fs.readSync;
  fs.readSync = (...args) => {
    const lus = origine(...args);
    lectures.push(lus);
    return lus;
  };
  try {
    assert.equal(lireBlocs(chemin).ok, true);
  } finally {
    fs.readSync = origine;
  }
  // En-tete, longueur du bloc, bloc : pas un octet de plus.
  assert.ok(lectures.length > 0, "la lecture ne passe plus par fs.readSync");
  assert.equal(lectures.reduce((somme, n) => somme + n, 0), 8 + 4 + corps.length);
});

test("un second bloc abime laisse le premier : la bataille garde sa fiche reduite", () => {
  const dossier = dossierTemporaire();
  for (const [nom, second] of [["json", "pas du JSON"], ["absent", null]]) {
    const blocs = second === null ? [blocDebut()] : [blocDebut(), second];
    const lu = lireBlocs(fabriquer(dossier, { blocs, annonces: 2, suite: Buffer.alloc(0), nom: `${nom}.wotreplay` }));
    assert.equal(lu.ok, true, nom);
    assert.equal(lu.blocs.length, 1, nom);
  }
});

test("une longueur nulle ou maximale est refusee", () => {
  const dossier = dossierTemporaire();
  for (const longueur of [0, 0xffffffff]) {
    const tete = Buffer.alloc(12);
    tete.writeUInt32LE(SIGNATURE, 0);
    tete.writeUInt32LE(1, 4);
    tete.writeUInt32LE(longueur, 8);
    const chemin = path.join(dossier, `longueur-${longueur}.wotreplay`);
    fs.writeFileSync(chemin, Buffer.concat([tete, Buffer.alloc(64, 0x7b)]));
    assert.deepEqual(lireBlocs(chemin), { ok: false, raison: "longueur" });
  }
});

// ---- construction du bilan -----------------------------------------

test("le bilan d'une bataille complete porte le resultat et les chiffres du joueur", () => {
  const bilan = construireBilan([blocDebut(), blocResultats()]);
  assert.equal(bilan.complet, true);
  assert.equal(bilan.resultat, "victoire");
  assert.equal(bilan.debut, "2026-12-09T23:25:13");
  assert.equal(bilan.carte, "38_mannerheim_line");
  assert.equal(bilan.char, "ussr-R45_IS-7");
  assert.equal(bilan.mode, "ctf");
  assert.equal(bilan.typeDeBataille, 1);
  assert.equal(bilan.versionDuJeu, "2.4.2.1");
  assert.equal(bilan.dureeSecondes, 479);
  assert.equal(bilan.survie, true);
  assert.deepEqual(bilan.chiffres, {
    degats: 5644,
    destructions: 4,
    detections: 2,
    tirs: 23,
    tirsAuBut: 19,
    penetrations: 14,
    degatsAssistes: 430,
    degatsBloques: 980,
    degatsRecus: 1500,
    experience: 10218,
    credits: 75597,
    survieSecondes: 479,
    distanceMetres: 1657,
    pointsDeCapture: 0,
    pointsDeDefense: 12,
  });
});

test("defaite, match nul et destruction se lisent dans les blocs", () => {
  const defaite = construireBilan([blocDebut(), blocResultats({ equipe: 2 })]);
  assert.equal(defaite.resultat, "defaite");
  const nul = construireBilan([blocDebut(), blocResultats({ commun: { winnerTeam: 0 } })]);
  assert.equal(nul.resultat, "nul");
  const detruit = construireBilan([blocDebut(), blocResultats({ personnel: { deathReason: 0, lifeTime: 212 } })]);
  assert.equal(detruit.survie, false);
  assert.equal(detruit.chiffres.survieSecondes, 212);
});

test("une bataille quittee donne une fiche reduite, sans rien inventer", () => {
  const bilan = construireBilan([blocDebut()]);
  assert.equal(bilan.complet, false);
  assert.equal(bilan.resultat, null);
  assert.equal(bilan.dureeSecondes, null);
  assert.equal(bilan.survie, null);
  assert.equal(bilan.chiffres, null);
  assert.equal(bilan.carte, "38_mannerheim_line");
  assert.equal(bilan.char, "ussr-R45_IS-7");
  assert.equal(bilan.debut, "2026-12-09T23:25:13");
});

test("aucune donnee d'un autre joueur, ni le pseudonyme du joueur, ne passe dans le bilan", () => {
  for (const blocs of [[blocDebut(), blocResultats()], [blocDebut()]]) {
    const texte = JSON.stringify(construireBilan(blocs));
    assert.equal(texte.includes(PSEUDONYME_TIERS), false);
    assert.equal(texte.includes(PSEUDONYME_JOUEUR), false);
    assert.equal(texte.includes(String(COMPTE_TIERS)), false);
    assert.equal(texte.includes("500000001"), false);
    assert.equal(texte.includes("CLAN"), false);
  }
});

test("un champ inconnu est ignore, un champ absent ou abime vaut null", () => {
  const bilan = construireBilan([
    blocDebut(),
    blocResultats({ personnel: { kills: undefined, shots: "beaucoup", xp: Number.NaN, damageDealt: -5, credits: 1e12 } }),
  ]);
  assert.equal("champInconnuDeLaProchaineVersion" in bilan.chiffres, false);
  assert.equal(bilan.chiffres.destructions, null);
  assert.equal(bilan.chiffres.tirs, null);
  assert.equal(bilan.chiffres.experience, null);
  assert.equal(bilan.chiffres.degats, null);
  assert.equal(bilan.chiffres.credits, null);
});

test("un texte trop long, inattendu ou d'un autre type est refuse, pas arrange", () => {
  const bilan = construireBilan([
    blocDebut({ mapName: "x".repeat(500), playerVehicle: "<script>alert(1)</script>", gameplayID: 12 }),
  ]);
  assert.equal(bilan.carte, null);
  assert.equal(bilan.char, null);
  assert.equal(bilan.mode, null);
});

test("sans date de bataille plausible, il n'y a pas de bilan", () => {
  for (const dateTime of ["hier soir", "99.99.9999 99:99:99", "31.13.2026 10:00:00", undefined, 20261209]) {
    assert.equal(construireBilan([blocDebut({ dateTime })]), null, String(dateTime));
  }
});

test("le bilan n'a que les cles prevues : rien d'autre ne peut sortir du module", () => {
  const bilan = construireBilan([blocDebut(), blocResultats()]);
  assert.deepEqual(Object.keys(bilan).sort(), [
    "carte", "char", "chiffres", "complet", "debut", "dureeSecondes", "id", "mode",
    "resultat", "survie", "typeDeBataille", "versionDuJeu",
  ]);
  assert.deepEqual(Object.keys(bilan.chiffres).sort(), [
    "credits", "degats", "degatsAssistes", "degatsBloques", "degatsRecus", "destructions", "detections",
    "distanceMetres", "experience", "penetrations", "pointsDeCapture", "pointsDeDefense", "survieSecondes",
    "tirs", "tirsAuBut",
  ]);
  assert.deepEqual(Object.keys(construireBilan([blocDebut()])).sort(), Object.keys(bilan).sort());
});

test("plusieurs chars joues dans une bataille : les compteurs s'additionnent", () => {
  const resultats = blocResultats();
  resultats[0].personal[9999] = { team: 1, damageDealt: 1000, kills: 1, deathReason: 0, lifeTime: 100 };
  resultats[0].personal[7169].deathReason = 0;
  const bilan = construireBilan([blocDebut(), resultats]);
  assert.equal(bilan.chiffres.degats, 6644);
  assert.equal(bilan.chiffres.destructions, 5);
  assert.equal(bilan.chiffres.survieSecondes, 579);
  assert.equal(bilan.survie, false);
});

test("une section personnelle sans char exploitable ne donne qu'une fiche reduite", () => {
  const resultats = blocResultats();
  resultats[0].personal = { avatar: {}, 7169: "texte", 7170: [1, 2] };
  assert.equal(construireBilan([blocDebut(), resultats]).complet, false);
});

test("deux batailles differentes ont deux identifiants, la meme bataille garde le sien", () => {
  const un = construireBilan([blocDebut(), blocResultats()]);
  const encore = construireBilan([blocDebut(), blocResultats()]);
  const autre = construireBilan([blocDebut({ dateTime: "09.12.2026 23:35:39", mapName: "35_steppes" })]);
  assert.equal(un.id, encore.id);
  assert.notEqual(un.id, autre.id);
  assert.match(un.id, /^[0-9a-f]{16}$/);
  // L'identifiant de bataille du serveur ne sort pas tel quel.
  assert.equal(JSON.stringify(un).includes("123456789012345"), false);
});

test("des blocs qui n'ont pas la forme attendue ne donnent aucun bilan", () => {
  assert.equal(construireBilan([]), null);
  assert.equal(construireBilan(null), null);
  assert.equal(construireBilan(["texte"]), null);
  assert.equal(construireBilan([[1, 2, 3]]), null);
  // Un second bloc abime ne fait pas perdre la fiche reduite.
  const bilan = construireBilan([blocDebut(), { pas: "une liste" }]);
  assert.equal(bilan.complet, false);
});

test("lireBilan enchaine la lecture et la construction", () => {
  const dossier = dossierTemporaire();
  const complet = lireBilan(fabriquer(dossier, { blocs: [blocDebut(), blocResultats()], nom: "a.wotreplay" }));
  assert.equal(complet.ok, true);
  assert.equal(complet.bilan.complet, true);
  assert.deepEqual(lireBilan(path.join(dossier, "absent.wotreplay")), { ok: false, raison: "illisible" });
  assert.deepEqual(lireBilan(fabriquer(dossier, { blocs: [blocDebut()], signature: 0xb, nom: "temp.wotreplay" })), {
    ok: false,
    raison: "signature",
  });
  assert.deepEqual(lireBilan(fabriquer(dossier, { blocs: [{ sans: "date" }], nom: "b.wotreplay" })), {
    ok: false,
    raison: "forme",
  });
});
