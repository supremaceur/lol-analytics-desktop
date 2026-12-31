const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { ID, SOURCE, agir, ajouterEntree, etatDuMod, installer, listeDOrigine, retirer, retirerEntree } = require("../mods");
const { brancherWows } = require("../pont");

const BUILD = "13699633";

function fauxClient() {
  const racine = dossierTemporaire("dfx-wows-mod-");
  fs.mkdirSync(path.join(racine, "bin", BUILD, "res_mods"), { recursive: true });
  const gui = path.join(racine, "bin", BUILD, "res_mods", "gui");
  return {
    installation: { racine, version: `15.11.0.0.${BUILD}` },
    donnees: dossierTemporaire("dfx-wows-mod-donnees-"),
    gui,
    liste: path.join(gui, "crosshairs.xml"),
    notre: path.join(gui, "unbound2", "draftelyx", "reglette.unbound"),
  };
}

/** Liste d'un autre pack : accents en octets bruts, commentaire piege, fins de ligne Windows. */
const AUTRE_LISTE = Buffer.from(
  [
    "<crosshairs>",
    "\t<static></static>",
    "\t<!-- </dynamic> r\xe9ticules -->",
    "\t<dynamic>",
    '\t\t<crosshair name="Nomogram" renderer="NgClassicRenderer"><textures><texture>../crosshairs/ng.png</texture></textures></crosshair>',
    "\t</dynamic>",
    "</crosshairs>",
  ].join("\r\n"),
  "latin1"
);

test("pose puis retrait sans autre mod : le dossier redevient comme avant", () => {
  const c = fauxClient();
  assert.equal(etatDuMod(c.installation), "absent");
  assert.deepEqual(installer(c.installation, c.donnees), { ok: true });
  assert.equal(etatDuMod(c.installation), "installe");
  const liste = fs.readFileSync(c.liste, "utf8");
  assert.equal(liste.match(/<crosshair /g).length, 17);
  assert.ok(liste.indexOf("DraftelyxReglette") > liste.indexOf("<dynamic>"));
  assert.ok(liste.indexOf("DraftelyxReglette") < liste.indexOf("</dynamic>"));
  assert.deepEqual(retirer(c.installation, c.donnees), { ok: true });
  assert.equal(etatDuMod(c.installation), "absent");
  assert.ok(!fs.existsSync(c.liste));
  assert.ok(!fs.existsSync(path.dirname(c.notre)));
});

test("liste d'un autre pack : gardee, sauvegardee, puis rendue intacte", () => {
  const c = fauxClient();
  fs.mkdirSync(c.gui);
  fs.writeFileSync(c.liste, AUTRE_LISTE);
  installer(c.installation, c.donnees);
  installer(c.installation, c.donnees);
  const avec = fs.readFileSync(c.liste, "latin1");
  assert.ok(avec.includes("NgClassicRenderer"));
  assert.equal(avec.match(/DraftelyxReglette/g).length, 1);
  const sauvegardes = path.join(c.donnees, "wows-mods-sauvegardes");
  const copies = fs.readdirSync(sauvegardes);
  assert.equal(copies.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(sauvegardes, copies[0])), AUTRE_LISTE);
  retirer(c.installation, c.donnees);
  assert.equal(fs.readFileSync(c.liste, "latin1").replace(/\s/g, ""), AUTRE_LISTE.toString("latin1").replace(/\s/g, ""));
});

test("une liste sans la forme attendue n'est pas touchee", () => {
  const c = fauxClient();
  fs.mkdirSync(c.gui);
  for (const contenu of ["<crosshairs/>", "<a><dynamic></dynamic><dynamic></dynamic></a>", ""]) {
    fs.writeFileSync(c.liste, contenu);
    assert.deepEqual(installer(c.installation, c.donnees), { ok: false, motif: "liste-inattendue" });
    assert.equal(fs.readFileSync(c.liste, "utf8"), contenu);
    assert.ok(!fs.existsSync(c.notre));
  }
});

test("ecrase par un autre pack ou d'une autre version : a remettre", () => {
  const c = fauxClient();
  installer(c.installation, c.donnees);
  fs.writeFileSync(c.liste, AUTRE_LISTE);
  assert.equal(etatDuMod(c.installation), "a-remettre");
  installer(c.installation, c.donnees);
  fs.appendFileSync(c.notre, "# ancien");
  assert.equal(etatDuMod(c.installation), "a-remettre");
});

