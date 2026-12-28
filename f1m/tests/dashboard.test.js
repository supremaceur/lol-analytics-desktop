const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { ecrireJson } = require("../../wot/fichier-json");
const { creerPiloteDashboard } = require("../dashboard");

const muet = () => {};

/** Un faux projet Race Engineer (module + config), comme vocal.test. */
function fauxProjet() {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-dash-"));
  fs.mkdirSync(path.join(dossier, "race_engineer"));
  fs.writeFileSync(path.join(dossier, "race_engineer", "__main__.py"), "");
  fs.writeFileSync(path.join(dossier, "config.toml"), "[dashboard]\n");
  return dossier;
}

function fauxEnfant() {
  const enfant = new EventEmitter();
  enfant.stdout = new EventEmitter();
  enfant.stderr = new EventEmitter();
  enfant.tue = false;
  enfant.kill = () => {
    enfant.tue = true;
    enfant.emit("exit", null);
  };
  return enfant;
}

/** Un pilote avec le réglage projet posé comme l'installation le fait. */
function pilote(dossierProjet, lancerProcessus) {
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-dash-donnees-"));
  if (dossierProjet) ecrireJson(path.join(donnees, "f1m-vocal.json"), { projet: dossierProjet });
  return creerPiloteDashboard({ dossierDonnees: donnees, journal: muet, lancerProcessus });
}

test("sans projet réglé : pas de lancement, état honnête", () => {
  const p = pilote(null, () => {
    throw new Error("ne doit pas être appelé");
  });
  assert.equal(p.photographier().projet, "non-regle");
  assert.deepEqual(p.lancer(), { ok: false, motif: "projet-introuvable" });
});

test("lancer démarre LE module dashboard, une seule instance, sortie relayée", () => {
  const projet = fauxProjet();
  let enfant;
  let commande;
  let args;
  let options;
  const p = pilote(projet, (cmd, a, o) => {
    commande = cmd;
    args = a;
    options = o;
    enfant = fauxEnfant();
    return enfant;
  });
  assert.equal(p.photographier().projet, "present");

  assert.deepEqual(p.lancer(), { ok: true });
  assert.deepEqual(p.lancer(), { ok: false, motif: "deja-lance" });
  // le module lancé est bien le dashboard, depuis le dossier du projet,
  // avec la sortie forcée en UTF-8 (zips <= 1.2.62 sans reconfigure)
  assert.ok(commande.length > 0);
  assert.deepEqual(args, ["-u", "-m", "race_engineer.dashboard"]);
  assert.equal(options.cwd, projet);
  assert.equal(options.env.PYTHONIOENCODING, "utf-8");

  enfant.stdout.emit("data", "Dashboard : http://localhost:8123/\nvue complète\n");
  const photo = p.photographier();
  assert.equal(photo.etat, "lance");
  assert.equal(photo.nomProjet, path.basename(projet));
  assert.deepEqual(photo.sortie, ["Dashboard : http://localhost:8123/", "vue complète"]);
});

test("arreter tue le processus ; une fin en erreur laisse un motif", () => {
  let enfant;
  const p = pilote(fauxProjet(), () => {
    enfant = fauxEnfant();
    return enfant;
  });
  assert.deepEqual(p.arreter(), { ok: false, motif: "deja-arrete" });
  assert.deepEqual(p.lancer(), { ok: true });
  assert.deepEqual(p.arreter(), { ok: true });
  assert.equal(enfant.tue, true);
  assert.equal(p.photographier().etat, "arrete");

  // relance possible après l'arrêt ; une fin code 1 (port déjà pris,
  // Python absent du .venv...) est exposée à la page
  assert.deepEqual(p.lancer(), { ok: true });
  enfant.emit("exit", 1);
  const photo = p.photographier();
  assert.equal(photo.etat, "arrete");
  assert.equal(photo.finMotif, "fin-code-1");
});
