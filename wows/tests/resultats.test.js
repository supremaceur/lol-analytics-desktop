const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { creerLecteurDesBatailles } = require("../batailles");
const { creerBlowfish } = require("../blowfish");
const { brancherWows } = require("../pont");
const { CLE, PAQUET_RESULTATS, SIGNATURE, equipesDe, lireReplay } = require("../resultats");

// Aucun vrai replay dans le depot : il porte vingt-quatre joueurs.

const MOI = 500000001;
const TUEUR = 501234567;
const PSEUDO = "ProprietaireDuCompte";
const TIERS = "JoueurTiers_42";

function contenu(surcharge = {}) {
  const moi = [MOI, PSEUDO, 0, "CLAN", true, 111395, 1, null, 45.5, { secret: TIERS }];
  return {
    accountDBID: MOI,
    playersPublicInfo: { [MOI]: moi, [TUEUR]: [TUEUR, TIERS, 1, "AUTRE", false, 99, 2, null, 99, {}], "-7": [-7, "Robot", 1, "", false, 200000, 1, TUEUR, 12] },
    commonList: [6144910292021093, 4221, 1797386127, 1, "scenario"],
    privateDataList: [1, TUEUR, 0, 0, 2, 17, 0, [178556, 0, 0, 1538, 0], [["liste"], 150000, 1], [], "au-dela", TIERS],
    ...surcharge,
  };
}

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const paquet = (type, corps) => Buffer.concat([u32(corps.length), u32(type), Buffer.alloc(4), corps]);

function chiffrer(clair) {
  const plein = Buffer.concat([clair, Buffer.alloc((8 - (clair.length % 8)) % 8)]);
  const { chiffrer: bloc } = creerBlowfish(CLE);
  let g = 0;
  let d = 0;
  for (let i = 0; i < plein.length; i += 8) {
    const x = plein.readUInt32BE(i);
    const y = plein.readUInt32BE(i + 4);
    const [a, b] = bloc((x ^ g) >>> 0, (y ^ d) >>> 0);
    plein.writeUInt32BE(a, i);
    plein.writeUInt32BE(b, i + 4);
    g = x;
    d = y;
  }
  return plein;
}

function poser(dossier, { resultats = contenu(), nom = "20261216_025457_A_B.wowsreplay", dateTime = "16.12.2026 02:54:57" } = {}) {
  const texte = resultats === null ? null : Buffer.from(JSON.stringify(resultats));
  const flux = Buffer.concat([
    paquet(8, Buffer.alloc(50, 7)),
    ...(texte ? [paquet(PAQUET_RESULTATS, Buffer.concat([u32(texte.length), texte]))] : []),
    paquet(9, Buffer.alloc(3)),
  ]);
  const comprime = zlib.deflateSync(flux);
  const bloc = Buffer.from(JSON.stringify({ dateTime, playerName: PSEUDO, matchGroup: "pvp" }));
  const chemin = path.join(dossier, nom);
  fs.writeFileSync(chemin, Buffer.concat([u32(SIGNATURE), u32(2), u32(bloc.length), bloc, u32(0), u32(flux.length), u32(comprime.length), chiffrer(comprime)]));
  const avant = new Date(Date.now() - 60_000);
  fs.utimesSync(chemin, avant, avant);
  return chemin;
}

test("Blowfish : vecteurs de controle publies par son auteur", () => {
  const zero = creerBlowfish(Buffer.alloc(8));
  assert.deepEqual(zero.chiffrer(0, 0), [0x4ef99745, 0x6198dd78]);
  assert.deepEqual(zero.dechiffrer(0x4ef99745, 0x6198dd78), [0, 0]);
  const plein = creerBlowfish(Buffer.alloc(8, 0xff));
  assert.deepEqual(plein.chiffrer(0xffffffff, 0xffffffff), [0x51866fd5, 0xb85ecb8a]);
});

