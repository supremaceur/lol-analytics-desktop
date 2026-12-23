const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { FICHIER_DEGATS, SANS_DEGATS, composer, creerGuetDegats } = require("../degats-equipes");
const { source } = require("../mod-bataille");
const { agir, resumerMods } = require("../mods");
const { tousLesJoueurs } = require("../resultats");
const { BLOCS, LARGEUR, ajouterAuTableau, composerFichierDuMod, contientLeTableau, estFichierDuMod, inscrireAuxAjouts, retirerDuTableau } = require("../tableau-resultats");
const { CHARGEUR } = require("./faux-jeu");

// Degats de tous les joueurs dans « Score de l'equipe » (demande du 23 decembre 2026).

const BUILD = "13699633";
const ID = "degats-equipes";
const PYTHON = process.env.DRAFTELYX_PYTHON27 || "C:\\dev\\outils\\python27\\python.exe";
const sansPython = !fs.existsSync(PYTHON) && "Python 2.7 absent";

// ---- le fichier d'interface, reduit a ce que nous y cherchons ----------

const bouton = (champ, colonne) =>
  [
    "\t\t\t\t<block>",
    `\t\t\t\t\t<bind name="instance" value="'TeamListSortButton'; {\t_width: '34px',`,
    `\t\t\t\t\t\t\t\t\t\t\t\t\t\t_sortingFieldName: '${champ}',`,
    `\t\t\t\t\t\t\t\t\t\t\t\t\t\t_tooltipText: '${champ === "ships_killed" ? "IDS_BY_KILLS" : "IDS_AUTRE"}',`,
    `\t\t\t\t\t\t\t\t\t\t\t\t\t\t_sortingColumnId: ${colonne},`,
    `\t\t\t\t\t\t\t\t\t\t\t\t\t\t_imageUrl: 'url:../service_kit/battle_results/icon.png'}"/>`,
    "\t\t\t\t</block>",
  ].join("\n");
const caseDe = (champ) =>
  [
    "\t\t\t\t<block>",
    "\t\t\t\t\t<style>",
    '\t\t\t\t\t\t<width value="34px"/>',
    '\t\t\t\t\t\t<hitTest value="false"/>',
    "\t\t\t\t\t</style>",
    '\t\t\t\t\t<styleClass value="$MiddleVAligned"/>',
    '\t\t\t\t\t<block type="text">',
    `\t\t\t\t\t\t<bind name="visible" value="${champ} != 0"/>`,
    "\t\t\t\t\t\t<style>",
    '\t\t\t\t\t\t\t<width value="100%"/>',
    "\t\t\t\t\t\t</style>",
    '\t\t\t\t\t\t<styleClass value="$TextHeaderBigDefault"/>',
    `\t\t\t\t\t\t<bind name="text" value="${champ}"/>`,
    "\t\t\t\t\t</block>",
    "\t\t\t\t</block>",
  ].join("\n");
const OFFICIEL = [
  "<ui>",
  '\t<block className="UIListTeamResult">',
  "\t\t<style>",
  '\t\t\t<marginTop value="-1px"/>',
  '\t\t\t<flow value="horizontal"/>',
  "\t\t</style>",
  "\t</block>",
  '\t<block className="UIlistBaseLeft">',
  "\t\t<bind name=\"style\" value=\"'width'; isResourcesEnabled ? '572px' : '606px'\"/>",
  bouton("ships_killed", "sortingColumnId"),
  bouton("killed_planes", "sortingColumnId"),
  "\t</block>",
  '\t<block className="UIlistBaseRight">',
  "\t\t<bind name=\"style\" value=\"'width'; isResourcesEnabled ? '575px' : '609px'\"/>",
  bouton("killed_planes", "_sortingFieldName"),
  bouton("ships_killed", "_sortingFieldName"),
  "\t</block>",
  '\t<block className="SimpleUIListTeamResultRowRendererLeft">',
  caseDe("ships_killed"),
  caseDe("killed_planes"),
  "\t</block>",
  '\t<block className="SimpleUIListTeamResultRowRendererRight">',
  caseDe("killed_planes"),
  caseDe("ships_killed"),
  "\t</block>",
  "</ui>",
  "",
].join("\n");

