const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { source } = require("../mod-bataille");
const { agir, resumerMods } = require("../mods");
const { CHARGEUR } = require("./faux-jeu");

// Recap des degats (demande du 20 decembre 2026) : pose, programme, affichage.

const BUILD = "13699633";
const ID = "recap-degats";
const PYTHON = process.env.DRAFTELYX_PYTHON27 || "C:\\dev\\outils\\python27\\python.exe";
const sansPython = !fs.existsSync(PYTHON) && "Python 2.7 absent";

const OFFICIELLE = [
  "<battle_elements.xml>",
  '\t<elementList forceHideAll="false">',
  '\t\t<element name="mainHud" class="x">',
  '\t\t\t<properties hitTest = "true"/>',
  "\t\t</element>",
  "\t</elementList>",
  "</battle_elements.xml>",
  "",
].join("\r\n");

test("recap des degats : pose avec son programme et un bouton cliquable, puis plus aucun fichier", async () => {
  const racine = dossierTemporaire("dfx-wows-degats-");
  const resMods = path.join(racine, "bin", BUILD, "res_mods");
  fs.mkdirSync(resMods, { recursive: true });
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const donnees = dossierTemporaire("dfx-wows-degats-donnees-");
  const faire = (action) => agir({ id: ID, action, installations: [installation], donnees, journal: () => {}, ouvert: async () => false, telecharger: async () => OFFICIELLE });
  const etat = () => resumerMods([installation]).find((m) => m.id === ID).etats[0];

  assert.equal(etat(), "absent");
  assert.deepEqual(await faire("installer"), { ok: true });
  assert.equal(etat(), "installe");
  const liste = fs.readFileSync(path.join(resMods, "gui", "battle_elements.xml"), "latin1");
  assert.match(liste, /name="DraftelyxDegats"[^>]*elementName="DraftelyxDegats"><properties hitTest = "true"/);
  assert.ok(liste.indexOf("DraftelyxDegats") < liste.lastIndexOf('name="mainHud"'));
  assert.equal(fs.readFileSync(path.join(resMods, "PnFMods", "DraftelyxDegats", "Main.py"), "latin1"), fs.readFileSync(source(ID, "py"), "latin1").replaceAll("\r\n", "\n"));
  assert.ok(fs.existsSync(path.join(resMods, "gui", "unbound2", "draftelyx", `${ID}.unbound`)));

  assert.deepEqual(await faire("retirer"), { ok: true });
  assert.equal(etat(), "absent");
  // Comme pour les autres mods de bataille : seul un dossier `gui` vide reste.
  assert.deepEqual(fs.readdirSync(resMods), ["gui"]);
  assert.deepEqual(fs.readdirSync(path.join(resMods, "gui")), []);
});

