const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { PARTAGES, source } = require("../mod-bataille");
const { agir, resumerMods } = require("../mods");
const { CHARGEUR } = require("./faux-jeu");
const { FICHIER_PR, LISTE_JOUEURS, SANS_PR, composer, creerGuetPr, lireJoueurs, lireJoueursDuMod } = require("../pr-joueurs");
const { composerNavires, creerSite } = require("../site");
const { resumerTous } = require("../tous-mods");

const BUILD = "13699633";
const PYTHON = process.env.DRAFTELYX_PYTHON27 || "C:\\dev\\outils\\python27\\python.exe";
const SESSION = "stats-session";
const PR = "pr-joueurs";

/** Meme forme que les fichiers du jeu, sans en recopier le contenu. */
const CARROUSEL = [
  "(def element Autre () layout=true",
  ")",
  "",
  "(def element ShipCarousel () layout=true",
  "\t# une ( dans un commentaire",
  "\t(bind name \"'un ) dans une chaine'\")",
  "\t(block",
  "\t)",
  ")",
  "",
  "(def element Suivant ()",
  ")",
  "",
].join("\r\n");
const LISTE = '<battle_elements.xml>\n\t<elementList>\n\t\t<element name="mainHud" class="x"/>\n\t</elementList>\n</battle_elements.xml>\n';
const MARQUEUR = [
  "(def layout WorldShipMarker (_markerEntity:gfx)",
  '\t(element ShipNameItem "_markerEntity")',
  '\t(element PlayerNameItem "_markerEntity")',
  ")",
  "",
].join("\n");
const NAVIRES = "10;50000.0;1.0;0.5;Yamato\n11;0;0;0;Neuf\n";

function banc() {
  const racine = dossierTemporaire("dfx-wows-session-");
  const resMods = path.join(racine, "bin", BUILD, "res_mods");
  fs.mkdirSync(resMods, { recursive: true });
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const donnees = dossierTemporaire("dfx-wows-sessi\u00f3n-");
  const telecharger = async (_v, _f, partage) => ({ [PARTAGES.port.chemin]: CARROUSEL, [PARTAGES.marqueur.chemin]: MARQUEUR })[partage.chemin] ?? LISTE;
  const faire = (action, id, plus = {}) =>
    agir({ id, action, installations: [installation], donnees, journal: () => {}, ouvert: async () => false, telecharger, navires: async () => NAVIRES, ...plus });
  const etat = (id) => resumerMods([installation], donnees).find((m) => m.id === id).etats[0];
  return { racine, resMods, donnees, installation, faire, etat, port: path.join(resMods, "gui", "unbound2", "pc", "carousel.unbound") };
}

test("session : pose dans le carrousel officiel, puis le dossier redevient vide", async () => {
  const b = banc();
  assert.deepEqual(await b.faire("installer", SESSION), { ok: true });
  assert.equal(b.etat(SESSION), "installe");
  const texte = fs.readFileSync(b.port, "latin1");
  const ligne = texte.indexOf("renderer='DraftelyxSession'");
  assert.ok(ligne > texte.indexOf("element ShipCarousel") && ligne < texte.indexOf("element Suivant"));
  const dossier = path.join(b.resMods, "PnFMods", "DraftelyxSession");
  assert.equal(fs.readFileSync(path.join(dossier, "navires.txt"), "latin1"), NAVIRES);
  assert.equal(resumerTous([b.installation]).autres, false);
  fs.writeFileSync(path.join(dossier, "batailles.txt"), "x");
  // Reposer garde les batailles ; sans reponse du site, la table posee reste.
  assert.deepEqual(await b.faire("installer", SESSION, { navires: async () => null }), { ok: true });
  assert.ok(fs.existsSync(path.join(dossier, "batailles.txt")));
  await b.faire("retirer", SESSION);
  assert.equal(b.etat(SESSION), "absent");
  for (const nom of ["PnFMods", "PnFModsLoader.py", path.join("gui", "unbound2", "pc"), path.join("gui", "unbound2", "draftelyx")]) {
    assert.ok(!fs.existsSync(path.join(b.resMods, nom)), nom);
  }
});

