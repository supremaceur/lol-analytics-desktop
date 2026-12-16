const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { ajouterEntree, placeDuPrincipal, source, telechargerListe } = require("../mod-bataille");
const { brancherWows } = require("../pont");
const { agir, resumerMods } = require("../mods");

const BUILD = "13699633";
const PYTHON = process.env.DRAFTELYX_PYTHON27 || "C:\\dev\\outils\\python27\\python.exe";
const BARRES = "barres-equipes";
const PANNEAUX = "panneaux-navires";

/** Meme forme que la liste du jeu, sans en recopier le contenu. */
const OFFICIELLE = [
  "<battle_elements.xml>",
  '\t<!-- <element name="mainHud"> en commentaire -->',
  '\t<elementList forceHideAll="false">',
  '\t\t<element name="fond" class="x"/>',
  "",
  '\t\t<element name="mainHud" class="x">',
  '\t\t\t<properties hitTest = "true"/>',
  "\t\t</element>",
  "\t</elementList>",
  "</battle_elements.xml>",
  "",
].join("\r\n");

function banc() {
  const racine = dossierTemporaire("dfx-wows-bataille-");
  const resMods = path.join(racine, "bin", BUILD, "res_mods");
  fs.mkdirSync(resMods, { recursive: true });
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const donnees = dossierTemporaire("dfx-wows-bataille-donnees-");
  const faire = (action, id, plus = {}) =>
    agir({ id, action, installations: [installation], donnees, journal: () => {}, ouvert: async () => false, telecharger: async () => OFFICIELLE, ...plus });
  const etat = (id) => resumerMods([installation]).find((m) => m.id === id).etats[0];
  return { resMods, donnees, faire, etat, liste: path.join(resMods, "gui", "battle_elements.xml") };
}

test("les deux mods ensemble, puis retires : le dossier redevient comme avant", async () => {
  const b = banc();
  for (const id of [BARRES, PANNEAUX]) {
    assert.equal(b.etat(id), "absent");
    assert.deepEqual(await b.faire("installer", id), { ok: true });
    assert.equal(b.etat(id), "installe");
  }
  const liste = fs.readFileSync(b.liste, "latin1");
  assert.ok(liste.indexOf("DraftelyxBarres") < liste.lastIndexOf('name="mainHud"'));
  assert.ok(liste.indexOf("DraftelyxPanneaux") > liste.indexOf("<elementList"));
  await b.faire("installer", BARRES);
  assert.equal(fs.readFileSync(b.liste, "latin1").match(/name="DraftelyxBarres"/g).length, 1);
  await b.faire("retirer", BARRES);
  assert.equal(b.etat(BARRES), "absent");
  assert.equal(b.etat(PANNEAUX), "installe");
  await b.faire("retirer", PANNEAUX);
  assert.ok(!fs.existsSync(b.liste));
  assert.ok(!fs.existsSync(path.join(b.resMods, "PnFModsLoader.py")));
  assert.ok(!fs.existsSync(path.join(b.resMods, "PnFMods")));
});

test("liste d'un autre pack : sans reseau, gardee, sauvegardee, rendue a l'octet pres", async () => {
  const b = banc();
  const autre = OFFICIELLE.replace('name="fond"', 'name="Autre\xe9"');
  fs.mkdirSync(path.dirname(b.liste));
  fs.writeFileSync(b.liste, autre, "latin1");
  const telecharger = async () => assert.fail("rien a telecharger");
  await b.faire("installer", BARRES, { telecharger });
  assert.equal(b.etat(BARRES), "installe");
  const copies = fs.readdirSync(path.join(b.donnees, "wows-mods-sauvegardes"));
  assert.equal(fs.readFileSync(path.join(b.donnees, "wows-mods-sauvegardes", copies[0]), "latin1"), autre);
  await b.faire("retirer", BARRES, { telecharger });
  assert.equal(fs.readFileSync(b.liste, "latin1"), autre);
});

