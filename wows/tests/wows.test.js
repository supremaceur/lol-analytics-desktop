const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire, fabriquer } = require("../../wot/tests/fabrique-replay");
const { BATAILLES_MAX, construireBataille, creerLecteurDesBatailles, empreinte, lireDebut } = require("../batailles");
const { examinerInstallation, installationsWows, lireVersion } = require("../installation");
const { FICHIER_REGLAGES, brancherWows } = require("../pont");

/** Forme relevee sur un client EU 15.11, le 16 decembre 2026. */
const GAME_INFO = `<?xml version="1.0" encoding="utf-8"?>
<protocol name="game_info" version="2.16" wgc_publisher_id="wargaming">
    <game>
        <id>WOWS.WW.PRODUCTION</id>
        <part_versions>
            <version name="client" installed="15.11.0.0.13699633" available="15.12.0.0.13700000"/>
            <version name="locale" installed="15.10.0.0.1" available="15.11.0.0.13699633"/>
        </part_versions>
    </game>
</protocol>`;

const JOUEUR = "ProprietaireDuCompte";
const TIERS = "JoueurTiers_42";
const NOM = "20261206_065322_PJSB018-Yamato-1944_47_Sleeping_Giant.wowsreplay";

function bloc(surcharge = {}) {
  return {
    matchGroup: "pvp",
    gameMode: 7,
    clientVersionFromExe: "15,11,0,13699633",
    mapDisplayName: "47_Sleeping_Giant",
    mapName: "spaces/47_Sleeping_Giant",
    scenario: "domination_4point",
    gameType: "RandomBattle",
    dateTime: "06.12.2026 06:53:22",
    playerID: 12345,
    playerName: JOUEUR,
    playerVehicle: "PJSB018-Yamato-1944",
    vehicles: [
      { shipId: 4276041424, relation: 0, id: 1, name: JOUEUR },
      { shipId: 4277090288, relation: 2, id: 2, name: TIERS },
    ],
    ...surcharge,
  };
}

/** Replay a la forme reelle : trois blocs, le deuxieme vide, le troisieme illisible. */
function poserReplay(racine, { nom = NOM, age = 60_000, ...surcharge } = {}) {
  const dossier = path.join(racine, "replays");
  fs.mkdirSync(dossier, { recursive: true });
  const chemin = fabriquer(dossier, { nom, blocs: [bloc(surcharge), "", Buffer.alloc(26, 0xee)] });
  const date = new Date(Date.now() - age);
  fs.utimesSync(chemin, date, date);
  return chemin;
}

function fauxJeu() {
  const racine = path.join(dossierTemporaire("dfx-wows-"), "World_of_Warships");
  fs.mkdirSync(racine);
  fs.writeFileSync(path.join(racine, "WorldOfWarships.exe"), "");
  fs.writeFileSync(path.join(racine, "game_info.xml"), GAME_INFO);
  return racine;
}

test("la version installee se lit dans game_info.xml, pas celle a venir", () => {
  assert.deepEqual(lireVersion(GAME_INFO), { version: "15.11.0.0.13699633" });
});

test("le fichier d'un autre jeu, ou aucun fichier, est refuse", () => {
  assert.equal(lireVersion(GAME_INFO.replace("WOWS.WW", "WOT.EU")), null);
  assert.equal(lireVersion(null), null);
});

test("une installation exige l'executable et game_info.xml", () => {
  const racine = fauxJeu();
  assert.equal(examinerInstallation(racine)?.racine, racine);
  fs.rmSync(path.join(racine, "WorldOfWarships.exe"));
  assert.equal(examinerInstallation(racine), null);
  assert.equal(examinerInstallation("relatif"), null);
});

test("le Game Center designe le jeu ; les dossiers des autres jeux sont ignores", () => {
  const racine = fauxJeu();
  const apps = dossierTemporaire("dfx-apps-");
  for (const nom of ["wows.ww.production", "wot.eu.production"]) {
    fs.mkdirSync(path.join(apps, nom));
    fs.writeFileSync(path.join(apps, nom, "pointeur"), racine);
  }
  assert.deepEqual(installationsWows(apps), [{ racine, version: "15.11.0.0.13699633" }]);
  fs.rmSync(path.join(apps, "wows.ww.production"), { recursive: true });
  assert.deepEqual(installationsWows(apps), []);
});

