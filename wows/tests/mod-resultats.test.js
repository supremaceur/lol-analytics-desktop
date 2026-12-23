const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { empreinte } = require("../batailles");
const { ID, SOURCE, creerLecteurDesFins, etat, installer, joindreLesFins, lireFin, retirer } = require("../mod-resultats");
const { agir, resumerMods } = require("../mods");

const BUILD = "13699633";
const DEBUT = 1_797_300_000;
const PYTHON = process.env.DRAFTELYX_PYTHON27 || "C:\\dev\\outils\\python27\\python.exe";

function fauxClient() {
  const racine = dossierTemporaire("dfx-wows-fin-");
  const resMods = path.join(racine, "bin", BUILD, "res_mods");
  fs.mkdirSync(resMods, { recursive: true });
  return {
    installation: { racine, version: `15.11.0.0.${BUILD}` },
    resMods,
    dossier: path.join(resMods, "PnFMods", "DraftelyxResultats"),
    chargeur: path.join(resMods, "PnFModsLoader.py"),
  };
}

const ecrit = (plus = {}) => ({
  version: "0.1.0",
  recu: new Date((DEBUT + 1200) * 1000).toISOString(),
  joueur: "Moi",
  moi: { vehicle_type_id: 4277090288, team_id: 0, damage: 111395, is_alive: true },
  commun: { start_dt: DEBUT, duration_sec: 700, winner_team_id: 1 },
  prive: { premium_type: 2, init_economics: { credits: 200000 }, common_economics: [0, 5] },
  ...plus,
});

const bataille = (plus = {}) => ({
  id: "a",
  debut: new Date((DEBUT - 30) * 1000).toISOString(),
  idNavire: 4277090288,
  joueur: empreinte("Moi"),
  resultats: null,
  ...plus,
});

test("pose puis retrait : le dossier redevient comme avant", () => {
  const c = fauxClient();
  assert.equal(etat(c.installation), "absent");
  assert.deepEqual(installer(c.installation), { ok: true });
  assert.equal(etat(c.installation), "installe");
  assert.equal(fs.readFileSync(c.chargeur, "utf8"), "");
  fs.writeFileSync(path.join(c.dossier, `resultats-${DEBUT}-4277090288.json`), "{}");
  fs.appendFileSync(path.join(c.dossier, "Main.py"), "# ancien");
  assert.equal(etat(c.installation), "a-remettre");
  retirer(c.installation);
  assert.deepEqual(fs.readdirSync(c.resMods), []);
});

test("les autres mods Python et leur chargeur ne sont pas touches", () => {
  const c = fauxClient();
  const autre = path.join(c.resMods, "PnFMods", "Autre", "Main.py");
  fs.mkdirSync(path.dirname(autre), { recursive: true });
  fs.writeFileSync(autre, "autre");
  fs.writeFileSync(c.chargeur, "# d'un pack");
  installer(c.installation);
  retirer(c.installation);
  assert.equal(fs.readFileSync(autre, "utf8"), "autre");
  assert.equal(fs.readFileSync(c.chargeur, "utf8"), "# d'un pack");
  assert.ok(!fs.existsSync(c.dossier));
});

test("chaque mod se pose seul, jeu ferme", async () => {
  const c = fauxClient();
  const demande = { id: ID, action: "installer", installations: [c.installation], donnees: c.resMods, journal: () => {} };
  assert.deepEqual(await agir({ ...demande, ouvert: async () => true }), { ok: false, motif: "jeu-ouvert" });
  assert.deepEqual(await agir({ ...demande, ouvert: async () => false }), { ok: true });
  assert.deepEqual(
    resumerMods([c.installation]).map(({ id, etats }) => [id, ...etats]),
    [["reglette", "absent"], [ID, "installe"], ["barres-equipes", "absent"], ["marche-navires", "absent"], ["panneaux-navires", "absent"], ["pr-joueurs", "absent"], ["stats-session", "absent"], ["garage-hd", "absent"], ["recap-degats", "absent"], ["degats-equipes", "absent"]]
  );
});

test("relecture : des nombres nommes, jamais le pseudonyme", () => {
  const fin = lireFin(ecrit({ moi: { ...ecrit().moi, clan: "ABC", "cle etrange": 1, trop: 1e15 } }));
  assert.equal(fin.debut, DEBUT * 1000);
  assert.deepEqual(fin.moi, { vehicle_type_id: 4277090288, team_id: 0, damage: 111395, is_alive: 1 });
  assert.deepEqual(fin.prive, { premium_type: 2, "init_economics.credits": 200000, "common_economics.0": 0, "common_economics.1": 5 });
  assert.ok(!JSON.stringify(fin).includes("Moi"));
  for (const brut of [null, [], {}, ecrit({ moi: {} }), ecrit({ recu: "x" }), ecrit({ commun: {} })]) assert.equal(lireFin(brut), null);
  // Sans date du serveur : recu moins duree.
  assert.equal(lireFin(ecrit({ commun: { duration_sec: 700 } })).debut, (DEBUT + 500) * 1000);
});