test("client inconnu, jeu ouvert ou dossier remplace par un lien : rien n'est ecrit", async (t) => {
  const c = fauxClient();
  const journal = () => {};
  const demande = { id: ID, action: "installer", installations: [c.installation], donnees: c.donnees, journal };
  assert.deepEqual(await agir({ ...demande, ouvert: async () => true }), { ok: false, motif: "jeu-ouvert" });
  assert.deepEqual(await agir({ ...demande, installations: [], ouvert: async () => false }), { ok: false, motif: "client-introuvable" });
  const autre = { ...c.installation, version: "15.12.0.0.13700000" };
  assert.deepEqual(await agir({ ...demande, installations: [autre], ouvert: async () => false }), { ok: false, motif: "client-introuvable" });
  const ailleurs = dossierTemporaire("dfx-ailleurs-");
  try {
    fs.symlinkSync(ailleurs, c.gui, "junction");
  } catch {
    return t.skip("liens indisponibles");
  }
  assert.deepEqual(await agir({ ...demande, ouvert: async () => false }), { ok: false, motif: "ecriture-impossible" });
  assert.deepEqual(fs.readdirSync(ailleurs), []);
});

test("pont : seul le site demande, une action connue, sur ce mod", async (t) => {
  const c = fauxClient();
  const appels = new Map();
  const pont = brancherWows({
    app: { getPath: () => c.donnees, isPackaged: true },
    ipcMain: { handle: (nom, f) => appels.set(nom, f) },
    journal: () => {},
    fenetre: () => null,
    estHoteAutorise: (hote) => hote === "draftelyx.fr",
    installations: () => [c.installation],
    jeuOuvert: async () => false,
  });
  t.after(() => pont.arreter());
  const demander = (demande, url = "https://draftelyx.fr/wows/mods") => appels.get("rift:wows-mods")({ senderFrame: { url } }, demande);
  assert.deepEqual(await demander({ action: "installer", id: ID }, "https://exemple.invalid/"), { ok: false, motif: "origine-refusee" });
  for (const demande of [null, {}, { action: "effacer", id: ID }, { action: "installer", id: "../x" }]) {
    assert.deepEqual(await demander(demande), { ok: false, motif: "valeur-invalide" });
  }
  const pose = await demander({ action: "installer", id: ID });
  assert.equal(pose.ok, true);
  assert.deepEqual(pose.instantane.mods[0].etats, ["installe"]);
  assert.ok(!JSON.stringify(pose).includes(path.basename(c.installation.racine)));
  assert.deepEqual((await demander({ action: "retirer", id: ID })).instantane.mods[0].etats, ["absent"]);
});

// ---- le reticule ------------------------------------------------------