test("session : carrousel d'un autre mod rendu a l'octet pres ; forme inattendue ou site muet, rien n'est ecrit", async () => {
  const b = banc();
  assert.deepEqual(await b.faire("installer", SESSION, { navires: async () => null }), { ok: false, motif: "site-injoignable" });
  assert.deepEqual(fs.readdirSync(b.resMods), []);
  fs.mkdirSync(path.dirname(b.port), { recursive: true });
  const autre = CARROUSEL.replace("Autre", "Autre\xe9");
  fs.writeFileSync(b.port, autre, "latin1");
  assert.equal(resumerTous([b.installation]).autres, true);
  await b.faire("installer", SESSION, { telecharger: async () => assert.fail("rien a telecharger") });
  assert.equal(b.etat(SESSION), "installe");
  await b.faire("retirer", SESSION);
  assert.equal(fs.readFileSync(b.port, "latin1"), autre);
  for (const contenu of ["", "(def element ShipCarousel ()", CARROUSEL + CARROUSEL, CARROUSEL.replace("\r\n)\r\n\r\n(def element Suivant", ")\r\n(def element Suivant")]) {
    fs.writeFileSync(b.port, contenu, "latin1");
    assert.deepEqual(await b.faire("installer", SESSION), { ok: false, motif: "liste-inattendue" });
    assert.equal(fs.readFileSync(b.port, "latin1"), contenu);
  }
});

test("PR : le fichier que le mod relit est pose avec lui, puis retire", async () => {
  const b = banc();
  await b.faire("installer", PR);
  await b.faire("installer", SESSION, { opacite: 80 });
  assert.equal(b.etat(PR), "installe");
  const programme = path.join(b.resMods, "PnFMods", "DraftelyxPR", "Main.py");
  const boite = path.join(path.dirname(programme), FICHIER_PR);
  assert.equal(fs.readFileSync(boite, "latin1"), SANS_PR);
  fs.writeFileSync(boite, "allies;1\nfin\n");
  assert.equal(b.etat(PR), "installe");
  const opacites = Object.fromEntries(resumerMods([], b.donnees).map((m) => [m.id, m.opacite]));
  assert.deepEqual([opacites[PR], opacites[SESSION], opacites["panneaux-navires"]], [undefined, 80, 60]);
  fs.appendFileSync(programme, "#");
  assert.equal(b.etat(PR), "a-remettre");
  await b.faire("retirer", PR);
  assert.ok(!fs.existsSync(path.dirname(programme)));
});

// ---- la collecte ------------------------------------------------------

const BATAILLE = {
  vehicles: [
    { shipId: 10, relation: 0, id: 1, name: "Moi_1" },
    { shipId: 10, relation: 1, id: 2, name: ":Robot:" },
    { shipId: 11, relation: 1, id: 3, name: "Allie" },
    ...["E1", "E2", "E3", "E4", "E5"].map((n, i) => ({ shipId: 20 + i, relation: 2, id: 4 + i, name: `${n}x` })),
  ],
};
const REPONSE = [
  { pseudo: "moi_1", pr: 1000, prNavire: 1200 },
  { pseudo: "Allie", pr: 1500, prNavire: null },
  ...[900, 2500, null, 1800, 2000].map((pr, i) => ({ pseudo: `E${i + 1}x`, pr, prNavire: pr })),
];

test("liste lue sans les robots ; moyennes d'equipe et trois cibles", () => {
  const joueurs = lireJoueurs(BATAILLE);
  assert.deepEqual(joueurs.map((j) => j.nom), ["Moi_1", "Allie", "E1x", "E2x", "E3x", "E4x", "E5x"]);
  for (const brut of [null, [], { vehicles: "x" }, { vehicles: [{ name: "a;b", shipId: 1 }, { name: "Abc", shipId: "1" }] }]) {
    assert.deepEqual(lireJoueurs(brut), []);
  }
  assert.deepEqual(composer(joueurs, REPONSE).trim().split("\n"), [
    "allies;1250", "ennemis;1800",
    "Moi_1;1000;1200;0", "Allie;1500;-1;0",
    "E1x;900;900;0", "E2x;2500;2500;1", "E3x;-1;-1;0", "E4x;1800;1800;3", "E5x;2000;2000;2",
    "fin",
  ]);
  assert.equal(composer(joueurs, "x").split("\n")[0], "allies;-1");
});