test("une fin ne va qu'a SA bataille, et seulement si le replay n'a rien", () => {
  const fins = [lireFin(ecrit())];
  assert.equal(joindreLesFins([bataille()], fins)[0].fin.moi.damage, 111395);
  assert.ok(!("joueur" in joindreLesFins([bataille()], fins)[0].fin));
  for (const autre of [
    { resultats: { taille: 1 } },
    { idNavire: 1 },
    { joueur: empreinte("Autre") },
    { debut: new Date((DEBUT - 900) * 1000).toISOString() },
  ]) {
    assert.ok(!("fin" in joindreLesFins([bataille(autre)], fins)[0]), JSON.stringify(autre));
  }
  assert.ok(!("fin" in joindreLesFins([bataille()], [...fins, ...fins])[0]), "deux candidates : aucune");
});

test("le mod, execute par Python 2.7 avec un faux jeu", (t) => {
  if (!fs.existsSync(PYTHON)) return t.skip("Python 2.7 absent");
  const c = fauxClient();
  installer(c.installation);
  const banc = path.join(dossierTemporaire("dfx-wows-banc-"), "banc.py");
  fs.writeFileSync(
    banc,
    `
import __builtin__, datetime, json, sys
dossier, source = sys.argv[1:3]
journal, abonnes = [], []
class Utils(object):
    def getModDir(self): return dossier
    def timeNowUTC(self): return datetime.datetime(2026, 12, 16, 10, 0, 0)
    def jsonEncode(self, o): return json.dumps(o)
    def logInfo(self, m, *a, **k): journal.append(m)
class Events(object):
    def onBattleStatsReceived(self, f): abonnes.append(f)
# Le jeu fournit ces deux noms ; os, sys et json sont interdits aux mods.
monde = {'__builtins__': dict((n, getattr(__builtin__, n)) for n in
    'True False None any Exception isinstance int long float dict list tuple str'.split()),
    'utils': Utils(), 'events': Events(), '__name__': 'Main'}
monde['__builtins__']['open'] = lambda chemin, mode: open(chemin, mode)
exec compile(open(source).read(), 'Main.py', 'exec') in monde
def resultats(debut):
    return {
        'me': {'name': 'Moi', 'vehicle_type_id': 4277090288L, 'team_id': 0, 'damage': 111395, 'is_alive': False,
               'distance': 31.5, 'shots_tpd': None, 'killer_weapon': None, 'killer_db_id': 777, 'clan_id': 888, 'account_db_id': 999, 'interactions': {555: {'damage': 1}}},
        'allies': {555: {'name': 'Tiers'}}, 'enemies': {556: {'name': 'Tiers'}}, 'interactions': {'Artillery': [{'playerId': 555}]},
        'common': {'start_dt': debut, 'duration_sec': 700, 'winner_team_id': 1, 'scenario_name': 'x'},
        'privateData': {'premium_type': 2, 'init_economics': {'credits': 200000}, 'common_economics': [0, 5]},
    }
abonnes[0](resultats(${DEBUT}))
abonnes[0](resultats(${DEBUT}))
abonnes[0](resultats(datetime.datetime(2026, 12, 16)))
abonnes[0]({'me': None})
abonnes[0](None)
print json.dumps(journal)
`
  );
  const sortie = spawnSync(PYTHON, [banc, c.dossier, path.join(c.dossier, "Main.py")], { encoding: "utf8" });
  assert.equal(sortie.status, 0, sortie.stderr);
  const journal = JSON.parse(sortie.stdout);
  assert.equal(journal.filter((m) => m.includes("resultats ecrits")).length, 3, sortie.stdout);
  assert.equal(journal.filter((m) => m.includes("non ecrits")).length, 2);

  // Les memes resultats recus deux fois : un seul fichier.
  const fichiers = fs.readdirSync(c.dossier).filter((nom) => nom.endsWith(".json")).sort();
  assert.deepEqual(fichiers, [`resultats-${DEBUT}-4277090288.json`, "resultats-20261216100000-4277090288.json"].sort());
  const texte = fs.readFileSync(path.join(c.dossier, `resultats-${DEBUT}-4277090288.json`), "utf8");
  for (const interdit of ["Tiers", "555", "556", "777", "888", "999", "playerId"]) assert.ok(!texte.includes(interdit), interdit);

  const lecteur = creerLecteurDesFins();
  const fins = lecteur.lire([c.installation]);
  assert.equal(fins.length, 2);
  assert.deepEqual(lecteur.lire([c.installation]), fins);
  const [lue] = joindreLesFins([bataille()], fins);
  assert.equal(lue.fin.moi.distance, 31.5);
  assert.equal(lue.fin.moi.shots_tpd, 0, "une arme absente compte zero");
  assert.ok(!("killer_weapon" in lue.fin.moi));
  assert.equal(lue.fin.prive["init_economics.credits"], 200000);
  // Les fichiers appartiennent a leur version du jeu ; l'application, elle, ne les efface jamais.
  assert.equal(fs.readdirSync(c.dossier).filter((nom) => nom.endsWith(".json")).length, 2);
});

test("le mod reste dans son role : ni bataille en direct, ni reseau, ni joueurs", () => {
  const code = fs.readFileSync(SOURCE, "utf8").replace(/#.*$/gm, "");
  assert.match(code, /^[\x00-\x7f]*$/);
  assert.doesNotMatch(code, /\b(import|battle|web|flash|ui|dataHub|callbacks|getPlayersInfo|enemies|allies)\b/);
  assert.deepEqual([...code.matchAll(/events\.(\w+)/g)].map((m) => m[1]), ["onBattleStatsReceived"]);
});