test("tableau des equipes : trois colonnes de chaque cote, dans l'ordre du tableau, et retour exact", () => {
  const pose = ajouterAuTableau(OFFICIEL);
  assert.ok(pose !== null && contientLeTableau(pose) && !contientLeTableau(OFFICIEL));
  assert.equal(retirerDuTableau(pose), OFFICIEL);
  assert.equal(ajouterAuTableau(pose), pose);
  // Les deux listes s'elargissent de la largeur de nos colonnes.
  assert.ok(pose.includes(`'${572 + LARGEUR}px' : '${606 + LARGEUR}px'`) && pose.includes(`'${575 + LARGEUR}px' : '${609 + LARGEUR}px'`));
  const place = (texte, depuis = 0) => pose.indexOf(texte, depuis);
  // L'ensemble est ramene a gauche de la largeur ajoutee a chaque liste.
  assert.ok(pose.includes(`<marginTop value="-1px"/><marginLeft value="-${LARGEUR}px"/>`));
  // A gauche : nos titres et nos cases juste avant les destructions. A droite, en miroir : juste apres.
  assert.ok(place("'DraftelyxEquipesTitresGauche'") < place("_sortingFieldName: 'ships_killed'"));
  assert.ok(place("'DraftelyxEquipesTitresDroite'") > pose.lastIndexOf("_sortingFieldName: 'ships_killed'"));
  const ligneGauche = place("SimpleUIListTeamResultRowRendererLeft");
  const ligneDroite = place("SimpleUIListTeamResultRowRendererRight");
  assert.ok(ligneGauche < place("'DraftelyxEquipesLigneGauche'") && place("'DraftelyxEquipesLigneGauche'") < place('value="ships_killed"', ligneGauche));
  assert.ok(place("'DraftelyxEquipesLigneDroite'") > place('value="ships_killed"', ligneDroite));
  // Nos blocs sont a la fin, lisent le composant du mod par le numero de compte, et le fichier se termine comme avant.
  assert.ok(pose.endsWith(`${BLOCS}</ui>\n`));
  assert.match(BLOCS, /CC\.mods_DataComponent; 'draftelyxEquipes'/);
  assert.match(BLOCS, /dfx\['d' \+ _cle\]/);
  assert.equal(pose.split("{_cle: player.dbId}").length, 3);
  // Fins de ligne d'un autre outil : memes colonnes, meme retour.
  const windows = OFFICIEL.replaceAll("\n", "\r\n");
  assert.equal(retirerDuTableau(ajouterAuTableau(windows)), windows);
});

test("tableau des equipes : un fichier qui n'a pas la forme attendue est refuse", () => {
  assert.equal(ajouterAuTableau(OFFICIEL.replace("'572px' : '606px'", "'570px' : '600px'")), null);
  assert.equal(ajouterAuTableau(OFFICIEL.replace("IDS_BY_KILLS", "IDS_AUTRE")), null);
  assert.equal(ajouterAuTableau(OFFICIEL.replace('value="ships_killed"', 'value="autre"')), null);
  assert.equal(ajouterAuTableau(`${OFFICIEL}<suite/>`), null);
  assert.equal(ajouterAuTableau(OFFICIEL.replace('<marginTop value="-1px"/>', '<marginTop value="0px"/>')), null);
  assert.equal(ajouterAuTableau(OFFICIEL.replace("<ui>", '<ui>\n<block className="DraftelyxEquipesAutre"/>')), null);
  assert.equal(ajouterAuTableau(""), null);
  assert.equal(composerFichierDuMod(OFFICIEL.replace("IDS_BY_KILLS", "IDS_AUTRE")), null);
  // Sans section des mods, ou avec deux : la liste des ajouts est refusee.
  assert.equal(inscrireAuxAjouts("<uss_settings.xml>\n</uss_settings.xml>\n"), null);
  assert.equal(inscrireAuxAjouts("<mods>\n</mods>\n<mods>\n</mods>\n"), null);
});

const AJOUTS = ["<uss_settings.xml>", "  <default>", "\t<xmlfile>../unbound/markup.xml</xmlfile>", "  </default>", "  <mods>", "    <!-- <xmlfile>../unbound/mods/exemple.xml</xmlfile> </mods> -->", "  </mods>", "</uss_settings.xml>", ""].join("\n");
const officiels = { "gui/unbound/markup.xml": OFFICIEL, "gui/uss_settings.xml": AJOUTS };