test("une demande par bataille, reprise apres un echec, fichier vide a la fin", async () => {
  const racine = dossierTemporaire("dfx-wows-pr-");
  const donnees = dossierTemporaire("dfx-wows-pr-donnees-");
  fs.mkdirSync(path.join(racine, "replays"));
  const liste = path.join(racine, "replays", "tempArenaInfo.json");
  const dossierDuMod = path.join(racine, "bin", BUILD, "res_mods", "PnFMods", "DraftelyxPR");
  fs.mkdirSync(dossierDuMod, { recursive: true });
  const sortie = path.join(dossierDuMod, FICHIER_PR);
  fs.writeFileSync(sortie, "allies;1\nfin\n");
  const ancien = path.join(donnees, "wows-pr-bataille.txt");
  fs.writeFileSync(ancien, "x");
  const demandes = [];
  const journaux = [];
  let panne = true;
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  let installations = [installation];
  const guet = creerGuetPr({
    donnees,
    installations: () => installations,
    journal: (m) => journaux.push(m),
    demander: async (joueurs) => {
      demandes.push(joueurs);
      if (panne) throw Object.assign(new Error("x"), { code: "HTTP-503" });
      return REPONSE;
    },
  });
  const t = Date.now();
  await guet.regarder(t);
  assert.equal(demandes.length, 0);
  assert.ok(!fs.existsSync(ancien));
  assert.equal(fs.readFileSync(sortie, "latin1"), SANS_PR);
  fs.writeFileSync(liste, JSON.stringify(BATAILLE));
  await guet.regarder(t);
  await guet.regarder(t + 2_000);
  assert.equal(demandes.length, 1);
  assert.deepEqual(demandes[0][0], { pseudo: "Moi_1", navire: 10 });
  assert.equal(fs.readFileSync(sortie, "latin1"), "echec;site\nfin\n");
  panne = false;
  await guet.regarder(t + 11_000);
  await guet.regarder(t + 30_000);
  assert.equal(demandes.length, 2);
  assert.match(fs.readFileSync(sortie, "latin1"), /^allies;1250[\s\S]*\nfin\n$/);
  assert.ok(!journaux.join().includes("Moi_1"));
  fs.rmSync(liste);
  await guet.regarder(t + 40_000);
  assert.equal(fs.readFileSync(sortie, "latin1"), SANS_PR);
  // Mod retire, ou fichier oublie par un arret brutal : rien n'est demande.
  fs.writeFileSync(liste, JSON.stringify(BATAILLE));
  await guet.regarder(Date.now() + 31 * 60_000);
  installations = [];
  await guet.regarder(Date.now());
  assert.equal(demandes.length, 2);
  // Replay regarde : le jeu n'ecrit pas sa liste, celle de notre mod la remplace.
  installations = [installation];
  fs.rmSync(liste);
  fs.writeFileSync(path.join(dossierDuMod, LISTE_JOUEURS), "Allie;11;0\nE1x;20;1\nfin\n");
  await guet.regarder(Date.now());
  assert.deepEqual(demandes[2], [{ pseudo: "Allie", navire: 11 }, { pseudo: "E1x", navire: 20 }]);
  assert.match(fs.readFileSync(sortie, "latin1"), /^allies;1500\nennemis;900\n/);
  fs.writeFileSync(path.join(dossierDuMod, LISTE_JOUEURS), "");
  await guet.regarder(Date.now());
  assert.equal(fs.readFileSync(sortie, "latin1"), SANS_PR);
  assert.deepEqual(lireJoueursDuMod("Allie;11;0"), []);
});

test("le site : pseudos dans le corps, jamais dans l'adresse ; table en ASCII", async () => {
  const vus = [];
  const reponses = [{ data: [] }, { data: [[10, 5, 1, 0.5, "Gro\u00dfer Kurf\u00fcrst; x"], ["a"], [11, 0, 0, 0, "\u5927"]] }];
  const aller = async (url, options) => (vus.push([url, options]), { ok: true, json: async () => reponses.shift() });
  const site = creerSite({ urlCible: "https://draftelyx.fr/", aller });
  await site.prDesJoueurs([{ pseudo: "Moi_1", navire: 10 }]);
  assert.equal(vus[0][0], "https://draftelyx.fr/api/wows/bataille");
  assert.equal(vus[0][1].method, "POST");
  assert.match(vus[0][1].body, /Moi_1/);
  assert.equal(await site.navires(), "10;5;1;0.5;Grosser Kurfurst x\n11;0;0;0;?\n");
  assert.equal(await creerSite({ urlCible: "https://draftelyx.fr/", aller: async () => ({ ok: false, status: 401 }) }).navires(), null);
  assert.equal(composerNavires([]), null);
});

// ---- les programmes du jeu --------------------------------------------

