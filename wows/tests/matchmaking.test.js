const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { creerGuetBataille, lireListe } = require("../matchmaking");
const { brancherWows } = require("../pont");

const LISTE = {
  playerName: "Moi_1",
  vehicles: [
    { shipId: 10, relation: 0, id: 1, name: "Moi_1" },
    { shipId: 11, relation: 1, id: 2, name: "Allie_2" },
    { shipId: 12, relation: 2, id: 3, name: "Ennemi_3" },
    { shipId: 13, relation: 2, id: 4, name: ":Bismarck:" },
    { shipId: 0, relation: 2, id: 5, name: "SansNavire" },
    { shipId: 14, relation: 2, id: 6, name: "x".repeat(41) },
    "pas un joueur",
  ],
};

function fauxJeu(t) {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "dfx-mm-"));
  t.after(() => fs.rmSync(racine, { recursive: true, force: true }));
  const replays = path.join(racine, "jeu", "replays");
  fs.mkdirSync(replays, { recursive: true });
  const donnees = path.join(racine, "donnees");
  fs.mkdirSync(donnees);
  const fichier = path.join(replays, "tempArenaInfo.json");
  return { donnees, fichier, installation: { racine: path.join(racine, "jeu"), version: "15.11.0.0" }, ecrire: (liste = LISTE) => fs.writeFileSync(fichier, JSON.stringify(liste)) };
}

test("liste du jeu : camp, soi, robots ; le reste est ecarte", () => {
  assert.deepEqual(lireListe(LISTE), [
    { nom: "Moi_1", navire: 10, ennemi: false, moi: true, robot: false },
    { nom: "Allie_2", navire: 11, ennemi: false, moi: false, robot: false },
    { nom: "Ennemi_3", navire: 12, ennemi: true, moi: false, robot: false },
    { nom: ":Bismarck:", navire: 13, ennemi: true, moi: false, robot: true },
  ]);
  for (const brut of [null, [], {}, { vehicles: "x" }]) assert.deepEqual(lireListe(brut), []);
});

test("guet : une bataille par fichier, rien hors bataille, fichier perime ignore", (t) => {
  const jeu = fauxJeu(t);
  const guet = creerGuetBataille({ installations: () => [jeu.installation] });
  assert.equal(guet.regarder(), null);
  fs.writeFileSync(jeu.fichier, "{ en cours d'ecri");
  assert.equal(guet.regarder(), null);
  jeu.ecrire();
  const lue = guet.regarder();
  assert.equal(lue.joueurs.length, 4);
  assert.ok(!lue.cle.includes("jeu") && !lue.cle.includes(path.sep));
  assert.equal(guet.regarder(), lue);
  assert.equal(guet.regarder(Date.now() + 31 * 60_000), null);
  fs.rmSync(jeu.fichier);
  assert.equal(guet.regarder(), null);
});

test("pont : eteint par defaut, allume par la page seule, page ouverte une fois par bataille", async (t) => {
  const jeu = fauxJeu(t);
  jeu.ecrire();
  const appels = new Map();
  const envois = [];
  const pages = [];
  const journal = [];
  const pont = brancherWows({
    app: { getPath: () => jeu.donnees, isPackaged: true },
    ipcMain: { handle: (nom, f) => appels.set(nom, f) },
    journal: (ligne) => journal.push(ligne),
    fenetre: () => ({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (...envoi) => envois.push(envoi) } }),
    estHoteAutorise: (hote) => hote === "draftelyx.fr",
    ouvrirPage: (page) => pages.push(page),
    installations: () => [jeu.installation],
    jeuOuvert: async () => true,
  });
  t.after(() => pont.arreter());
  const appeler = (nom, valeur, url = "https://draftelyx.fr/wows/matchmaking") => appels.get(nom)({ senderFrame: { url } }, valeur);

  // Eteint : la liste n'est ni rendue, ni annoncee.
  assert.deepEqual(await appeler("rift:wows-bataille"), { active: false, bataille: null });
  pont.regarderBataille();
  assert.deepEqual([envois, pages], [[], []]);

  assert.equal(await appeler("rift:wows-bataille-activer", true, "https://exemple.invalid/"), null);
  assert.equal(await appeler("rift:wows-bataille-activer", "oui"), null);
  assert.equal(await appeler("rift:wows-bataille", undefined, "https://exemple.invalid/"), null);

  // Allume depuis la page : la bataille en cours s'y affiche, sans la rouvrir.
  const allume = await appeler("rift:wows-bataille-activer", true);
  assert.equal(allume.active, true);
  assert.equal(allume.bataille.joueurs.length, 4);
  assert.equal(JSON.parse(fs.readFileSync(path.join(jeu.donnees, "wows-reglages.json"), "utf8")).matchmaking, true);
  pont.regarderBataille();
  assert.deepEqual(pages, []);

  // Bataille suivante : annoncee et ouverte une seule fois.
  fs.rmSync(jeu.fichier);
  pont.regarderBataille();
  assert.deepEqual(envois.at(-1), ["rift:wows-bataille-changement", { active: true, bataille: null }]);
  jeu.ecrire({ vehicles: [...LISTE.vehicles, { shipId: 20, relation: 1, id: 9, name: "Nouveau_9" }] });
  pont.regarderBataille();
  pont.regarderBataille();
  assert.deepEqual(pages, ["wows/matchmaking"]);
  assert.equal(envois.at(-1)[1].bataille.joueurs.length, 5);
  assert.ok(journal.some((l) => l === "wows: bataille detectee, 5 joueur(s)"));
  assert.ok(!journal.some((l) => /Moi_1|Ennemi_3|Nouveau_9/.test(l)));

  // Eteint de nouveau : plus rien n'est lu.
  assert.deepEqual(await appeler("rift:wows-bataille-activer", false), { active: false, bataille: null });
  pont.regarderBataille();
  assert.deepEqual(pages, ["wows/matchmaking"]);
});
