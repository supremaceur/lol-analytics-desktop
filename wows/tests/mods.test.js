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

/** Un gabarit d'inclinaison (rang 0, 1, 2) et ses quatre crans, formules lues dans le fichier. */
function gabarit(rang, options) {
  const r = reglette(options);
  const formule = (nom) => new RegExp(`\\(var ${nom}:\\w+ = "([^"]+)"`).exec(CODE)[1];
  const evaluer = (texte, index, plus = {}) => {
    const v = { ...r, _pasReel: r.pasReel, _longueur: r.longueur, ...plus };
    return new Function(...Object.keys(v), `return ${texte.replaceAll("$index", String(index))}`)(...Object.values(v));
  };
  const metres = evaluer(formule("metres"), rang);
  const demi = evaluer(formule("demi"), rang, { metres });
  const visible = evaluer(/def element DraftelyxGabarit[\s\S]*?\(bind visible "([^"]+)"/.exec(CODE)[1], rang, { demi });
  const crans = [0, 1, 2, 3].map((i) => ({ part: evaluer(formule("part"), i), angle: evaluer(formule("angleLu"), i) }));
  return { ...r, metres, demi, visible, crans, lisible: evaluer(formule("lisible"), rang, { demi }) };
}

test("gabarits d'inclinaison : 120, 180 et 240 m a l'echelle, crans au sinus de l'angle", () => {
  for (const [rang, attendu] of [[0, 120], [1, 180], [2, 240]]) {
    const g = gabarit(rang, { km: 12, angleDegres: 4 });
    assert.equal(g.metres, attendu);
    const metres = ((2 * g.demi) / (g.demiLargeur / Math.tan(g.angle / 2))) * 12000;
    assert.ok(Math.abs(metres - attendu) < 0.01, String(metres));
    for (const { part, angle } of g.crans) {
      assert.ok(Math.abs(part - Math.sin((Number(angle) * Math.PI) / 180)) < 0.005, `${angle} : ${part}`);
    }
  }
});

test("gabarits : caches sans distance, trop petits ou plus larges que la reglette", () => {
  assert.equal(gabarit(0, { km: 0 }).visible, false);
  assert.equal(gabarit(0, { km: 20, angleDegres: 40 }).visible, false);
  assert.equal(gabarit(2, { km: 1, angleDegres: 3 }).visible, false);
  const lu = gabarit(2, { km: 12, angleDegres: 4 });
  assert.equal(lu.visible, true);
  assert.equal(lu.lisible, true);
  assert.equal(gabarit(0, { km: 18, angleDegres: 20 }).lisible, false);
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