test("recap des degats : l'affichage lit le composant du programme, et seul le titre prend la souris", () => {
  const texte = fs.readFileSync(source(ID, "unbound"), "utf8");
  assert.match(texte, /\(def element DraftelyxDegats \(\) layout=true/);
  assert.ok(texte.includes("'draftelyxDegats'") && fs.readFileSync(source(ID, "py"), "utf8").includes("COMPOSANT = 'draftelyxDegats'"));
  assert.equal(texte.match(/hitTest = true/g).length, 1);
  // Chaque element nomme est defini ici.
  const definis = new Set([...texte.matchAll(/\(def element (\w+)/g)].map((m) => m[1]));
  for (const [, a, b] of texte.matchAll(/\(element (\w+)|renderer='(\w+)'/g)) assert.ok(definis.has(a ?? b), a ?? b);
});

const FAUX_JEU = `
${CHARGEUR}
class O(object):
    def __init__(self, **k): self.__dict__.update(k)
faits = {'donnees': None, 'poses': 0, 'retires': 0, 'notes': [], 'arrets': 0, 'envois': 0}
abonnes = {}
refusees = sys.argv[2].split(',')
def poser(i, c, d):
    faits['poses'] += 1; faits['donnees'] = dict(d); faits['composant'] = c
def envoyer(i, d):
    faits['envois'] += 1; faits['donnees'].update(d)
def retirer(i): faits['retires'] += 1
def abonnement(nom):
    def abonner(f):
        if nom in refusees: raise Exception('inconnue')
        abonnes[nom] = f
    return abonner
def avatar(numero, nom, navire, pur=None): return {8: O(id=numero, isBot=False, name=nom, pureName=pur, ship=O(ref=O(ship=O(id=1, nameUpper=navire))))}
avatars = [avatar(1, '[DFX]Moi', 'YAMATO', 'Moi'), avatar(2, 'Ennemi_A', u'R\\xc9PUBLIQUE'), avatar(3, 'Ennemi_B', 'SHIMAKAZE'), {}]
joueurs = {1: {'id': 1, 'name': 'Moi', 'shipId': 101}, 2: {'id': 2, 'name': 'Ennemi_A', 'shipId': 102}, 3: O(id=3, name='Ennemi_B', shipId=103), 4: {'id': 4, 'name': 'Sans_avatar', 'shipId': 104}}
moi = {'info': {'id': 1, 'shipId': 101}}
noms = ('onBattleShown', 'onBattleQuit', 'onReceiveDamagesOnShip', 'onReceiveShellInfo')
module('constants', UiComponents=O(avatar=8))
module('dataHub', getEntityCollections=lambda nom: avatars if nom == 'avatar' else [])
module('battle', getPlayersInfo=lambda: joueurs, getSelfPlayerInfo=lambda: moi['info'])
module('events', **dict((n, abonnement(n)) for n in noms))
module('callbacks', callback=lambda d, f: abonnes.__setitem__('minuterie', f) or 3, cancel=lambda h: faits.__setitem__('arrets', faits['arrets'] + 1))
module('ui', createUiElement=lambda: 7, addDataComponentWithId=poser, updateUiElementData=envoyer, deleteUiElement=retirer)
module('utils', logInfo=lambda m: faits['notes'].append(m))
charger()
def tir(victime, auteur, degats): abonnes['onReceiveShellInfo'](victime, auteur, 5, 2, 9, 3, degats, (0, 0, 0), 0.5, ())
`;
function jouer(suite, refusees = "") {
  const { stdout, stderr, status } = spawnSync(PYTHON, ["-B", "-c", `${FAUX_JEU}\n${suite}\nprint(json.dumps(faits))`, source(ID, "py"), refusees], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
  return JSON.parse(stdout);
}

test("recap des degats : infliges par navire touche, encaisses par navire auteur, du plus gros au plus petit", { skip: sansPython }, () => {
  const { donnees: d, avant, composant, plie, notes, retires, arrets } = jouer(`
abonnes['onReceiveDamagesOnShip'](102, [{'vehicleID': 101, 'damage': 999.0}])
abonnes['onBattleShown']()
faits['avant'] = dict(faits['donnees'])
# Mes degats sur deux navires ; ceux d'un autre sur le meme navire ne comptent pas.
abonnes['onReceiveDamagesOnShip'](102, [{'vehicleID': 101, 'damage': 12000.4}, {'vehicleID': 103, 'damage': 5000.0}])
abonnes['onReceiveDamagesOnShip'](103, [O(vehicleID=101, damage=30500.0)])
abonnes['onReceiveDamagesOnShip'](102, [(101, 1000.0)])
# Ce que j'encaisse : deux auteurs, dont un sans fiche de joueur, et une source inconnue.
abonnes['onReceiveDamagesOnShip'](101, [{'vehicleID': 102, 'damage': 8000.0}, {'vehicleID': 104, 'damage': 2500.0}, {'vehicleID': 0, 'damage': 300.0}])
abonnes['onReceiveDamagesOnShip'](101, {102: 1500.0})
# Les memes coups, annonces aussi comme tirs : ils ne s'ajoutent pas.
tir(102, 101, 12000.0); tir(101, 102, 8000.0)
# Rien de lisible : ignore sans casser.
abonnes['onReceiveDamagesOnShip'](101, None); abonnes['onReceiveDamagesOnShip'](101, [{'damage': 'x'}, 7]); abonnes['onReceiveDamagesOnShip']()
abonnes['minuterie'](); abonnes['minuterie']()
faits['plie'] = faits['envois']
`);
  assert.equal(composant, "draftelyxDegats");
  // Avant la bataille, rien n'est compte ; au debut, deux listes vides.
  assert.deepEqual([avant.in, avant.en, avant.it, avant.et, avant.partiel, avant.etat], [0, 0, "0", "0", 0, ""]);
  assert.deepEqual([d.in, d.it, d.iv], [2, "43 500", 43500]);
  assert.deepEqual([d.i0s, d.i0j, d.i0d], ["SHIMAKAZE", "Ennemi_B", "30 500"]);
  assert.deepEqual([d.i1s, d.i1j, d.i1d], ["R\u00c9PUBLIQUE", "Ennemi_A", "13 000"]);
  assert.deepEqual([d.en, d.et], [3, "12 300"]);
  assert.deepEqual([d.e0s, d.e0j, d.e0d], ["R\u00c9PUBLIQUE", "Ennemi_A", "9 500"]);
  assert.deepEqual([d.e1s, d.e1j, d.e1d], ["?", "Sans_avatar", "2 500"]);
  assert.deepEqual([d.e2s, d.e2j, d.e2d], ["?", "", "300"]);
  assert.deepEqual([d.partiel, d.etat], [0, ""]);
  // Une seule transmission pour tous ces coups : la seconde minuterie n'a rien a dire.
  assert.equal(plie, 1);
  assert.ok(notes.some((n) => n.includes("mod degats pret")));
  assert.deepEqual([retires, arrets], [0, 0]);
});

test("recap des degats : sans l'annonce complete, les tirs seuls, et l'affichage le sait ; tout est oublie a la sortie", { skip: sansPython }, () => {
  const { donnees: d, premiere, notes, retires, arrets, poses } = jouer(`
abonnes['onBattleShown']()
tir(102, 101, 4000.0); tir(102, 101, 2000.0); tir(101, 103, 700.0); tir(102, 103, 9999.0); tir(101, 101, 50.0)
abonnes['minuterie']()
faits['premiere'] = dict(faits['donnees'])
abonnes['onBattleQuit']()
abonnes['onBattleShown']()
`);
  assert.deepEqual([premiere.in, premiere.i0s, premiere.i0d, premiere.en, premiere.e0s, premiere.e0d, premiere.partiel], [1, "R\u00c9PUBLIQUE", "6 000", 1, "SHIMAKAZE", "700", 1]);
  assert.ok(notes.some((n) => n.includes("annonces 0 et 5 ; infliges 0, encaisses 0 ; par les tirs seuls 6000 et 700")));
  // Bataille suivante : comptes a zero, un nouvel affichage.
  assert.deepEqual([d.in, d.en, d.it, d.partiel], [0, 0, "0", 0]);
  assert.deepEqual([poses, retires, arrets], [2, 1, 1]);
});

test("recap des degats : plus de huit navires, le reste en une ligne ; pannes dites a l'ecran", { skip: sansPython }, () => {
  const { donnees: d } = jouer(`
abonnes['onBattleShown']()
for i in range(11):
    joueurs[10 + i] = {'id': 10 + i, 'name': 'J%d' % i, 'shipId': 200 + i}
    abonnes['onReceiveDamagesOnShip'](200 + i, [{'vehicleID': 101, 'damage': 1000.0 * (i + 1)}])
abonnes['minuterie']()
`);
  assert.equal(d.in, 8);
  assert.deepEqual([d.i0j, d.i0d, d.i6j, d.i6d], ["J10", "11 000", "J4", "5 000"]);
  assert.deepEqual([d.i7s, d.i7j, d.i7d, d.it], ["Autres (4)", "", "10 000", "66 000"]);

  // Le jeu ne donne aucune des deux annonces : le mod se charge quand meme, et le dit.
  const muet = jouer("abonnes['onBattleShown']()", "onReceiveDamagesOnShip,onReceiveShellInfo");
  assert.equal(muet.donnees.etat, "le jeu ne donne pas les degats a ce mod");
  assert.ok(muet.notes.some((n) => n.includes("onReceiveDamagesOnShip refusee")));

  // Navire du joueur introuvable : dit apres vingt essais, sans rien compter.
  const perdu = jouer(`
moi['info'] = {'id': 1}
abonnes['onBattleShown']()
abonnes['onReceiveDamagesOnShip'](102, [{'vehicleID': 101, 'damage': 500.0}])
for i in range(25): abonnes['minuterie']()
`);
  assert.deepEqual([perdu.donnees.in, perdu.donnees.etat], [0, "navire du joueur introuvable"]);
  assert.ok(perdu.notes.some((n) => n.includes("navire du joueur introuvable dans ['id']")));
});