test("la date du replay est l'heure du poste ; une date impossible est refusee", () => {
  assert.equal(lireDebut("06.12.2026 06:53:22"), new Date(2026, 11, 6, 6, 53, 22).toISOString());
  for (const fausse of ["31.02.2026 06:53:22", "06.12.2026 24:00:00", "2026-12-06", null]) {
    assert.equal(lireDebut(fausse), null);
  }
});

test("un replay de forme reelle donne la bataille, sans aucun pseudonyme", () => {
  const racine = fauxJeu();
  poserReplay(racine);
  const [bataille, ...autres] = creerLecteurDesBatailles().lire([racine], Date.now());
  assert.equal(autres.length, 0);
  const { id, ecritLe, ...reste } = bataille;
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.ok(Number.isFinite(Date.parse(ecritLe)));
  assert.deepEqual(reste, {
    debut: new Date(2026, 11, 6, 6, 53, 22).toISOString(),
    carte: "47_Sleeping_Giant",
    navire: "PJSB018-Yamato-1944",
    idNavire: 4276041424,
    mode: "pvp",
    typeDeBataille: "RandomBattle",
    scenario: "domination_4point",
    versionDuJeu: "15.11.0.13699633",
    joueur: empreinte(JOUEUR.toUpperCase()),
  });
  const texte = JSON.stringify(bataille);
  assert.ok(!texte.includes(JOUEUR) && !texte.includes(TIERS) && !texte.includes(racine));
});

test("le navire n'est pas devine si le joueur n'est pas designe une seule fois", () => {
  for (const vehicles of [undefined, [], [{ shipId: 1, relation: 1 }], [{ shipId: 1, relation: 0 }, { shipId: 2, relation: 0 }]]) {
    assert.equal(construireBataille(bloc({ vehicles }), 0).idNavire, null);
  }
});

test("fichier temporaire, en cours d'ecriture ou abime : ignore sans erreur", () => {
  const racine = fauxJeu();
  poserReplay(racine, { nom: "temp.wowsreplay" });
  poserReplay(racine, { nom: "20261206_070000_A_B.wowsreplay", age: 0 });
  fs.writeFileSync(path.join(racine, "replays", "20261206_080000_A_B.wowsreplay"), "pas un replay");
  assert.deepEqual(creerLecteurDesBatailles().lire([racine], Date.now()), []);
  assert.deepEqual(creerLecteurDesBatailles().lire([path.join(racine, "absent")], Date.now()), []);
});

test("un nouveau replay s'ajoute en tete, un replay supprime disparait", () => {
  const racine = fauxJeu();
  const premier = poserReplay(racine);
  const { lire } = creerLecteurDesBatailles();
  assert.equal(lire([racine], Date.now()).length, 1);
  poserReplay(racine, { nom: "20261207_100000_A_B.wowsreplay", dateTime: "07.12.2026 10:00:00", mapDisplayName: "15_NE_north" });
  assert.deepEqual(lire([racine], Date.now()).map((b) => b.carte), ["15_NE_north", "47_Sleeping_Giant"]);
  fs.rmSync(premier);
  assert.deepEqual(lire([racine], Date.now()).map((b) => b.carte), ["15_NE_north"]);
});

test("au-dela de la limite, les plus recentes sont gardees", () => {
  const racine = fauxJeu();
  for (let i = 0; i <= BATAILLES_MAX; i += 1) {
    const minute = String(i % 60).padStart(2, "0");
    const heure = String(Math.floor(i / 60)).padStart(2, "0");
    poserReplay(racine, { nom: `20261206_${heure}${minute}00_A_B.wowsreplay`, dateTime: `06.12.2026 ${heure}:${minute}:00` });
  }
  const lues = creerLecteurDesBatailles().lire([racine], Date.now());
  assert.equal(lues.length, BATAILLES_MAX);
  assert.equal(lues.at(-1).debut, new Date(2026, 11, 6, 0, 1, 0).toISOString());
});

// ---- pont ------------------------------------------------------------

const SITE = { senderFrame: { url: "https://draftelyx.fr/wows/compagnon" } };

