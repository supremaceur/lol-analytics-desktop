const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { analyserProcessus, applicationOuverte, reconnaitre } = require("../agent");
const { creerArchive, dossierDeVersion, planifier } = require("../archive");
const { PAQUET_CREATION, PAQUET_NAVIRE_DU_JOUEUR, lireEquipement } = require("../equipement");
const { FICHIER_REGLAGES, canaux, commandeApplication, demarrageWindows, lireDrapeauxWows } = require("../lancement");
const { brancherWows } = require("../pont");

// ---- equipement ------------------------------------------------------

const NAVIRE = 4277090288;
const u32 = (...nombres) => {
  const b = Buffer.alloc(4 * nombres.length);
  nombres.forEach((n, i) => b.writeUInt32LE(n, 4 * i));
  return b;
};
const paquet = (type, corps) => Buffer.concat([u32(corps.length, type, 0), corps]);

/** Forme relevee sur un replay EU 15.11 : modules, emplacements, signaux, commandant. */
function creation(entite, { navire = NAVIRE, choisie = 11, competences = [0, 3, 2, 5, 7, 0, 0, 0, 0] } = {}) {
  return paquet(
    PAQUET_CREATION,
    Buffer.concat([
      u32(entite),
      Buffer.from([4, 0, 45, 255]),
      u32(1, navire, 80, 2, 901, 902, 0),
      u32(3, choisie, 2, 10, 11, 0, 2, 20, 21, 30, 1, 30),
      u32(2, 501, 502),
      u32(0, 0, 60),
      Buffer.from([0x30, 1, 0x31, 9, 9, 9, 9, 0, 6, ...competences]),
    ])
  );
}
const confier = (entite) => paquet(PAQUET_NAVIRE_DU_JOUEUR, u32(entite));

test("equipement : seul le navire confie au joueur est lu", () => {
  const flux = Buffer.concat([creation(7, { choisie: 10 }), creation(8), confier(8), creation(9)]);
  assert.deepEqual(lireEquipement(flux, NAVIRE), {
    ameliorations: [11, 30],
    signaux: [501, 502],
    competences: [[], [2, 5, 7], [], [], [], []],
  });
});

test("equipement : au moindre doute, rien", () => {
  const flux = (options) => Buffer.concat([creation(8, options), confier(8)]);
  assert.equal(lireEquipement(flux(), 42), null);
  assert.equal(lireEquipement(flux(), null), null);
  // Une amelioration absente des possibles : la forme a change.
  assert.equal(lireEquipement(flux({ choisie: 12 }), NAVIRE), null);
  assert.equal(lireEquipement(creation(8), NAVIRE), null);
  assert.equal(lireEquipement(Buffer.alloc(0), NAVIRE), null);
  // Commandant illisible : le reste est garde.
  const lu = lireEquipement(flux({ competences: [0, 3, 2, 2, 7, 0, 0, 0, 0] }), NAVIRE);
  assert.deepEqual(lu.competences, []);
  assert.deepEqual(lu.ameliorations, [11, 30]);
});

// ---- archive ---------------------------------------------------------

test("archive : les plus recents sont gardes, jusqu'a la limite", () => {
  const f = (nom, octets = 10) => ({ nom, octets });
  const plan = planifier([f("01"), f("03")], [f("02"), f("03"), f("04")], 30);
  assert.deepEqual(plan.copier.map((x) => x.nom).sort(), ["02", "04"]);
  assert.deepEqual(plan.effacer.map((x) => x.nom), ["01"]);
  // Une fois a la limite, rien ne bouge plus.
  assert.deepEqual(planifier([f("02"), f("03"), f("04")], [f("01"), f("02")], 30), { copier: [], effacer: [] });
  assert.equal(dossierDeVersion("15.11.0.13699633"), "15.11");
  assert.equal(dossierDeVersion(null), "version-inconnue");
});

test("archive : copie, range par version, ne touche pas au dossier du jeu", async () => {
  const jeu = dossierTemporaire();
  const dossier = path.join(dossierTemporaire(), "replays-wows");
  const chemin = path.join(jeu, "20261216_025457_A_B.wowsreplay");
  fs.writeFileSync(chemin, "replay");
  const archive = creerArchive({ dossier, journal: () => {} });
  const replays = [
    { chemin, octets: 6, version: "15.11.0.1" },
    { chemin: path.join(jeu, "20261215_000000_absent.wowsreplay"), octets: 6, version: null },
  ];
  await archive.archiver(replays);
  assert.deepEqual(archive.resume(), { nombre: 1, octets: 6 });
  assert.equal(fs.readFileSync(path.join(dossier, "15.11", path.basename(chemin)), "utf8"), "replay");
  assert.deepEqual(fs.readdirSync(jeu), [path.basename(chemin)]);

  // Le jeu efface le sien : la copie reste. Une copie interrompue est nettoyee.
  fs.rmSync(chemin);
  fs.writeFileSync(path.join(dossier, "15.11", "x.wowsreplay.partiel"), "x");
  await archive.archiver([]);
  assert.deepEqual(archive.resume(), { nombre: 1, octets: 6 });
  assert.equal(fs.readdirSync(path.join(dossier, "15.11")).length, 1);
});

// ---- ouverture avec le jeu -------------------------------------------