test("sans liste officielle ou avec une liste inattendue, rien n'est ecrit", async () => {
  const b = banc();
  assert.deepEqual(await b.faire("installer", BARRES, { telecharger: async () => null }), { ok: false, motif: "liste-officielle-indisponible" });
  assert.deepEqual(fs.readdirSync(b.resMods), []);
  fs.mkdirSync(path.dirname(b.liste));
  for (const contenu of ["", "<a/>", OFFICIELLE.replace("</elementList>", ""), OFFICIELLE.replace('"fond"', '"mainHud"')]) {
    fs.writeFileSync(b.liste, contenu);
    assert.deepEqual(await b.faire("installer", PANNEAUX), { ok: false, motif: "liste-inattendue" });
    assert.equal(fs.readFileSync(b.liste, "latin1"), contenu);
    assert.deepEqual(fs.readdirSync(path.dirname(b.liste)), ["battle_elements.xml"]);
  }
});

test("remplace par un autre pack ou d'une autre version : a remettre", async () => {
  const b = banc();
  await b.faire("installer", PANNEAUX);
  const programme = path.join(b.resMods, "PnFMods", "DraftelyxNavires", "Main.py");
  fs.appendFileSync(programme, "# ancien");
  assert.equal(b.etat(PANNEAUX), "a-remettre");
  await b.faire("installer", PANNEAUX);
  assert.equal(b.etat(PANNEAUX), "installe");
  fs.writeFileSync(b.liste, OFFICIELLE, "latin1");
  assert.equal(b.etat(PANNEAUX), "a-remettre");
});

test("la liste officielle est demandee pour la version installee, et verifiee", async () => {
  const demandes = [];
  const aller = (corps, ok = true) => async (url) => {
    demandes.push(url);
    return { ok, arrayBuffer: async () => Buffer.from(corps, "latin1") };
  };
  assert.equal(await telechargerListe("15.11.0.0.1", aller(OFFICIELLE)), OFFICIELLE);
  assert.equal(demandes[0], "https://raw.githubusercontent.com/wgmods/ModSDK/HEAD/15.11.0/gui/battle_elements.xml");
  assert.equal(await telechargerListe("15.11.0.0.1", aller("404", false)), null);
  assert.equal(await telechargerListe("15.11.0.0.1", aller("<html/>")), null);
  assert.equal(await telechargerListe("../x", aller(OFFICIELLE)), null);
  assert.equal(await telechargerListe("15.11.0.0.1", async () => { throw new Error("hors ligne"); }), null);
  assert.ok(placeDuPrincipal(ajouterEntree(OFFICIELLE, "X")) > placeDuPrincipal(OFFICIELLE));
});

test("opacite des panneaux : ecrite dans le fichier, gardee, sans passer pour un ecart", async () => {
  const b = banc();
  const ecrite = () => /DRP_OPACITE ([\d.]+)\)/.exec(fs.readFileSync(path.join(b.resMods, "gui", "unbound2", "draftelyx", `${PANNEAUX}.unbound`), "latin1"))[1];
  await b.faire("installer", PANNEAUX);
  assert.equal(ecrite(), "0.6");
  await b.faire("installer", PANNEAUX, { opacite: 25 });
  assert.equal(ecrite(), "0.25");
  assert.equal(b.etat(PANNEAUX), "installe");
  await b.faire("retirer", PANNEAUX);
  await b.faire("installer", PANNEAUX);
  assert.equal(ecrite(), "0.25");
  assert.equal(resumerMods([], b.donnees).find((m) => m.id === PANNEAUX).opacite, 25);
  for (const opacite of [0, 100]) {
    await b.faire("installer", PANNEAUX, { opacite });
    assert.equal(ecrite(), String(opacite / 100));
  }
});

test("le pont refuse une opacite qui n'est pas un pourcentage entier", async (t) => {
  const b = banc();
  const appels = new Map();
  const pont = brancherWows({
    app: { getPath: () => b.donnees, isPackaged: true },
    ipcMain: { handle: (nom, f) => appels.set(nom, f) },
    journal: () => {},
    fenetre: () => null,
    estHoteAutorise: () => true,
    installations: () => [],
    jeuOuvert: async () => false,
  });
  t.after(() => pont.arreter());
  for (const opacite of [-1, 101, 1.5, "50", null, NaN]) {
    const reponse = await appels.get("rift:wows-mods")({ senderFrame: { url: "https://draftelyx.fr/wows/mods" } }, { action: "installer", id: PANNEAUX, opacite });
    assert.deepEqual(reponse, { ok: false, motif: "valeur-invalide" });
  }
});