test("degats des equipes : pose avec son programme, son depot et son fichier d'ajouts, puis plus aucun fichier", async () => {
  const racine = dossierTemporaire("dfx-wows-equipes-");
  const resMods = path.join(racine, "bin", BUILD, "res_mods");
  fs.mkdirSync(resMods, { recursive: true });
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const donnees = dossierTemporaire("dfx-wows-equipes-donnees-");
  const demandes = [];
  const telecharger = async (version, _aller, partage) => (demandes.push(partage.chemin), partage.estValide(officiels[partage.chemin]) ? officiels[partage.chemin] : null);
  const faire = (action) => agir({ id: ID, action, installations: [installation], donnees, journal: () => {}, ouvert: async () => false, telecharger });
  const etat = () => resumerMods([installation]).find((m) => m.id === ID).etats[0];
  const ajouts = path.join(resMods, "gui", "uss_settings.xml");
  const duMod = path.join(resMods, "gui", "unbound", "mods", "draftelyx_equipes.xml");
  const ancien = path.join(resMods, "gui", "unbound", "markup.xml");

  assert.equal(etat(), "absent");
  assert.deepEqual(await faire("installer"), { ok: true });
  assert.equal(etat(), "installe");
  assert.deepEqual(demandes.sort(), ["gui/unbound/markup.xml", "gui/uss_settings.xml"]);
  // Le jeu est dirige vers notre fichier par la section qu'il prevoit pour les mods, pas par un commentaire.
  const inscrit = fs.readFileSync(ajouts, "latin1");
  assert.match(inscrit, /-->\n\t<xmlfile>\.\.\/unbound\/mods\/draftelyx_equipes\.xml<\/xmlfile>\n  <\/mods>\n<!-- draftelyx:origine [0-9a-f]{40} -->\n<\/uss_settings\.xml>\n$/);
  // Notre fichier : les cinq blocs du tableau avec nos colonnes, puis nos quatre blocs. Le gros fichier du jeu n'est pas pose.
  const pose = fs.readFileSync(duMod, "latin1");
  assert.equal(pose, composerFichierDuMod(OFFICIEL));
  assert.ok(estFichierDuMod(pose) && !estFichierDuMod(OFFICIEL));
  assert.deepEqual([...pose.matchAll(/^\t<block className="(\w+)">/gm)].map((m) => m[1]), [
    "UIListTeamResult", "UIlistBaseLeft", "UIlistBaseRight", "SimpleUIListTeamResultRowRendererLeft", "SimpleUIListTeamResultRowRendererRight",
    "DraftelyxEquipesTitresGauche", "DraftelyxEquipesTitresDroite", "DraftelyxEquipesLigneGauche", "DraftelyxEquipesLigneDroite",
  ]);
  assert.equal(pose.split("{_cle: player.dbId}").length, 3);
  assert.ok(!fs.existsSync(ancien));
  const dossier = path.join(resMods, "PnFMods", "DraftelyxEquipes");
  assert.equal(fs.readFileSync(path.join(dossier, "Main.py"), "latin1"), fs.readFileSync(source(ID, "py"), "latin1").replaceAll("\r\n", "\n"));
  assert.equal(fs.readFileSync(path.join(dossier, FICHIER_DEGATS), "latin1"), SANS_DEGATS);
  // Fichier d'ajouts abime : a remettre.
  fs.writeFileSync(duMod, pose.slice(0, -40), "latin1");
  assert.equal(etat(), "a-remettre");

  assert.deepEqual(await faire("retirer"), { ok: true });
  assert.equal(etat(), "absent");
  assert.deepEqual(fs.readdirSync(resMods), ["gui"]);
  assert.deepEqual(fs.readdirSync(path.join(resMods, "gui")), []);

  // Les ajouts d'un autre mod, deja en place : notre ligne s'y ajoute, et au retrait le fichier reste tel qu'il etait.
  const autre = AJOUTS.replace("  </mods>", "\t<xmlfile>../unbound/mods/autre.xml</xmlfile>\n  </mods>");
  fs.writeFileSync(ajouts, autre, "latin1");
  assert.deepEqual(await faire("installer"), { ok: true });
  assert.equal(etat(), "installe");
  assert.ok(fs.readFileSync(ajouts, "latin1").includes("autre.xml</xmlfile>\n\t<xmlfile>../unbound/mods/draftelyx_equipes.xml</xmlfile>\n  </mods>"));
  assert.deepEqual(await faire("retirer"), { ok: true });
  assert.equal(fs.readFileSync(ajouts, "latin1"), autre);
});