test("processus : seuls le jeu et son lanceur comptent", () => {
  const sortie = [
    '"WorldOfWarships.exe","1200","Console","1","12 K"',
    '"WorldOfWarships64.exe","1204","Console","1","4 000 000 K"',
    '"WorldOfWarshipsAutre.exe","1208","Console","1","12 K"',
    "Informations : aucune tache en service ne correspond aux criteres.",
  ].join("\r\n");
  assert.deepEqual(analyserProcessus(sortie), [1200, 1204]);
  const installations = [{ racine: "C:\\Games\\World_of_Warships", version: "15.11" }];
  assert.equal(reconnaitre("C:\\Games\\World_of_Warships\\WorldOfWarships.exe", installations).role, "lanceur");
  assert.equal(reconnaitre("c:\\games\\world_of_warships\\bin\\1\\bin64\\WorldOfWarships64.exe", installations).role, "jeu");
  assert.equal(reconnaitre("C:\\Games\\World_of_Warships_2\\WorldOfWarships.exe", installations), null);
});

test("lancement : drapeaux, commande et entree de demarrage distincts de World of Tanks", () => {
  const commande = commandeApplication({ executable: "x.exe", dossierApplication: null, ecranDuJeu: "secondaire" });
  assert.deepEqual(lireDrapeauxWows(commande.arguments), { section: true, jeuSurEcranSecondaire: true });
  assert.deepEqual(lireDrapeauxWows(["--wot"]), { section: false, jeuSurEcranSecondaire: false });
  const installee = demarrageWindows({ active: true, executable: "x.exe", dossierApplication: null });
  assert.deepEqual(installee, { openAtLogin: true, path: "x.exe", args: ["--agent-wows"], name: "DRAFTELYX World of Warships" });
  assert.notEqual(demarrageWindows({ active: true, executable: "e", dossierApplication: "C:\\s" }).name, installee.name);
});

function brancher(t, donnees) {
  const appels = new Map();
  const vus = { demarrages: [], guetteurs: 0, ouverts: [] };
  const pont = brancherWows({
    app: { getPath: () => donnees, getAppPath: () => "C:\\sources", isPackaged: true, setLoginItemSettings: (v) => vus.demarrages.push(v.openAtLogin) },
    ipcMain: { handle: (nom, f) => appels.set(nom, f) },
    journal: () => {},
    fenetre: () => null,
    estHoteAutorise: (hote) => hote === "draftelyx.fr",
    ouvrirDossier: async (chemin) => (vus.ouverts.push(chemin), ""),
    installations: () => [],
    guetter: () => (vus.guetteurs += 1),
  });
  t.after(() => pont.arreter());
  const site = { senderFrame: { url: "https://draftelyx.fr/wows/compagnon" } };
  return { vus, appeler: (nom, valeur, evenement = site) => appels.get(`rift:wows-${nom}`)(evenement, valeur) };
}

test("reglages : chacun garde les autres, et l'ouverture suit le sien", (t) => {
  const donnees = dossierTemporaire();
  const p = brancher(t, donnees);
  p.appeler("lire-batailles", true);
  assert.deepEqual(p.vus, { demarrages: [], guetteurs: 0, ouverts: [] });
  assert.equal(p.appeler("modifier-reglages", { ouvrirAvecLeJeu: true }).ok, true);
  assert.deepEqual(p.appeler("obtenir").reglages, { batailles: true, archive: false, ouvrirAvecLeJeu: true, detailEnFin: false });
  assert.deepEqual(p.vus, { demarrages: [true], guetteurs: 1, ouverts: [] });
  // Application relancee : le guetteur aussi, sans toucher au demarrage.
  assert.deepEqual(brancher(t, donnees).vus, { demarrages: [], guetteurs: 1, ouverts: [] });
  p.appeler("modifier-reglages", { ouvrirAvecLeJeu: false });
  assert.deepEqual(p.vus, { demarrages: [true, false], guetteurs: 1, ouverts: [] });
});

test("reglages : appel d'ailleurs, champ inconnu ou valeur inattendue refuses", async (t) => {
  const donnees = dossierTemporaire();
  const p = brancher(t, donnees);
  const ailleurs = { senderFrame: { url: "https://exemple.invalid/" } };
  assert.equal(p.appeler("modifier-reglages", { archive: true }, ailleurs).motif, "origine-refusee");
  for (const valeur of [null, {}, { archive: "oui" }, { batailles: true }, { archive: true, autre: true }]) {
    assert.equal(p.appeler("modifier-reglages", valeur).motif, "valeur-invalide");
  }
  assert.ok(!fs.existsSync(path.join(donnees, FICHIER_REGLAGES)));
  assert.deepEqual(await p.appeler("ouvrir-archive"), { ok: false });
  fs.mkdirSync(path.join(donnees, "replays-wows"));
  assert.deepEqual(await p.appeler("ouvrir-archive", undefined, ailleurs), { ok: false });
  assert.deepEqual(await p.appeler("ouvrir-archive"), { ok: true });
  assert.equal(p.vus.ouverts.length, 1);
});

test("le guetteur sait si l'application est ouverte", async (t) => {
  const canal = canaux(dossierTemporaire()).application;
  assert.equal(await applicationOuverte(canal), false);
  const serveur = net.createServer((client) => client.destroy());
  await new Promise((r) => serveur.listen(canal, r));
  t.after(() => serveur.close());
  assert.equal(await applicationOuverte(canal), true);
});