const FAUX_JEU = `
${CHARGEUR}
import datetime
class O(object):
    def __init__(self, **k): self.__dict__.update(k)
faits = {'donnees': None, 'poses': 0, 'retires': 0, 'notes': [], 'arrets': 0}
abonnes = {}
dossier = sys.argv[2]
horloge = {'utc': datetime.datetime(2026, 12, 16, 22, 30, 0)}
bataille = {'infos': None}
def infos(nom):
    return {7: bataille['infos']}
def poser(i, c, d):
    faits['poses'] += 1; faits['donnees'] = dict(d)
def retirer(i): faits['retires'] += 1
noms = ('onBattleShown', 'onBattleStart', 'onBattleQuit', 'onBattleStatsReceived', 'onSFMEvent')
def avatar(nom, navire, robot=False, pur=None): return O(isBot=robot, name=nom, pureName=pur, ship=O(ref=O(ship=O(id=navire))))
avatars = [{8: avatar('[DFX] Allie', 11, pur=u'Allie'), 9: O(value=1)}, {8: avatar('E1x', 20), 9: O(value=2)}, {8: avatar(':Robot:', 10, True), 9: O(value=2)}, {}]
module('constants', UiComponents=O(battleInfo=7, avatar=8, relation=9))
module('dataHub', getSingleEntity=infos, getEntityCollections=lambda nom: avatars if nom == 'avatar' else [])
module('events', **dict((n, (lambda n: lambda f: abonnes.__setitem__(n, f))(n)) for n in noms))
module('callbacks', callback=lambda d, f: abonnes.__setitem__('minuterie', f) or 3, cancel=lambda h: faits.__setitem__('arrets', faits['arrets'] + 1))
module('ui', createUiElement=lambda: 7, addDataComponentWithId=poser, updateUiElementData=lambda i, d: faits['donnees'].update(d), deleteUiElement=retirer)
module('utils', logInfo=lambda m: faits['notes'].append(m), getModDir=lambda: dossier, jsonEncode=lambda v: __import__('json').dumps(v), timeNowUTC=lambda: horloge['utc'], timeNow=lambda: horloge['utc'] + datetime.timedelta(hours=1))
charger()
`;
function jouer(id, dossier, suite) {
  const { stdout, stderr, status } = spawnSync(PYTHON, ["-B", "-c", `${FAUX_JEU}\n${suite}\nprint(json.dumps(faits))`, source(id, "py"), dossier], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
  return JSON.parse(stdout);
}
const sansPython = !fs.existsSync(PYTHON) && "Python 2.7 absent";

test("session : jour, session, modes et entrainements", { skip: sansPython }, () => {
  const dossier = dossierTemporaire("dfx-wows-py-");
  fs.writeFileSync(path.join(dossier, "navires.txt"), NAVIRES);
  const suite = `
import calendar
base = calendar.timegm(horloge['utc'].timetuple())
def bataille_jouee(minutes, genre, navire=10, degats=50000, destr=1, xp=1000, gagne=True, replay=False, donne=True):
    horloge['utc'] = datetime.datetime.utcfromtimestamp(base + minutes * 60)
    bataille['infos'] = O(isReplayPlaying=replay, battleType=genre) if donne else None
    abonnes['onBattleShown'](); abonnes['onBattleStart'](); abonnes['onBattleQuit']()
    r = {'me': {'exp': xp, 'damage': degats, 'ships_killed': destr, 'vehicle_type_id': navire, 'team_id': 1}, 'common': {'start_dt': base + minutes * 60 + 30, 'winner_team_id': gagne and 1 or 0}}
    abonnes['onBattleStatsReceived'](r); abonnes['onBattleStatsReceived'](r)
port = lambda: abonnes['onSFMEvent']('window.show', {'windowName': 'Dock'})
# Hier soir, heure du poste ; puis une autre session, aujourd'hui.
bataille_jouee(-180, 'RandomBattle', degats=100000)
bataille_jouee(0, 'RandomBattle')
bataille_jouee(20, 'RandomBattle', gagne=False, degats=25000, destr=0)
bataille_jouee(40, 'RandomBattle', navire=11, degats=1234567)
bataille_jouee(60, 'TrainingBattle', degats=999999)
bataille_jouee(80, 'CooperativeBattle')
bataille_jouee(90, 'RandomBattle', replay=True, degats=999999)
bataille_jouee(95, None, donne=False, xp=0)
abonnes['onSFMEvent']('window.show', {'windowName': 'Autre'}); assert faits['poses'] == 0
port(); charger(); port()
abonnes['onSFMEvent']('window.hide', {'windowName': 'Dock'})
`;
  const { donnees: d, notes, retires, poses } = jouer(SESSION, dossier, suite);
  assert.equal(retires + 1, poses);
  // Au port a 1 h 05, heure du poste : seule la bataille de 0 h 10 est du jour, la session compte les trois.
  assert.equal(d.j0, "1");
  assert.equal(d.s0, "3");
  assert.equal(d.s1, "67 %");
  assert.equal(d.s2, "436 522");
  assert.equal(d.s3, "0.67");
  assert.equal(d.autres, 1);
  assert.equal(d.nombre, 4);
  assert.deepEqual([d.b0n, d.b0d, d.b0p, d.b0pr, d.b0i], ["Neuf", "1 234 567", "-", -1, 1]);
  assert.deepEqual([d.b1h, d.b1n, d.b1i], ["23:50", "Yamato", 0]);
  // PR : 75 000 degats, 1 destruction, 1 victoire, pour 100 000, 2 et 1 attendus.
  assert.equal(d.spr, Math.round(700 * ((0.75 - 0.4) / 0.6) + 300 * ((0.5 - 0.1) / 0.9) + 150));
  assert.equal(fs.readFileSync(path.join(dossier, "batailles.txt"), "utf8").trim().split("\n").length, 5);
  assert.ok(notes.every((n) => !/non |illisible/.test(n) || n.includes("type de bataille")), notes.join("\n"));
});

test("PR : liste deposee puis videe, resultat relu jusqu'a la derniere ligne, echecs dits", { skip: sansPython }, () => {
  const racine = dossierTemporaire("dfx-wows-py-");
  const dossier = path.join(racine, "DraftelyxPR");
  fs.mkdirSync(dossier);
  const fichier = path.join(dossier, FICHIER_PR).replace(/\\/g, "/");
  const programme = source(PR, "py");
  const ecrire = (t) => `f = open('${fichier}', 'w'); f.write(${JSON.stringify(t)}); f.close(); abonnes['minuterie']()`;
  const suite = `
abonnes['onBattleShown']()
abonnes['minuterie']()
${ecrire("allies;1250\nMoi_1;10")}
assert faits['donnees'] == {'etat': 'Draftelyx PR : en attente', 'souci': False}, faits
assert open(dossier + '/joueurs.txt').read() == 'Allie;11;0\\nE1x;20;1\\nfin\\n'
${ecrire("echec;session\nfin\n")}
assert faits['donnees']['souci'] and 'connectez' in faits['donnees']['etat']
${ecrire(composer(lireJoueurs(BATAILLE), REPONSE))}
abonnes['onBattleQuit'](); abonnes['minuterie']()
`;
  const { stdout, stderr, status } = spawnSync(PYTHON, ["-B", "-c", `${FAUX_JEU}\n${suite}\nprint(json.dumps(faits))`, programme, dossier], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
  const { donnees: d, retires, arrets, notes } = JSON.parse(stdout);
  assert.deepEqual([d.equipe_allies, d.equipe_ennemis, d.pr_Moi_1, d.navire_Moi_1, d.cible_E2x, d.pr_E3x], [1250, 1800, 1000, 1200, 1, -1]);
  assert.deepEqual([d.etat, d.souci], ["Draftelyx PR : allies 1250 / ennemis 1800", false]);
  assert.deepEqual([retires, arrets], [1, 1]);
  assert.ok(notes.some((n) => n.includes("joueur illisible")));
  assert.ok(notes.some((n) => /PR transmis a l'affichage au passage \d+ : \d+ valeurs/.test(n)));
  assert.equal(fs.readFileSync(path.join(dossier, "joueurs.txt"), "utf8"), "");
});

// ---- Garage HD : cartes du port ----------------------------------------

const { HAUTEUR_GARAGE } = require("../mod-bataille");
const { HOTE, adresseAcceptee, telechargerImages } = require("../garage-images");
const { composerGarage, lireGarage } = require("../site");

const GARAGE = "garage-hd";
/** Les deux textes du jeu que le Garage HD remplace, dans un carrousel de meme forme. */
const CARROUSEL_COMPLET = [
  '(def constant CAROUSEL_SLOT_DEFAULT_HEIGHT "126")',
  "",
  "(def element ShipCarousel () layout=true",
  '\t(var carouselHeight:number = "isSmallCarouselView\t? (rowsCount * CAROUSEL_SLOT_SMALL_HEIGHT) + 6',
  '\t\t: (CAROUSEL_SLOT_DEFAULT_HEIGHT) + 6")',
  '\t(bind itemHeight "isSmallCarouselView ? CAROUSEL_SLOT_SMALL_HEIGHT : CAROUSEL_SLOT_DEFAULT_HEIGHT")',
  '\t(args _isSmallCarouselView =\t"isSmallCarouselView")',
  '\t(args _isSmallCarouselView = "isSmallCarouselView")',
  "\t(block",
  "\t)",
  ")",
  "",
  "(def element CarouselItem ()",
  "\t(bind renderer \"_isSmallCarouselView ? 'ShipCarouselSmallSlot' : 'ShipCarouselDefaultSlot'\")",
  ")",
  "",
].join("\r\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from([0, 255, 128, 233])]);
const TABLE_GARAGE = "t;1797700000\n10;20;10;1200000;20;210000;50000;1;0.5;1\n";
const fourni = async () => ({ table: TABLE_GARAGE, images: [{ nom: "10.png", contenu: PNG.toString("latin1") }, { nom: "..\\x.png", contenu: "x" }] });

test("garage : carte et hauteur changees dans le carrousel, images posees, puis tout est rendu", async () => {
  const b = banc();
  const telecharger = async () => CARROUSEL_COMPLET;
  assert.deepEqual(await b.faire("installer", GARAGE, { telecharger, garage: fourni }), { ok: true });
  assert.equal(b.etat(GARAGE), "installe");
  const texte = fs.readFileSync(b.port, "latin1");
  assert.ok(texte.includes(`CAROUSEL_SLOT_DEFAULT_HEIGHT "${HAUTEUR_GARAGE}"`) && texte.includes("'ShipCarouselSmallSlot' : 'DraftelyxGarageCarte'"));
  assert.ok(!texte.includes("ShipCarouselDefaultSlot") && texte.includes("renderer='DraftelyxGarage')"));
  // La vue compacte du jeu ne s'applique plus au carrousel ; la hauteur suit le nombre de rangees.
  assert.ok(!/"isSmallCarouselView/.test(texte) && texte.includes('_isSmallCarouselView = "false"'));
  assert.ok(texte.includes('"true\t? (rowsCount * CAROUSEL_SLOT_DEFAULT_HEIGHT) + 6'));
  // Un carrousel pose par la version 0.1.1 est repris, puis rendu a l'identique.
  const origine = texte.split("\n").slice(0, 1).join("\n");
  fs.writeFileSync(b.port, texte.replace('"true\t? (rowsCount * CAROUSEL_SLOT_DEFAULT_HEIGHT) + 6', '"false\t? (rowsCount * CAROUSEL_SLOT_SMALL_HEIGHT) + 6'), "latin1");
  assert.equal(b.etat(GARAGE), "a-remettre");
  assert.deepEqual(await b.faire("installer", GARAGE, { telecharger, garage: fourni }), { ok: true });
  assert.equal(fs.readFileSync(b.port, "latin1"), texte);
  assert.ok(origine.startsWith("# draftelyx:origine"));
  const images = path.join(b.resMods, "gui", "unbound2", "draftelyx", "navires");
  assert.deepEqual(fs.readdirSync(images), ["10.png"]);
  assert.ok(fs.readFileSync(path.join(images, "10.png")).equals(PNG));
  const dossier = path.join(b.resMods, "PnFMods", "DraftelyxGarage");
  assert.equal(fs.readFileSync(path.join(dossier, "garage.txt"), "latin1"), TABLE_GARAGE);
  // La session s'ajoute et se retire sans defaire le garage.
  await b.faire("installer", SESSION, { telecharger });
  await b.faire("retirer", SESSION);
  assert.equal(b.etat(GARAGE), "installe");
  // Reposer sans reponse du site : la table et les batailles ajoutees restent.
  fs.writeFileSync(path.join(dossier, "ajouts.txt"), "x");
  assert.deepEqual(await b.faire("installer", GARAGE, { telecharger, garage: async () => null }), { ok: true });
  assert.ok(fs.existsSync(path.join(dossier, "ajouts.txt")));
  await b.faire("retirer", GARAGE);
  assert.equal(b.etat(GARAGE), "absent");
  for (const nom of ["PnFMods", "PnFModsLoader.py", path.join("gui", "unbound2", "pc"), path.join("gui", "unbound2", "draftelyx")]) {
    assert.ok(!fs.existsSync(path.join(b.resMods, nom)), nom);
  }
});

test("garage : carrousel d'un autre mod rendu a l'octet pres ; sans les textes du jeu ou sans le site, rien n'est ecrit", async () => {
  const b = banc();
  assert.deepEqual(await b.faire("installer", GARAGE, { telecharger: async () => CARROUSEL_COMPLET, garage: async () => null }), { ok: false, motif: "site-injoignable" });
  assert.deepEqual(fs.readdirSync(b.resMods), []);
  fs.mkdirSync(path.dirname(b.port), { recursive: true });
  const autre = `# mod d'un autre\xe9\r\n${CARROUSEL_COMPLET}`;
  fs.writeFileSync(b.port, autre, "latin1");
  await b.faire("installer", GARAGE, { garage: fourni, telecharger: async () => assert.fail("rien a telecharger") });
  assert.equal(b.etat(GARAGE), "installe");
  await b.faire("retirer", GARAGE);
  assert.equal(fs.readFileSync(b.port, "latin1"), autre);
  // Un carrousel deja change par un autre mod : hauteur ou carte differentes, on refuse.
  for (const contenu of [CARROUSEL_COMPLET.replace('"126"', '"180"'), CARROUSEL_COMPLET.replace("ShipCarouselDefaultSlot", "AutreCarte"), CARROUSEL]) {
    fs.writeFileSync(b.port, contenu, "latin1");
    assert.deepEqual(await b.faire("installer", GARAGE, { garage: fourni }), { ok: false, motif: "liste-inattendue" });
    assert.equal(fs.readFileSync(b.port, "latin1"), contenu);
    assert.ok(!fs.existsSync(path.join(b.resMods, "PnFMods")));
  }
});

test("garage : la hauteur de la case est celle de la carte, et la carte garde la signature de celle du jeu", () => {
  const texte = fs.readFileSync(source(GARAGE, "unbound"), "utf8");
  const constante = (nom) => Number(new RegExp(`\\(def constant ${nom} (\\d+)\\)`).exec(texte)[1]);
  assert.equal(constante("DRG_ZONE") + constante("DRG_STATS"), HAUTEUR_GARAGE);
  assert.match(texte, /\(def element DraftelyxGarageCarte \(_shipEntityId:number, _rollOver:bool, _mouseDown:bool, _isSelected:bool="false"\) layout=true/);
  assert.match(texte, /\(def element DraftelyxGarage \(\) layout=true/);
  assert.match(texte, /^[\x00-\x7féâ]*$/);
  let profondeur = 0;
  for (const c of texte.replace(/#.*$/gm, "").replace(/"[^"]*"|'[^']*'/g, "")) {
    profondeur += c === "(" ? 1 : c === ")" ? -1 : 0;
    assert.ok(profondeur >= 0);
  }
  assert.equal(profondeur, 0);
  // Ni pseudonyme, ni autre joueur : seulement les chiffres du poste.
  assert.doesNotMatch(texte, /CC\.avatar|playerName|accountName/);
});

test("garage : table du site relue, images d'un seul hote, sans cookie", async () => {
  const brut = [
    [10, 20, 10, 1_200_000, 20, 210_000, 50_000, 1, 0.5, `https://${HOTE}/icons/vehicle/medium/a.png`],
    [11, 4, 2, 240_000, 4, 90_000, 0, 0, 0, null],
    [12, 0, 0, 0, 0, 0, 0, 0, 0, null],
    [13, 5, 2, -1, 0, 0, 0, 0, 0, null],
    ["x"],
  ];
  assert.deepEqual(lireGarage(brut).map(({ id }) => id), [10, 11]);
  assert.equal(lireGarage([]), null);
  assert.equal(lireGarage(null), null);
  assert.equal(composerGarage(lireGarage(brut), new Set([10]), 1797700000), "t;1797700000\n10;20;10;1200000;20;210000;50000;1;0.5;1\n11;4;2;240000;4;90000;0;0;0;0\n");
  for (const refusee of [`http://${HOTE}/a.png`, "https://exemple.fr/a.png", `https://${HOTE}.exemple.fr/a.png`, `https://u@${HOTE}/a.png`, `https://${HOTE}/a.png?x=1`, `https://${HOTE}/a.jpg`, null, 4]) {
    assert.equal(adresseAcceptee(refusee), null, String(refusee));
  }
  const vus = [];
  const aller = async (url, options) => {
    vus.push([url, options]);
    if (url.endsWith("/b.png")) return { ok: true, arrayBuffer: async () => Buffer.from("<html>") };
    if (url.endsWith("/c.png")) throw new Error("coupure");
    return { ok: true, arrayBuffer: async () => PNG };
  };
  const demandes = ["a", "b", "c"].map((n, i) => ({ id: i + 1, adresse: `https://${HOTE}/${n}.png` }));
  const obtenues = await telechargerImages([...demandes, { id: 9, adresse: "https://exemple.fr/a.png" }], aller);
  assert.deepEqual(obtenues, [{ id: 1, contenu: PNG.toString("latin1") }]);
  assert.equal(vus.length, 3);
  assert.ok(vus.every(([, o]) => o.credentials === "omit" && o.redirect === "error"));

  const reponses = { "api/wows/garage": { data: brut } };
  const site = creerSite({
    urlCible: "https://draftelyx.fr/",
    aller: async (url) => ({ ok: true, json: async () => reponses[url.replace("https://draftelyx.fr/", "")] }),
    allerImage: aller,
    maintenant: () => 1797700000_000,
  });
  const { table, images } = await site.garage();
  assert.equal(table.split("\n")[0], "t;1797700000");
  assert.deepEqual(images.map(({ nom }) => nom), ["10.png"]);
  assert.equal(await creerSite({ urlCible: "https://draftelyx.fr/", aller: async () => ({ ok: true, json: async () => ({ data: null }) }) }).garage(), null);
});

test("garage : cumuls de la table, batailles aleatoires ajoutees, PR", { skip: sansPython }, () => {
  const dossier = dossierTemporaire("dfx-wows-garage-");
  // Navire 10 : 20 batailles, pile les valeurs attendues ; 11 : 4 batailles, sans PR ; 12 : sans reference.
  fs.writeFileSync(path.join(dossier, "garage.txt"), "t;1797460000\n10;20;10;1000000;20;150000;50000;1;0.5;1\n11;4;2;240000;4;90000;50000;1;0.5;0\n12;30;15;900000;15;80000;0;0;0;1\nillisible\n");
  fs.writeFileSync(path.join(dossier, "ajouts.txt"), "1797000000;10;1;999999;9\n");
  const suite = `
import calendar
base = calendar.timegm(horloge['utc'].timetuple())
def bataille_jouee(minutes, genre, navire=10, degats=50000, destr=1, gagne=True, replay=False):
    horloge['utc'] = datetime.datetime.utcfromtimestamp(base + minutes * 60)
    bataille['infos'] = O(isReplayPlaying=replay, battleType=genre)
    abonnes['onBattleShown'](); abonnes['onBattleStart'](); abonnes['onBattleQuit']()
    r = {'me': {'exp': 1000, 'damage': degats, 'ships_killed': destr, 'vehicle_type_id': navire, 'team_id': 1}, 'common': {'start_dt': base + minutes * 60 + 30, 'winner_team_id': gagne and 1 or 0}}
    abonnes['onBattleStatsReceived'](r); abonnes['onBattleStatsReceived'](r)
abonnes['onSFMEvent']('window.show', {'windowName': 'Dock'})
avant = dict(faits['donnees'])
bataille_jouee(0, 'RandomBattle', degats=260000, destr=3)
bataille_jouee(20, 'RandomBattle', navire=11, gagne=False, degats=0, destr=0)
bataille_jouee(40, 'RandomBattle', navire=77, degats=40000)
bataille_jouee(60, 'CooperativeBattle', degats=999999)
bataille_jouee(80, 'RandomBattle', replay=True, degats=999999)
faits['avant'] = avant
charger()
abonnes['onSFMEvent']('window.show', {'windowName': 'Dock'})
faits['relu'] = dict(faits['donnees'])
`;
  const { donnees: d, avant, relu, notes } = jouer(GARAGE, dossier, suite);
  // La table seule : l'ajout plus ancien que la table est ecarte.
  assert.deepEqual([avant.b10, avant.v10, avant.d10, avant.f10, avant.r10, avant.p10, avant.q10, avant.i10], ["20", "50 %", "50 000", "1.00", "150 000", 1150, "1 150", 1]);
  assert.deepEqual([avant.b11, avant.p11, avant.i11], ["4", undefined, undefined]);
  assert.deepEqual([avant.b12, avant.p12, avant.i12], ["30", undefined, 1]);
  // Apres les batailles : 21 sur le 10, record battu ; le 11 atteint 5 batailles et gagne un PR ; le 77 apparait.
  assert.deepEqual([d.b10, d.v10, d.d10, d.f10, d.r10], ["21", "52 %", "60 000", "1.10", "260 000"]);
  assert.ok(d.p10 > 1150);
  assert.deepEqual([d.b11, d.v11, typeof d.p11], ["5", "40 %", "number"]);
  assert.deepEqual([d.b77, d.d77, d.p77, d.i77], ["1", "40 000", undefined, undefined]);
  // Relance du jeu : les ajouts sont relus dans ajouts.txt.
  assert.deepEqual(relu, d);
  assert.equal(fs.readFileSync(path.join(dossier, "ajouts.txt"), "utf8").trim().split("\n").length, 3);
  assert.ok(notes.some((n) => n.includes("mod garage pret : 3 navire(s)")));
});