test("seule la ligne du joueur sort, en nombres : ni nom, ni compte", () => {
  const lu = lireReplay(poser(dossierTemporaire()), null).resultats;
  assert.deepEqual(lu, {
    taille: 10,
    valeurs: { 4: 1, 5: 111395, 6: 1, 8: 45.5 },
    rangs: { 5: 2, 8: 1 },
    commun: [null, 4221, 1797386127, 1, null],
    prive: [1, null, 0, 0, 2, 17, 0, [178556, 0, 0, 1538, 0], [null, 150000, 1], []],
  });
  const texte = JSON.stringify(lu);
  for (const interdit of [PSEUDO, TIERS, "CLAN", String(MOI), String(TUEUR)]) assert.ok(!texte.includes(interdit));
});

test("sans resultats, abime ou incoherent : null, jamais d'erreur", () => {
  const dossier = dossierTemporaire();
  assert.equal(lireReplay(poser(dossier, { resultats: null }), null).resultats, null);
  assert.equal(lireReplay(poser(dossier, { resultats: contenu({ accountDBID: 42 }) }), null).resultats, null);
  assert.equal(lireReplay(poser(dossier, { resultats: contenu({ privateDataList: null }) }), null).resultats, null);
  const abime = poser(dossier);
  const octets = fs.readFileSync(abime);
  for (const casse of [octets.subarray(0, 40), Buffer.alloc(200, 1), Buffer.concat([octets.subarray(0, 4), Buffer.alloc(300, 0xff)])]) {
    fs.writeFileSync(abime, casse);
    assert.equal(lireReplay(abime, null).resultats, null);
  }
  assert.equal(lireReplay(path.join(dossier, "absent"), null).resultats, null);
});

test("les replays s'ouvrent un par un, le plus recent d'abord, une seule fois", () => {
  const racine = dossierTemporaire();
  const dossier = path.join(racine, "replays");
  fs.mkdirSync(dossier);
  poser(dossier, { nom: "20261206_065322_A_B.wowsreplay", dateTime: "06.12.2026 06:53:22", resultats: null });
  poser(dossier);
  const { lire, ouvrirSuivant } = creerLecteurDesBatailles();
  const vus = () => lire([racine], Date.now()).map((b) => ("resultats" in b ? (b.resultats?.taille ?? null) : "attente"));
  assert.deepEqual(vus(), ["attente", "attente"]);
  assert.equal(ouvrirSuivant(), true);
  assert.deepEqual(vus(), [10, "attente"]);
  assert.equal(ouvrirSuivant(), true);
  assert.deepEqual(vus(), [10, null]);
  assert.equal(ouvrirSuivant(), false);
});

test("la page recoit les resultats sans les demander ; lecture eteinte, rien n'est ouvert", async (t) => {
  const racine = dossierTemporaire();
  fs.mkdirSync(path.join(racine, "replays"));
  poser(path.join(racine, "replays"));
  const appels = new Map();
  const envois = [];
  const pont = brancherWows({
    app: { getPath: () => dossierTemporaire(), isPackaged: true },
    ipcMain: { handle: (nom, f) => appels.set(nom, f) },
    journal: () => {},
    fenetre: () => ({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (_nom, v) => envois.push(v) } }),
    estHoteAutorise: () => true,
    installations: () => [{ racine, version: "15.11" }],
  });
  t.after(() => pont.arreter());
  const site = { senderFrame: { url: "https://draftelyx.fr/wows" } };
  appels.get("rift:wows-obtenir")(site);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(envois.length, 0);
  appels.get("rift:wows-lire-batailles")(site, true);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(envois.length, 1);
  assert.equal(envois[0].batailles[0].resultats.valeurs[5], 111395);
});