// ---- les affichages ---------------------------------------------------

const code = (id) => fs.readFileSync(source(id, "unbound"), "utf8").replace(/#.*$/gm, "");
const DU_JEU = ["ShipMarkerIconSimple"];
const FONCTIONS = [
  "min", "max", "round", "floor", "ceil", "tr", "toString", "formatFloatingPoint", "hasComponent",
  "getSingleEntity", "getCollection", "getChildByPath", "getPrimWatcher", "getFirstWatcher", "child",
];

for (const [id, prefixe] of [[BARRES, "DRB_"], [PANNEAUX, "DRP_"], ["pr-joueurs", "DRJ_"], ["stats-session", "DRS_"]]) {
  test(`${id} : fichier bien forme, elements, constantes et fonctions connus`, () => {
    assert.match(fs.readFileSync(source(id, "unbound"), "utf8"), id === "stats-session" ? /^[\x00-\x7féâ]*$/ : /^[\x00-\x7f]*$/, "ASCII seulement");
    const texte = code(id);
    let profondeur = 0;
    for (const c of texte.replace(/"[^"]*"|'[^']*'/g, "")) {
      profondeur += c === "(" ? 1 : c === ")" ? -1 : 0;
      assert.ok(profondeur >= 0);
    }
    assert.equal(profondeur, 0);
    for (const bloc of texte.split(/(?=\(def element )/)) {
      assert.equal((bloc.match(/\(/g) ?? []).length, (bloc.match(/\)/g) ?? []).length, bloc.slice(0, 60));
    }
    for (const ligne of texte.split("\n")) assert.equal((ligne.match(/"/g) ?? []).length % 2, 0, ligne);
    const definis = [...texte.matchAll(/\(def element (\w+)/g)].map((m) => m[1]);
    assert.equal(new Set(definis).size, definis.length);
    for (const [, a, b] of texte.matchAll(/\(element (\w+)|renderer='(\w+)'/g)) {
      assert.ok([...definis, ...DU_JEU].includes(a ?? b), a ?? b);
    }
    const constantes = [...texte.matchAll(/\(def constant (\w+)/g)].map((m) => m[1]);
    for (const [nom] of texte.matchAll(new RegExp(`\\b${prefixe}\\w+`, "g"))) assert.ok(constantes.includes(nom), nom);
    for (const [, expression] of texte.matchAll(/"([^"]*)"/g)) {
      for (const [, nom] of expression.matchAll(/([A-Za-z]\w*)\(/g)) assert.ok(FONCTIONS.includes(nom), nom);
    }
  });

  test(`${id} : ni position, ni cap, ni rechargement d'un navire`, () => {
    assert.doesNotMatch(code(id), /position\.|yaw|reload|cooldown|\bspeed|velocity|distanceTo|CC\.target|CC\.vehicle/i);
  });
}

test("panneaux etroits : 17 % de la largeur d'un ecran de 1920 chacun, colonnes comprises", () => {
  const c = Object.fromEntries([...code(PANNEAUX).matchAll(/\(def constant (\w+) ([\d.]+)\)/g)].map(([, n, v]) => [n, Number(v)]));
  assert.ok(c.DRP_LARGEUR / 1920 <= 0.17);
  assert.equal(c.DRP_COLONNES + 7 * c.DRP_COLONNE, c.DRP_LARGEUR);
});

/** Evalue les formules du fichier, pour des navires donnes. */
function total(navires) {
  const texte = code(BARRES);
  const formule = (nom) => new RegExp(`\\(var ${nom}:\\w+ = "([^"]+)"`).exec(texte)[1];
  const v = {};
  for (let i = 0; i < 12; i++) {
    const n = navires[i];
    v[`s${i}`] = n?.sante ?? null;
    v[`c${i}`] = n?.fiche ? { health: { value: n.fiche } } : null;
  }
  const calculer = (nom) => (v[nom] = new Function(...Object.keys(v), "DRB_CASES", "min", "ceil", `return ${formule(nom)}`)(...Object.values(v), 20, Math.min, Math.ceil));
  for (let i = 0; i < 12; i++) ["m", "v"].forEach((l) => calculer(l + i));
  return { maximum: calculer("maximum"), total: calculer("total"), pleines: calculer("pleines") };
}

test("total d'une equipe : en vie, coule, jamais repere", () => {
  const sante = (value, max, isAlive = true) => ({ sante: { value, max, isAlive } });
  assert.deepEqual(total([sante(30000, 60000), sante(0, 40000, false)]), { maximum: 100000, total: 30000, pleines: 6 });
  // Jamais repere : le jeu ne donne ni vie ni maximum, la fiche du navire si.
  assert.deepEqual(total([{ ...sante(0, 0), fiche: 50000 }]), { maximum: 50000, total: 50000, pleines: 20 });
  assert.equal(total([sante(1, 60000)]).pleines, 1);
  assert.deepEqual(total([]), { maximum: 0, total: 0, pleines: 0 });
});

// ---- les portees (Python) ---------------------------------------------

const FAUX_JEU = `
import imp, json, sys
class O(object):
    def __init__(self, **k): self.__dict__.update(k)
faits = {'poses': [], 'retires': [], 'notes': []}
abonnes = {}
def module(nom, **k):
    m = imp.new_module(nom); m.__dict__.update(k); sys.modules[nom] = m
def conso(titre, valeur): return O(title=titre, activeAttributes=O(neutral=[O(paramName='workTime', measuredValue='9'), O(paramName='distShip', measuredValue=valeur)]))
fiches = [
    {1: O(playerId=11, mainConsumables=[conso('IDS_PCY016_SONARSEARCHPREMIUM', u'5.0')], altConsumables=[[conso('IDS_PCY020_RLSSEARCHPREMIUM', u'10.0'), None]])},
    {1: O(playerId=12, mainConsumables=None, altConsumables=[conso('IDS_PCY009_CRASHCREW', u'1')])},
    {1: O(playerId=13)},
]
module('constants', UiComponents=O(shipBattleInfo=1))
module('dataHub', getEntityCollections=lambda nom: fiches if nom == 'shipBattleInfo' else [])
module('events', **dict((n, (lambda n: lambda f: abonnes.__setitem__(n, f))(n)) for n in ('onBattleShown', 'onPlayersListUpdated', 'onBattleQuit')))
module('ui', createUiElement=lambda: 7, addDataComponentWithId=lambda i, c, d: faits['poses'].append([i, c]), updateUiElementData=lambda i, d: faits.__setitem__('donnees', d), deleteUiElement=lambda i: faits['retires'].append(i))
module('utils', logInfo=lambda m: faits['notes'].append(m))
exec(compile(open(sys.argv[1]).read(), 'Main.py', 'exec'), {'__name__': 'Main'})
abonnes['onPlayersListUpdated']()
assert not faits['poses']
abonnes['onBattleShown']()
abonnes['onBattleQuit']()
abonnes['onBattleQuit']()
print(json.dumps(faits))
`;

test("sonar et radar : portee lue par navire, une fiche illisible n'arrete rien", (t) => {
  if (!fs.existsSync(PYTHON)) return t.skip("Python 2.7 absent");
  const { stdout, stderr, status } = spawnSync(PYTHON, ["-B", "-c", FAUX_JEU, source(PANNEAUX, "py")], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
  const faits = JSON.parse(stdout);
  assert.deepEqual(faits.donnees, { sonar11: "5.0", radar11: "10.0" });
  assert.deepEqual(faits.poses, [[7, "draftelyxNavires"]]);
  assert.deepEqual(faits.retires, [7]);
  assert.equal(faits.notes.length, 1);
});