function brancher(t, racine, donnees = dossierTemporaire("dfx-wows-donnees-")) {
  const appels = new Map();
  const envois = [];
  const journal = [];
  let listees = 0;
  const pont = brancherWows({
    app: { getPath: () => donnees, isPackaged: true },
    ipcMain: { handle: (nom, f) => appels.set(nom, f) },
    journal: (message) => journal.push(message),
    fenetre: () => ({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (nom, v) => envois.push([nom, v]) } }),
    estHoteAutorise: (hote) => hote === "draftelyx.fr",
    installations: () => {
      listees += 1;
      return [{ racine, version: "15.11.0.0.1" }];
    },
  });
  t.after(() => pont.arreter());
  return {
    pont, envois, journal, donnees,
    listees: () => listees,
    obtenir: (evenement = SITE) => appels.get("rift:wows-obtenir")(evenement),
    regler: (valeur, evenement = SITE) => appels.get("rift:wows-lire-batailles")(evenement, valeur),
  };
}

test("eteint par defaut : le jeu est annonce, aucune bataille n'est lue", (t) => {
  const racine = fauxJeu();
  poserReplay(racine);
  const p = brancher(t, racine);
  assert.deepEqual(p.obtenir(), {
    reglages: { batailles: false, archive: false, ouvrirAvecLeJeu: false, detailEnFin: false },
    installations: [{ version: "15.11.0.0.1" }],
    batailles: [],
    archive: { nombre: 0, octets: 0 },
    mods: [
      ["reglette", "0.2.2"], ["parties-quittees", "0.1.2"], ["barres-equipes", "0.1.0"], ["marche-navires", "0.1.0"],
      ["panneaux-navires", "0.2.2", { opacite: 60, taille: 120 }], ["pr-joueurs", "0.3.0"], ["stats-session", "0.1.4", { opacite: 60 }], ["garage-hd", "0.1.4"], ["recap-degats", "0.1.0"], ["degats-equipes", "0.1.0"],
    ].map(([id, version, reglages]) => ({ id, version, etats: ["client-introuvable"], ...reglages })),
    tousLesMods: { autres: false, ranges: null },
  });
  p.pont.observer();
  assert.equal(p.envois.length, 0);
  assert.equal(p.listees(), 1);
});

test("active : les batailles sont rendues, et le reglage survit a un redemarrage", (t) => {
  const racine = fauxJeu();
  poserReplay(racine);
  const p = brancher(t, racine);
  assert.equal(p.regler(true).instantane.batailles.length, 1);
  assert.equal(brancher(t, racine, p.donnees).obtenir().batailles.length, 1);
  assert.equal(p.regler(false).instantane.batailles.length, 0);
});

test("la page n'est prevenue que d'un changement ; ni chemin ni pseudonyme ne sortent", (t) => {
  const racine = fauxJeu();
  const p = brancher(t, racine);
  p.regler(true);
  p.pont.observer();
  assert.equal(p.envois.length, 0);
  poserReplay(racine);
  p.pont.observer();
  p.pont.observer();
  assert.equal(p.envois.length, 1);
  assert.equal(p.envois[0][0], "rift:wows-changement");
  const sorti = JSON.stringify([p.envois, p.journal]);
  for (const interdit of [JOUEUR, TIERS, "World_of_Warships", "wowsreplay"]) assert.ok(!sorti.includes(interdit));
});

test("un appel d'ailleurs ou une valeur inattendue est refuse", (t) => {
  const p = brancher(t, fauxJeu());
  const ailleurs = { senderFrame: { url: "https://exemple.invalid/" } };
  assert.equal(p.obtenir(ailleurs), null);
  assert.deepEqual(p.regler(true, ailleurs), { ok: false, motif: "origine-refusee" });
  assert.deepEqual(p.regler("oui"), { ok: false, motif: "valeur-invalide" });
  assert.ok(!fs.existsSync(path.join(p.donnees, FICHIER_REGLAGES)));
});

test("un reglage illisible un instant ne coupe pas la lecture", (t) => {
  const racine = fauxJeu();
  poserReplay(racine);
  const p = brancher(t, racine);
  p.regler(true);
  fs.writeFileSync(path.join(p.donnees, FICHIER_REGLAGES), "{");
  assert.equal(p.obtenir().reglages.batailles, true);
});

test("les fichiers du module sont dans l'installeur", () => {
  const { build } = require("../../package.json");
  assert.ok(build.files.includes("wows/*.js"));
  assert.ok(build.files.includes("wows/mod/*"));
});