test("les deux equipes : pseudonyme, clan et nombres de chaque joueur, robots compris, sans numero de compte", () => {
  const lues = equipesDe(contenu({ playersPublicInfo: { [MOI]: [MOI, PSEUDO, 0, "CLAN", true, 111395, 1, null, 45.5], [TUEUR]: [TUEUR, TIERS, 1, "AUTRE", false, 99, 2, null, 99], "-7": [-7, ":Robot:", 1, "", false, 200000, 1, TUEUR, 12], 502: [1, 2] } }));
  assert.deepEqual(lues, {
    taille: 9,
    gagnante: 1,
    joueurs: [
      { nom: PSEUDO, clan: "CLAN", moi: true, valeurs: [null, null, 0, null, 1, 111395, 1, null, 45.5] },
      { nom: TIERS, clan: "AUTRE", moi: false, valeurs: [null, null, 1, null, 0, 99, 2, null, 99] },
      { nom: ":Robot:", clan: "", moi: false, valeurs: [null, null, 1, null, 0, 200000, 1, TUEUR, 12] },
    ],
  });
  // Un texte inattendu a la place du pseudonyme ne passe pas ; sans la ligne du joueur, rien.
  assert.equal(equipesDe(contenu({ playersPublicInfo: { [MOI]: [MOI, "<b>x</b>", 0, "trop-long-pour-un-clan", 1, 2, 3, 4] } })).joueurs[0].nom, "");
  assert.equal(equipesDe(contenu({ accountDBID: 1 })), null);
  assert.equal(equipesDe(null), null);
});

test("la page demande les equipes d'une bataille ; a sa fin, reglage allume, leur detail s'ouvre une fois", async (t) => {
  const racine = dossierTemporaire();
  fs.mkdirSync(path.join(racine, "replays"));
  const appels = new Map();
  const pages = [];
  const journal = [];
  const pont = brancherWows({
    app: { getPath: () => dossierTemporaire(), isPackaged: true },
    ipcMain: { handle: (nom, f) => appels.set(nom, f) },
    journal: (ligne) => journal.push(ligne),
    fenetre: () => ({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: () => {} } }),
    estHoteAutorise: (hote) => hote === "draftelyx.fr",
    ouvrirPage: (page) => pages.push(page),
    installations: () => [{ racine, version: "15.11" }],
  });
  t.after(() => pont.arreter());
  const site = { senderFrame: { url: "https://draftelyx.fr/wows/batailles" } };
  const appeler = (nom, valeur, de = site) => appels.get(`rift:wows-${nom}`)(de, valeur);
  // Bataille finie apres l'ouverture de l'application.
  const chemin = poser(path.join(racine, "replays"));
  const fin = new Date(Date.now() - 4000);
  fs.utimesSync(chemin, fin, fin);

  // Lecture eteinte : rien, meme pour une bataille qui existe.
  assert.equal(appeler("equipes", "0123456789abcdef"), null);
  appeler("lire-batailles", true);
  await new Promise((r) => setTimeout(r, 900));
  const { id } = appeler("obtenir").batailles[0];
  const lues = appeler("equipes", id);
  assert.equal(lues.etat, "lu");
  assert.deepEqual([lues.taille, lues.gagnante, lues.joueurs.length, lues.joueurs[0].nom, lues.joueurs[0].moi], [10, 1, 2, PSEUDO, true]);
  assert.deepEqual(appeler("equipes", "0123456789abcdef"), { etat: "absent" });
  assert.equal(appeler("equipes", "../x"), null);
  assert.equal(appeler("equipes", id, { senderFrame: { url: "https://exemple.invalid/" } }), null);

  // Reglage eteint : aucune page ne s'ouvre. Allume : une fois, sur cette bataille.
  pont.observer();
  assert.deepEqual(pages, []);
  // Allume, mais une autre bataille a commence : rien tant qu'elle dure, et le journal dit pourquoi.
  const enCours = path.join(racine, "replays", "tempArenaInfo.json");
  fs.writeFileSync(enCours, "{}");
  assert.equal(appeler("modifier-reglages", { detailEnFin: true }).instantane.reglages.detailEnFin, true);
  pont.observer();
  pont.observer();
  assert.deepEqual(pages, []);
  assert.equal(journal.filter((l) => l.includes("pas ouvert (autre bataille en cours)")).length, 1);
  fs.rmSync(enCours);
  pont.observer();
  pont.observer();
  assert.deepEqual(pages, [`wows/batailles?equipes=${id}`]);
  // Jamais de pseudonyme au journal.
  assert.ok(!journal.join("\n").includes(PSEUDO) && !journal.join("\n").includes(TIERS));
});