test("degats des equipes : le tableau complete par la 1.2.49, que le jeu ne lisait pas, est rendu au jeu", async () => {
  const racine = dossierTemporaire("dfx-wows-equipes-ancien-");
  const resMods = path.join(racine, "bin", BUILD, "res_mods");
  const ancien = path.join(resMods, "gui", "unbound", "markup.xml");
  fs.mkdirSync(path.dirname(ancien), { recursive: true });
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const donnees = dossierTemporaire("dfx-wows-equipes-ancien-d-");
  const telecharger = async (version, _aller, partage) => officiels[partage.chemin];
  const faire = (action) => agir({ id: ID, action, installations: [installation], donnees, journal: () => {}, ouvert: async () => false, telecharger });
  const sha1 = (texte) => require("node:crypto").createHash("sha1").update(texte, "latin1").digest("hex");
  // Pose par la 1.2.49 : l'original marque de son empreinte, puis nos colonnes.
  const marque = OFFICIEL.replace("</ui>", `\t<!-- draftelyx:origine ${sha1(OFFICIEL)} -->\n</ui>`);
  fs.writeFileSync(ancien, ajouterAuTableau(marque), "latin1");
  assert.deepEqual(await faire("installer"), { ok: true });
  assert.ok(!fs.existsSync(ancien));
  assert.deepEqual(fs.readdirSync(path.join(resMods, "gui", "unbound")), ["mods"]);
  // Celui d'un autre mod, que nous avions complete : il reste, sans nos colonnes.
  const autre = OFFICIEL.replace("<ui>", "<ui>\n\t<!-- un autre mod -->");
  fs.writeFileSync(ancien, ajouterAuTableau(autre), "latin1");
  assert.deepEqual(await faire("retirer"), { ok: true });
  assert.equal(fs.readFileSync(ancien, "latin1"), autre);
});

test("degats des equipes : sans le fichier officiel de la version, rien n'est pose", async () => {
  const racine = dossierTemporaire("dfx-wows-equipes-refus-");
  const resMods = path.join(racine, "bin", BUILD, "res_mods");
  fs.mkdirSync(resMods, { recursive: true });
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const demande = { id: ID, action: "installer", installations: [installation], donnees: dossierTemporaire("dfx-wows-equipes-d-"), journal: () => {}, ouvert: async () => false };
  assert.equal((await agir({ ...demande, telecharger: async () => null })).ok, false);
  assert.deepEqual(fs.readdirSync(resMods), []);
});

// ---- lecture du replay et depot ---------------------------------------

test("tous les joueurs d'un replay : nombres seuls, une ligne par numero de compte", () => {
  const ligne = (n) => [n, "Pseudo", true, 1.6, null, [1, 2], 0, 4000 + n, 9];
  const lus = tousLesJoueurs({ arenaUniqueID: 6144910292021093, commonList: [6144910292021093, 4221, 1797386127], playersPublicInfo: { 501: ligne(1), 502: ligne(2), abc: ligne(3), 503: [1, 2] } });
  assert.deepEqual(lus, { taille: 9, arene: "6144910292021093", debut: "1797386127", joueurs: [{ id: "501", valeurs: [1, null, 1, 1.6, null, null, 0, 4001, 9] }, { id: "502", valeurs: [2, null, 1, 1.6, null, null, 0, 4002, 9] }] });
  assert.equal(composer("b.wowsreplay:1:2", lus), "bataille;b.wowsreplay:1:2;9;6144910292021093;1797386127\n501;1,,1,2,,,0,4001,9\n502;2,,1,2,,,0,4002,9\nfin\n");
  // Listes de longueurs differentes, ou rien d'utilisable : refus.
  assert.equal(tousLesJoueurs({ playersPublicInfo: { 501: ligne(1), 502: [...ligne(2), 0] } }), null);
  assert.equal(tousLesJoueurs({ playersPublicInfo: {} }), null);
  // Sans numero d'arene ni debut : des zeros, que le mod ne prend jamais pour une correspondance.
  assert.deepEqual([tousLesJoueurs({ playersPublicInfo: { 501: ligne(1) } }).arene, tousLesJoueurs({ playersPublicInfo: { 501: ligne(1) } }).debut], ["0", "0"]);
  assert.equal(tousLesJoueurs(null), null);
});