const TEXTE = fs.readFileSync(SOURCE, "utf8");
const CODE = TEXTE.replace(/#.*$/gm, "");
const CONSTANTES = Object.fromEntries([...CODE.matchAll(/\(def constant (DRX_\w+) ([\d.]+)\)/g)].map(([, n, v]) => [n, Number(v)]));

/** Evalue les formules du reticule telles qu'elles sont ecrites dans le fichier. */
function reglette({ largeur = 1920, angleDegres = 4, km = 15 } = {}) {
  const formule = (nom) => new RegExp(`\\(var ${nom}:\\w+ = "([^"]+)"`).exec(CODE)[1];
  const valeurs = {
    ...CONSTANTES, demiLargeur: largeur / 2, angle: (angleDegres * Math.PI) / 180, aimAssist: { distance: km },
    tan: Math.tan, round: Math.round, floor: Math.floor, min: Math.min, max: Math.max, radToGrad: (r) => (r * 180) / Math.PI,
  };
  for (const nom of ["distance", "distanceConnue", "pasReel", "pasDuJeu", "pas", "longueur", "dernier"]) {
    valeurs[nom] = new Function(...Object.keys(valeurs), `return ${formule(nom)}`)(...Object.values(valeurs));
  }
  return valeurs;
}

test("un trait vaut 78 m, une seconde a 30 noeuds, a toute distance et tout zoom", () => {
  for (const km of [5, 10, 15, 20]) {
    for (const angleDegres of [3, 10, 40]) {
      const { pas, demiLargeur, angle } = reglette({ km, angleDegres });
      const metres = (pas / (demiLargeur / Math.tan(angle / 2))) * km * 1000;
      assert.ok(Math.abs(metres - 78) < 0.01, `${km} km : ${metres}`);
    }
  }
});

test("vers 15 km, l'ecart est celui de la reglette du jeu, controle independant de l'echelle", () => {
  const { pas, pasDuJeu } = reglette({ km: 14.9 });
  assert.ok(Math.abs(pas / pasDuJeu - 1) < 0.01, `${pas} / ${pasDuJeu}`);
  assert.ok(reglette({ km: 7.5 }).pas > 1.9 * pasDuJeu);
});

test("distance inconnue : reglette du jeu, jamais une valeur infinie", () => {
  for (const km of [-1, 0]) {
    const r = reglette({ km });
    assert.equal(r.distanceConnue, false);
    assert.equal(r.pas, r.pasDuJeu);
  }
});

test("le repere de flottaison est retire : rien ne decale plus la ligne de visee", () => {
  assert.doesNotMatch(CODE, /flottaison/i);
});

test("les gabarits d'inclinaison de la 0.2.3 sont retires", () => {
  assert.doesNotMatch(CODE, /gabarit/i);
});

/** Un point de l'eventail (rayon 0, 1, 2 ; trait n), formules lues dans le fichier. */
function pointEventail(rayon, n, options) {
  const r = reglette(options);
  const formule = (nom) => new RegExp(`\\(var ${nom}:\\w+ = "([^"]+)"`).exec(CODE)[1];
  const bloc = /def element DraftelyxPoint[\s\S]*?\(sprite/.exec(CODE)[0];
  const lie = (nom) => new RegExp(`\\(bind ${nom} "([^"]+)"`).exec(bloc)[1];
  const evaluer = (texte, index, plus = {}) => {
    const v = { ...r, _pas: r.pas, _longueur: r.longueur, _sensX: 1, _sensY: 1, ...plus };
    return new Function(...Object.keys(v), `return ${texte.replaceAll("$index", String(index))}`)(...Object.values(v));
  };
  const _tangente = evaluer(formule("tangente"), rayon);
  const _limite = evaluer(formule("limite"), rayon);
  const estCinq = evaluer(formule("estCinq"), n);
  const ecart = evaluer(formule("ecart"), n);
  const plus = { _tangente, _limite, estCinq, ecart };
  return { ...r, _tangente, _limite, x: evaluer(lie("x"), n, plus), y: evaluer(lie("y"), n, plus), visible: evaluer(lie("visible"), n, plus) };
}

test("eventail : rayons a 15, 30 et 45 degres, points a la verticale des traits de la reglette", () => {
  for (const [rayon, degres] of [[0, 15], [1, 30], [2, 45]]) {
    const tangente = Math.tan((degres * Math.PI) / 180);
    for (const n of [1, 2]) {
      const p = pointEventail(rayon, n, { km: 12, angleDegres: 4 });
      assert.ok(Math.abs(p._tangente - tangente) < 0.001, `${degres} : ${p._tangente}`);
      assert.equal(p.x, Math.round(p.pas * n));
      assert.ok(Math.abs(p.y - p.x * tangente) <= 1, `${degres}, trait ${n} : ${p.y}`);
      assert.equal(p.visible, true);
    }
  }
});

test("eventail : les droites dessinees suivent les memes pentes et bornent les points", () => {
  const traces = [...CODE.matchAll(/\(lineTo (-?\d+) (-?\d+)\)/g)].map(([, x, y]) => [Math.abs(Number(x)), Math.abs(Number(y))]);
  for (const [rayon, nom] of [[0, "15"], [1, "30"], [2, "45"]]) {
    const p = pointEventail(rayon, 1, { km: 12, angleDegres: 4 });
    const borne = CONSTANTES[`DRX_LIMITE_${nom}`];
    assert.equal(p._limite, Math.min(borne, p.longueur));
    const bouts = traces.filter(([x, y]) => x === borne && Math.abs(y - x * p._tangente) <= 1);
    assert.equal(bouts.length, 8);
    for (const [x, y] of bouts) assert.ok(Math.abs(y - x * p._tangente) <= 1, `${nom} : ${x}, ${y}`);
  }
});

test("pointilles : des tirets sur les droites a 7,5 - 22,5 et 37,5 degres, dans les quatre quarts", () => {
  const bloc = /\(lineStyle 2 0xffffff 0\.6\)[\s\S]*?\n\t\t\t\)/.exec(CODE)[0];
  const tirets = [...bloc.matchAll(/\(moveTo (-?\d+) (-?\d+)\)\s*\(lineTo (-?\d+) (-?\d+)\)/g)].map((m) => m.slice(1).map(Number));
  assert.ok(tirets.length > 100);
  const quarts = new Set();
  const angles = new Set();
  for (const [x0, y0, x1, y1] of tirets) {
    assert.ok(Math.abs(Math.hypot(x1 - x0, y1 - y0) - CONSTANTES.DRX_TIRET) <= 1.5);
    const degres = (Math.atan2(Math.abs(y1), Math.abs(x1)) * 180) / Math.PI;
    const proche = [7.5, 22.5, 37.5].find((a) => Math.abs(a - degres) < 1.5);
    assert.ok(proche, `tiret a ${degres} degres`);
    angles.add(proche);
    quarts.add(`${Math.sign(x1)}${Math.sign(y1)}`);
    assert.ok(Math.abs(x1) <= 1600 && Math.abs(y1) <= 500);
  }
  assert.equal(angles.size, 3);
  assert.equal(quarts.size, 4);
});

test("eventail : pas de point au centre ni au-dela du bout de la droite, ni quand les traits se touchent", () => {
  assert.equal(pointEventail(0, 0, { km: 12, angleDegres: 4 }).visible, false);
  const loin = pointEventail(2, 12, { km: 5, angleDegres: 3 });
  assert.equal(pointEventail(0, 18, { km: 16.8, angleDegres: 4, largeur: 1920 })._limite, 880);
  assert.ok(loin.pas * 12 > loin._limite);
  assert.equal(loin.visible, false);
  const serre = pointEventail(0, 3, { km: 20, angleDegres: 60 });
  assert.ok(serre.pas < CONSTANTES.DRX_PAS_MIN);
  assert.equal(serre.visible, false);
  assert.equal(pointEventail(0, 5, { km: 20, angleDegres: 60 }).visible, true);
});

test("le fichier est bien forme : parentheses, guillemets, elements et fonctions connus", () => {
  assert.match(TEXTE, /^[\x00-\x7f]*$/, "ASCII seulement");
  let profondeur = 0;
  for (const c of CODE.replace(/"[^"]*"|'[^']*'/g, "")) {
    if (c === "(") profondeur += 1;
    if (c === ")") profondeur -= 1;
    assert.ok(profondeur >= 0);
  }
  assert.equal(profondeur, 0);
  for (const ligne of CODE.split("\n")) assert.equal((ligne.match(/"/g) ?? []).length % 2, 0, ligne);
  const definis = [...CODE.matchAll(/\(def element (\w+)/g)].map((m) => m[1]);
  assert.equal(new Set(definis).size, definis.length);
  for (const [, nom] of CODE.matchAll(/\(element (\w+)|renderer='(\w+)'/g)) if (nom) assert.ok(definis.includes(nom), nom);
  for (const [, nom] of CODE.matchAll(/\b(DRX_\w+)/g)) assert.ok(nom in CONSTANTES, nom);
  const connues = ["tan", "round", "floor", "min", "max", "radToGrad", "formatFloatingPoint", "getSingleEntity"];
  for (const [, texte] of CODE.matchAll(/"([^"]*)"/g)) {
    for (const [, nom] of texte.matchAll(/([A-Za-z]\w*)\(/g)) assert.ok(connues.includes(nom), nom);
  }
});

test("ni cible, ni vitesse, ni liste de navires : pas d'aide a la visee", () => {
  assert.doesNotMatch(CODE, /enemy|enemies|CC\.target|\.target\b|getCollection|speed|velocity|yaw/i);
});

test("l'entree ajoutee se retire sans reste", () => {
  assert.equal(retirerEntree(ajouterEntree(listeDOrigine())), listeDOrigine());
});
