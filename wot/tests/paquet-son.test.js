// Le paquet « Son du sixieme sens » : un son, aucun code. Rien ne touche au jeu.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { ID_MOD, VERSION, construire } = require("../../mod/sixieme-sens-son/construire");
const racine = path.join(__dirname, "..", "..");

test("le paquet du son ne contient que meta.xml et le son, sans compression", () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "dfx-son-"));
  try {
    const chemin = construire(dossier);
    assert.equal(path.basename(chemin), `${ID_MOD}_${VERSION}.wotmod`);
    const paquet = fs.readFileSync(chemin);
    const noms = [];
    // Repertoire central : une entree par signature 0x02014b50.
    for (let i = paquet.indexOf("PK\x01\x02", 0, "latin1"); i !== -1; i = paquet.indexOf("PK\x01\x02", i + 46, "latin1")) {
      assert.equal(paquet.readUInt16LE(i + 10), 0, "sans compression");
      noms.push(paquet.toString("utf8", i + 46, i + 46 + paquet.readUInt16LE(i + 28)));
    }
    assert.deepEqual(noms, ["meta.xml", "res/", "res/audioww/", "res/audioww/sixthSense.mp3"]);
    const son = fs.readFileSync(path.join(racine, "mod", "sixieme-sens-son", "source", "sixthSense.mp3"));
    assert.ok(paquet.includes(son), "le son est range tel quel");
    assert.ok(!/\.pyc?|\.swf|https?:/i.test(paquet.toString("latin1")), "ni code, ni adresse");
    // Meme source, meme paquet.
    assert.deepEqual(fs.readFileSync(construire(dossier)), paquet);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true });
  }
});

test("le paquet embarque dans l'application est celui que la source construit", () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "dfx-son-"));
  try {
    const empreinte = crypto.createHash("sha256").update(fs.readFileSync(construire(dossier))).digest("hex");
    const manifeste = JSON.parse(fs.readFileSync(path.join(racine, "wot", "paquets", "manifeste.json"), "utf8"));
    const embarque = manifeste.paquets.find((p) => p.id === "sixieme_sens_son");
    assert.equal(embarque?.version, VERSION);
    assert.equal(embarque?.sha256, empreinte);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true });
  }
});