test("guet des degats : le dernier replay termine est depose une fois, a cote du programme du mod", () => {
  const racine = dossierTemporaire("dfx-wows-guet-");
  const depot = path.join(racine, "bin", BUILD, "res_mods", "PnFMods", "DraftelyxEquipes");
  fs.mkdirSync(depot, { recursive: true });
  fs.mkdirSync(path.join(racine, "replays"));
  fs.writeFileSync(path.join(depot, FICHIER_DEGATS), SANS_DEGATS);
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const lus = { taille: 8, arene: "77", debut: "1797386127", joueurs: [{ id: "501", valeurs: [1, 2, 3, 4, 5, 6, 0, 4001] }] };
  const reponses = [null, null, lus];
  const lectures = [];
  const notes = [];
  const guet = creerGuetDegats({ installations: () => [installation], journal: (m) => notes.push(m), lire: (chemin) => (lectures.push(path.basename(chemin)), reponses.shift() ?? null) });
  const deposes = () => fs.readFileSync(path.join(depot, FICHIER_DEGATS), "latin1");
  const t0 = Date.now();

  // Pendant la bataille : seul `temp.wowsreplay` existe, rien n'est ouvert.
  fs.writeFileSync(path.join(racine, "replays", "temp.wowsreplay"), "x");
  guet.regarder(t0);
  assert.deepEqual(lectures, []);
  // Le replay nomme apparait, sans ses resultats d'abord : on reessaie, pas plus d'une fois toutes les 4 s.
  const nom = "20261223_210000_PGSB110-Grossdeutschland_45_Zigzag.wowsreplay";
  fs.writeFileSync(path.join(racine, "replays", nom), "x");
  guet.regarder(t0);
  guet.regarder(t0 + 1000);
  assert.deepEqual(lectures, [nom]);
  assert.equal(deposes(), SANS_DEGATS);
  guet.regarder(t0 + 5000);
  guet.regarder(t0 + 10000);
  assert.equal(lectures.length, 3);
  assert.match(deposes(), /^bataille;20261223_210000_[^;]+;8;77;1797386127\n501;1,2,3,4,5,6,0,4001\nfin\n$/);
  // Depose : ce replay n'est plus rouvert.
  guet.regarder(t0 + 60000);
  assert.equal(lectures.length, 3);
  assert.ok(notes.some((n) => n.includes("deposes pour 1 joueur")));
  // Un replay de la veille ne concerne plus l'ecran : ignore.
  const vieux = path.join(racine, "replays", "20261222_210000_PGSB110-Grossdeutschland_45_Zigzag.wowsreplay");
  fs.writeFileSync(vieux, "x");
  fs.utimesSync(vieux, new Date(t0 - 86400000), new Date(t0 - 86400000));
  guet.regarder(t0 + 70000);
  assert.equal(lectures.length, 3);
});

test("guet des degats : mod absent du jeu, aucun replay n'est ouvert", () => {
  let lectures = 0;
  creerGuetDegats({ installations: () => [], journal: () => {}, lire: () => (lectures++, null) }).regarder();
  assert.equal(lectures, 0);
});

// ---- le programme du mod, dans un faux jeu ----------------------------

