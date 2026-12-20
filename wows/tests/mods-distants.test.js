const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { dossierTemporaire } = require("../../wot/tests/fabrique-replay");
const { VERSIONS_EMBARQUEES, agir, resumerMods } = require("../mods");
const { DEPOT, DOSSIER, MANIFESTE, charger, composerManifeste, empreinte, mettreAJour, oublier, texte, versionDe } = require("../mods-distants");

const BUILD = "13699633";
const ID = "parties-quittees";
const LIVRE = fs.readFileSync(path.join(__dirname, "..", "mod", `${ID}.py`));
const NOUVEAU = Buffer.from(`${LIVRE.toString("latin1")}# plus recent\n`, "latin1");
const versions = (versionApp = "1.2.47") => ({ versionApp, embarquees: VERSIONS_EMBARQUEES });
const entree = (octets = NOUVEAU, plus = {}) => ({ version: "9.0.0", appMin: "1.2.47", fichiers: { py: empreinte(octets) }, ...plus });

/** Faux depot : `fichiers` par nom ; note chaque demande. */
function depot(fichiers) {
  const vus = [];
  const aller = async (url, options) => {
    vus.push([url, options]);
    const nom = url.slice(DEPOT.length + 1);
    const contenu = fichiers[nom];
    if (contenu === undefined) return { ok: false, status: 404 };
    return { ok: true, arrayBuffer: async () => (typeof contenu === "string" ? Buffer.from(contenu) : contenu) };
  };
  return { aller, vus };
}
const publier = (e = entree(), octets = NOUVEAU) => depot({ [MANIFESTE]: JSON.stringify({ [ID]: e, inconnu: e }), [`${ID}.py`]: octets });

test("le manifeste livre correspond aux fichiers et aux versions des mods", () => {
  const livre = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "mod", MANIFESTE), "utf8"));
  assert.deepEqual(livre, composerManifeste(VERSIONS_EMBARQUEES, livre, "0.0.0"), "relancer : node outils/manifeste-mods.js");
  assert.deepEqual(Object.keys(livre), Object.keys(VERSIONS_EMBARQUEES));
  // Les fins de ligne ne changent pas l'empreinte : Git peut les convertir.
  assert.equal(empreinte(Buffer.from("a\r\nb\r\n")), empreinte(Buffer.from("a\nb\n")));
});

test("un mod plus recent est recu, verifie, puis pose a la place de celui livre", async (t) => {
  t.after(oublier);
  const donnees = dossierTemporaire("dfx-wows-recus-");
  const { aller, vus } = publier();
  const journal = [];
  assert.deepEqual(await mettreAJour(donnees, { ...versions(), aller, journal: (m) => journal.push(m) }), [ID]);
  assert.deepEqual(vus.map(([url]) => url), [`${DEPOT}/${MANIFESTE}`, `${DEPOT}/${ID}.py`]);
  assert.ok(vus.every(([, o]) => o.credentials === "omit" && o.redirect === "error"));
  assert.equal(versionDe(ID, "0.1.0"), "9.0.0");
  assert.equal(texte(ID, "py"), NOUVEAU.toString("latin1"));
  assert.deepEqual(journal, [`wows: mod ${ID} 9.0.0 recu`]);
  // Deja en main : rien n'est retelecharge.
  assert.deepEqual(await mettreAJour(donnees, { ...versions(), aller }), []);
  assert.equal(vus.length, 3);

  // La pose prend le fichier recu ; l'etat et la version suivent.
  const racine = dossierTemporaire("dfx-wows-jeu-");
  const resMods = path.join(racine, "bin", BUILD, "res_mods");
  fs.mkdirSync(resMods, { recursive: true });
  const installation = { racine, version: `15.11.0.0.${BUILD}` };
  const mod = () => resumerMods([installation], donnees).find((m) => m.id === ID);
  assert.deepEqual(await agir({ id: ID, action: "installer", installations: [installation], donnees, journal: () => {}, ouvert: async () => false }), { ok: true });
  assert.deepEqual([mod().version, mod().etats[0]], ["9.0.0", "installe"]);
  assert.ok(fs.readFileSync(path.join(resMods, "PnFMods", "DraftelyxResultats", "Main.py")).equals(NOUVEAU));
  // Sans les fichiers recus, le mod pose n'est plus celui attendu.
  oublier();
  assert.deepEqual([mod().version, mod().etats[0]], [VERSIONS_EMBARQUEES[ID], "a-remettre"]);
  // Au redemarrage, ils sont relus du disque.
  assert.deepEqual(charger(donnees, versions()), [ID]);
  assert.equal(mod().etats[0], "installe");
});

test("fichier modifie sur le disque, application trop ancienne ou depassee : retour aux fichiers livres", async (t) => {
  t.after(oublier);
  const donnees = dossierTemporaire("dfx-wows-recus-");
  await mettreAJour(donnees, { ...versions(), aller: publier().aller });
  const recu = path.join(donnees, DOSSIER, `${ID}.py`);
  fs.appendFileSync(recu, "import os\n");
  assert.deepEqual(charger(donnees, versions()), []);
  assert.equal(texte(ID, "py"), LIVRE.toString("latin1"));
  assert.deepEqual(fs.readdirSync(path.join(donnees, DOSSIER)), []);

  await mettreAJour(donnees, { ...versions(), aller: publier().aller });
  assert.deepEqual(charger(donnees, versions("1.2.46")), [], "application trop ancienne");
  await mettreAJour(donnees, { ...versions(), aller: publier().aller });
  assert.deepEqual(charger(donnees, { versionApp: "1.2.47", embarquees: { ...VERSIONS_EMBARQUEES, [ID]: "9.0.0" } }), [], "l'application livre deja cette version");
});

test("rien n'est recu si quoi que ce soit s'ecarte de l'attendu", async (t) => {
  t.after(oublier);
  const refuses = {
    "empreinte fausse": publier(entree(LIVRE)),
    "pas plus recent": publier(entree(NOUVEAU, { version: VERSIONS_EMBARQUEES[ID] })),
    "application trop ancienne": publier(entree(NOUVEAU, { appMin: "1.2.48" })),
    "fichier en trop": publier(entree(NOUVEAU, { fichiers: { py: empreinte(NOUVEAU), unbound: empreinte(NOUVEAU) } })),
    "version illisible": publier(entree(NOUVEAU, { version: "../9" })),
    "fichier absent": depot({ [MANIFESTE]: JSON.stringify({ [ID]: entree() }) }),
    "fichier trop gros": publier(entree(Buffer.alloc(400 * 1024, 35)), Buffer.alloc(400 * 1024, 35)),
    "manifeste illisible": depot({ [MANIFESTE]: "<html>" }),
    "manifeste absent": depot({}),
    "reseau coupe": { aller: async () => Promise.reject(new Error("coupure")) },
  };
  for (const [cas, { aller }] of Object.entries(refuses)) {
    const donnees = dossierTemporaire("dfx-wows-recus-");
    assert.deepEqual(await mettreAJour(donnees, { ...versions(), aller }), [], cas);
    assert.equal(texte(ID, "py"), LIVRE.toString("latin1"), cas);
    assert.ok(!fs.existsSync(path.join(donnees, DOSSIER, `${ID}.json`)), cas);
  }
  // Un mod inconnu de l'application n'est jamais demande.
  const { aller, vus } = depot({ [MANIFESTE]: JSON.stringify({ "../../ailleurs": entree() }) });
  await mettreAJour(dossierTemporaire("dfx-wows-recus-"), { ...versions(), aller });
  assert.equal(vus.length, 1);
});
