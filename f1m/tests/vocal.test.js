const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { creerPiloteVocal, estLeProjet, lireJournal } = require("../vocal");

const muet = () => {};

/** Un faux projet Race Engineer : le module, la config, un journal. */
function fauxProjet() {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-vocal-"));
  fs.mkdirSync(path.join(dossier, "race_engineer"));
  fs.writeFileSync(path.join(dossier, "race_engineer", "__main__.py"), "");
  fs.writeFileSync(path.join(dossier, "config.toml"), "[audio]\n");
  fs.mkdirSync(path.join(dossier, "logs"));
  fs.writeFileSync(
    path.join(dossier, "logs", "session_20261227_120000.log"),
    "12:00:00.001 | SESSION | démarrage\n" +
      "12:00:05.123 | ASR     | « Charles, pousse » (prise 1.2s)\n" +
      "ligne qui n'est pas au format\n" +
      "12:00:05.200 | ACTION  | allure +1 voiture 1 → OK\n"
  );
  // Un journal plus ancien, pour vérifier que le plus récent gagne.
  fs.writeFileSync(path.join(dossier, "logs", "session_20261225_080000.log"), "08:00:00.000 | SESSION | vieux\n");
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

function pilote(dossierProjet, lancerProcessus) {
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-f1m-donnees-"));
  const p = creerPiloteVocal({ dossierDonnees: donnees, journal: muet, lancerProcessus });
  if (dossierProjet) assert.deepEqual(p.regler(dossierProjet), { ok: true });
  return p;
}

test("estLeProjet reconnaît le projet et refuse un dossier quelconque", () => {
  assert.equal(estLeProjet(fauxProjet()), true);
  assert.equal(estLeProjet(os.tmpdir()), false);
});

test("lireJournal lit le journal le plus récent, lignes parsées", () => {
  const lignes = lireJournal(fauxProjet());
  assert.equal(lignes.length, 3);
  assert.deepEqual(lignes[2], { heure: "12:00:05", type: "ACTION", texte: "allure +1 voiture 1 → OK" });
});

test("regler refuse un dossier qui n'est pas le projet", () => {
  const p = pilote(null);
  assert.deepEqual(p.regler(os.tmpdir()), { ok: false, motif: "projet-introuvable" });
  assert.equal(p.photographier().projet, "non-regle");
});

test("lancer démarre une seule instance et relaie la sortie", () => {
  const projet = fauxProjet();
  let enfant;
  const p = pilote(projet, () => {
    enfant = fauxEnfant();
    return enfant;
  });
  assert.equal(p.photographier().projet, "present");

  assert.deepEqual(p.lancer(), { ok: true });
  assert.deepEqual(p.lancer(), { ok: false, motif: "deja-lance" });
  enfant.stdout.emit("data", "Micro : [7] Casque @ 16000 Hz\nTélémétrie : connectée.\n");

  const photo = p.photographier();
  assert.equal(photo.etat, "lance");
  assert.equal(photo.nomProjet, path.basename(projet));
  assert.deepEqual(photo.sortie, ["Micro : [7] Casque @ 16000 Hz", "Télémétrie : connectée."]);
  assert.equal(photo.journal.length, 3); // le journal de session est relayé
});

test("arreter tue le processus ; une fin en erreur laisse un motif", () => {
  let enfant;
  const p = pilote(fauxProjet(), () => {
    enfant = fauxEnfant();
    return enfant;
  });
  p.lancer();
  assert.deepEqual(p.arreter(), { ok: true });
  assert.equal(enfant.tue, true);
  assert.equal(p.photographier().etat, "arrete");
  assert.deepEqual(p.arreter(), { ok: false, motif: "deja-arrete" });

  p.lancer();
  enfant.emit("exit", 1);
  const photo = p.photographier();
  assert.equal(photo.etat, "arrete");
  assert.equal(photo.finMotif, "fin-code-1");
});

test("python introuvable : motif clair, rien ne reste lancé", () => {
  const p = pilote(fauxProjet(), () => {
    throw new Error("ENOENT");
  });
  assert.deepEqual(p.lancer(), { ok: false, motif: "python-introuvable" });
  assert.equal(p.photographier().etat, "arrete");
});

test("lancer passe par le Python du .venv quand il existe", () => {
  const projet = fauxProjet();
  const venv = path.join(projet, ".venv", "Scripts");
  fs.mkdirSync(venv, { recursive: true });
  fs.writeFileSync(path.join(venv, "python.exe"), "");
  const commandes = [];
  const p = pilote(projet, (commande) => {
    commandes.push(commande);
    return fauxEnfant();
  });
  assert.deepEqual(p.lancer(), { ok: true });
  assert.equal(commandes[0], path.join(venv, "python.exe"));
});

// ---------------------------------------------------------------------
// Installation du projet embarqué
// ---------------------------------------------------------------------

const estTar = (commande) => commande === "tar" || commande.endsWith("tar.exe");

/** Un faux processus qui écrit `texte` puis finit avec `code`. */
function enfantQuiRepond(texte, code = 0) {
  const enfant = fauxEnfant();
  setImmediate(() => {
    if (texte) enfant.stdout.emit("data", texte);
    enfant.emit("exit", code);
  });
  return enfant;
}

/**
 * Faux lanceur : `tar` déplie réellement (bsdtar Windows), `--version`
 * répond selon `versions` (null = commande absente), le reste réussit.
 */
function lanceurInstallation(commandes, versions = { "py -3.12": "Python 3.12.10" }) {
  const { spawn } = require("node:child_process");
  return (commande, args, options) => {
    commandes.push([commande, ...args]);
    if (estTar(commande)) return spawn(commande, args, options);
    if (args.includes("--version")) {
      const cle = [commande, ...args.slice(0, -1)].join(" ");
      const version = versions[cle];
      if (!version) throw new Error("ENOENT");
      return enfantQuiRepond(version);
    }
    return enfantQuiRepond("");
  };
}

async function attendreInstallation(p) {
  for (let i = 0; i < 200; i++) {
    const photo = p.photographier();
    if (!photo.installation || photo.installation.etape === "echec") return photo;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("installation sans fin");
}

test("installer déplie le paquet embarqué, prépare le .venv et règle le chemin", async () => {
  const commandes = [];
  const p = pilote(null, lanceurInstallation(commandes));
  assert.equal(p.photographier().installable, true);

  assert.deepEqual(p.installer(), { ok: true });
  assert.deepEqual(p.installer(), { ok: false, motif: "installation-en-cours" });
  const photo = await attendreInstallation(p);

  assert.equal(photo.installation, null);
  assert.equal(photo.projet, "present");
  assert.equal(photo.nomProjet, "projet");
  // Le venv est créé par le Python retenu (py -3.12), pip dans le .venv.
  const venv = commandes.find((c) => c.includes("venv"));
  assert.deepEqual(venv.slice(0, 2), ["py", "-3.12"]);
  const pip = commandes.find((c) => c.join(" ").includes("requirements.txt"));
  assert.ok(pip[0].endsWith(path.join(".venv", "Scripts", "python.exe")));
});

test("installer sans Python : échec propre, réessai permis", async () => {
  const p = pilote(null, (commande, args, options) => {
    if (estTar(commande)) return require("node:child_process").spawn(commande, args, options);
    throw new Error("ENOENT"); // pas de python sur le poste
  });
  assert.deepEqual(p.installer(), { ok: true });
  const photo = await attendreInstallation(p);
  assert.deepEqual(photo.installation, { etape: "echec", motif: "python-introuvable" });
  assert.equal(p.installer().ok, true); // l'échec n'enferme pas
});

test("installer avec un Python trop récent seulement : motif python-version", async () => {
  const p = pilote(null, lanceurInstallation([], { python: "Python 3.15.0" }));
  assert.deepEqual(p.installer(), { ok: true });
  const photo = await attendreInstallation(p);
  assert.deepEqual(photo.installation, { etape: "echec", motif: "python-version" });
});