const FAUX_JEU = `
${CHARGEUR}
faits = {'donnees': None, 'poses': 0, 'envois': 0, 'notes': [], 'arrets': 0, 'composant': None}
abonnes = {}
dossier = sys.argv[2]
def poser(i, c, d):
    faits['poses'] += 1; faits['donnees'] = dict(d); faits['composant'] = c
def envoyer(i, d):
    faits['envois'] += 1; faits['donnees'] = dict(d)
def abonnement(nom):
    def abonner(f): abonnes[nom] = f
    return abonner
module('events', onBattleStatsReceived=abonnement('resultats'), onSFMEvent=abonnement('fenetre'))
module('callbacks', callback=lambda d, f: abonnes.__setitem__('minuterie', f) or 3, cancel=lambda h: faits.__setitem__('arrets', faits['arrets'] + 1))
module('ui', createUiElement=lambda: 7, addDataComponentWithId=poser, updateUiElementData=envoyer, deleteUiElement=lambda i: None)
module('utils', logInfo=lambda m: faits['notes'].append(m), getModDir=lambda: dossier)
def ligne(compte, navire, degats, detection, obus, torpilles, taille=550):
    v = [0] * taille
    v[7] = navire; v[438] = degats; v[424] = detection; v[428] = obus; v[429] = torpilles
    return '%d;%s' % (compte, ','.join(str(x) for x in v))
def deposer(*lignes):
    f = open(dossier + '/degats-bataille.txt', 'w'); f.write('\\n'.join(lignes) + '\\n'); f.close()
charger()
`;
function jouer(suite) {
  const dossier = dossierTemporaire("dfx-wows-equipes-py-");
  fs.writeFileSync(path.join(dossier, FICHIER_DEGATS), SANS_DEGATS);
  const { stdout, stderr, status } = spawnSync(PYTHON, ["-B", "-c", `${FAUX_JEU}\n${suite}\nprint(json.dumps(faits))`, source(ID, "py"), dossier.replaceAll("\\", "/")], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
  return JSON.parse(stdout);
}

test("mod des degats des equipes : rien avant le fichier de MA bataille, puis trois chiffres par joueur", { skip: sansPython }, () => {
  const { donnees: d, etapes, composant, arrets, notes } = jouer(`
etapes = []
abonnes['fenetre']('window.show', {'windowName': 'Dock'})
etapes.append(dict(faits['donnees']))
# Fin de ma bataille : le fichier depose est encore celui d'une autre.
deposer('bataille;hier;550;6144910292021092;1797380000', ligne(501, 4001, 11111, 0, 0, 0), 'fin')
abonnes['resultats']({'common': {'arena_id': 6144910292021093, 'start_dt': 1797386127.0}})
abonnes['minuterie']()
etapes.append(dict(faits['donnees']))
# Fichier en cours d'ecriture (pas de « fin »), puis entier.
deposer('bataille;ce soir;550;6144910292021093;1797386127', ligne(501, 4001, 94261, 30500, 1200000, 250000))
abonnes['minuterie']()
etapes.append(dict(faits['donnees']))
deposer('bataille;ce soir;550;6144910292021093;1797386127', ligne(501, 4001, 94261, 30500, 1200000, 250000), ligne(502, 4002, 666, 0, 99400, 0), ligne(503, 4003, 0, 123456, 0, 0), 'fin')
abonnes['minuterie']()
faits['etapes'] = etapes
`);
  assert.equal(composant, "draftelyxEquipes");
  assert.deepEqual(etapes, [{ pret: 0 }, { pret: 0 }, { pret: 0 }]);
  assert.deepEqual(d, { pret: 1, d501: "94.3k", s501: "30.5k", p501: "1.45M", d502: "666", s502: "0", p502: "99.4k", d503: "0", s503: "123k", p503: "0" });
  // Une fois transmis, la relecture s'arrete.
  assert.ok(arrets >= 1);
  assert.ok(notes.some((n) => n.includes("3 joueurs transmis")));
  assert.ok(notes.some((n) => n.includes("autre bataille")));
});

test("mod des degats des equipes : version du jeu inconnue ou fichier abime, rien n'est affiche", { skip: sansPython }, () => {
  const { donnees, notes } = jouer(`
abonnes['resultats']({'common': {'arena_id': 77, 'start_dt': 1797386127}})
deposer('bataille;x;600;77;1797386127', ligne(501, 4001, 500, 0, 0, 0, 600), 'fin')
abonnes['minuterie']()
deposer('bataille;x;550;77;1797386127', ligne(501, 4001, 500, 0, 0, 0)[:-4], 'fin')
abonnes['minuterie']()
deposer('bataille;x;550;77;1797386127', '501;' + ','.join(['x'] * 550), 'fin')
abonnes['minuterie']()
# Ni arene ni debut communs (des zeros ne comptent pas), puis un ancien fichier a trois champs.
deposer('bataille;x;550;0;0', ligne(501, 4001, 500, 0, 0, 0), 'fin')
abonnes['minuterie']()
deposer('bataille;x;550', ligne(501, 4001, 500, 0, 0, 0), 'fin')
abonnes['minuterie']()
abonnes['resultats']({'autre': 1})
abonnes['resultats'](None)
`);
  assert.deepEqual(donnees, { pret: 0 });
  assert.ok(notes.some((n) => n.includes("600 valeurs")));
});
