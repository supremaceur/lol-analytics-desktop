const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { SAUVEGARDES_MAX, creerInstalleur, empreinte } = require("../installeur-mods");
const { releverMods } = require("../mods");

// ⚠️ Tout se passe dans de FAUX dossiers d'installation, sous le dossier
// temporaire du systeme : aucun test ne touche un vrai jeu.

const V1 = Buffer.from("paquet battle report 0.2.0");
const SON = Buffer.from("paquet son 1.0.0");

function monde({ version = "2.4.2.1", paquets = [["battle_report", "0.2.0", V1], ["sixieme_sens_son", "1.0.0", SON]] } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-mods-"));
  const racine = path.join(base, "World_of_Tanks_EU");
  const dossierPaquets = path.join(base, "paquets");
  const dossierDonnees = path.join(base, "donnees");
  for (const d of [path.join(racine, "mods", version), dossierPaquets, dossierDonnees]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(racine, "paths.xml"), `<root><Paths><Path>./mods/${version}</Path></Paths></root>`);
  const manifeste = paquets.map(([id, v, contenu]) => {
    const fichier = `fr.draftelyx.${id}_${v}.wotmod`;
    fs.writeFileSync(path.join(dossierPaquets, fichier), contenu);
    return { id, version: v, fichier, sha256: empreinte(contenu), octets: contenu.length };
  });
  fs.writeFileSync(path.join(dossierPaquets, "manifeste.json"), JSON.stringify({ paquets: manifeste }));
  let horloge = Date.UTC(2026, 11, 11, 10, 0, 0);
  const installeur = creerInstalleur({ dossierPaquets, dossierDonnees, maintenant: () => (horloge += 1000) });
  const installation = { racine, version, royaume: "EU" };
  const mods = (v = version) => fs.readdirSync(path.join(racine, "mods", v)).sort();
  return { base, racine, dossierPaquets, dossierDonnees, installeur, installation, mods, version };
}
const nettoyer = (m) => fs.rmSync(m.base, { recursive: true, force: true });

test("installer pose le paquet dans le dossier charge, et le releve le voit", () => {
  const m = monde();
  assert.deepEqual(m.installeur.installer(m.installation, "battle_report"), { ok: true, version: "0.2.0" });
  assert.deepEqual(m.mods(), ["fr.draftelyx.battle_report_0.2.0.wotmod"]);
  assert.deepEqual(fs.readFileSync(path.join(m.racine, "mods", m.version, m.mods()[0])), V1);
  assert.deepEqual(releverMods(m.installation).draftelyx, [{ id: "battle_report", version: "0.2.0", courant: true, octets: V1.length }]);
  assert.equal(m.installeur.historique()[0].action, "installer");
  nettoyer(m);
});

test("installer remplace une autre version du meme mod et ne touche a rien d'autre", () => {
  const m = monde();
  const dossier = path.join(m.racine, "mods", m.version);
  fs.writeFileSync(path.join(dossier, "fr.draftelyx.battle_report_0.1.1.wotmod"), "ancien");
  fs.writeFileSync(path.join(dossier, "com.autre.mod_1.0.wotmod"), "tiers");
  fs.writeFileSync(path.join(dossier, "fr.draftelyx.notes.txt"), "pas un paquet");
  assert.equal(m.installeur.installer(m.installation, "battle_report").ok, true);
  assert.deepEqual(m.mods(), ["com.autre.mod_1.0.wotmod", "fr.draftelyx.battle_report_0.2.0.wotmod", "fr.draftelyx.notes.txt"]);
  // L'etat d'avant est garde : une sauvegarde automatique porte la 0.1.1.
  const [sauvegarde] = m.installeur.sauvegardes();
  assert.equal(sauvegarde.automatique, true);
  assert.deepEqual(sauvegarde.mods.map((x) => [x.id, x.version]), [["battle_report", "0.1.1"]]);
  nettoyer(m);
});

test("apres une mise a jour du jeu, installer remet le mod dans le nouveau dossier et vide l'ancien", () => {
  const m = monde();
  m.installeur.installer(m.installation, "battle_report");
  fs.mkdirSync(path.join(m.racine, "mods", "2.5.0.0"));
  fs.writeFileSync(path.join(m.racine, "paths.xml"), "<root><Paths><Path>./mods/2.5.0.0</Path></Paths></root>");
  const apres = { ...m.installation, version: "2.5.0.0" };
  assert.equal(releverMods(apres).draftelyx[0].courant, false);
  assert.equal(m.installeur.installer(apres, "battle_report").ok, true);
  assert.deepEqual(m.mods("2.4.2.1"), []);
  assert.deepEqual(m.mods("2.5.0.0"), ["fr.draftelyx.battle_report_0.2.0.wotmod"]);
  nettoyer(m);
});

test("un paquet dont l'empreinte ne correspond pas au manifeste n'est jamais pose", () => {
  const m = monde();
  fs.writeFileSync(path.join(m.dossierPaquets, "fr.draftelyx.battle_report_0.2.0.wotmod"), "altere");
  assert.deepEqual(m.installeur.installer(m.installation, "battle_report"), { ok: false, motif: "paquet-corrompu" });
  assert.deepEqual(m.mods(), []);
  assert.deepEqual(m.installeur.installer(m.installation, "inconnu"), { ok: false, motif: "paquet-inconnu" });
  assert.deepEqual(m.installeur.installer(m.installation, "../../x"), { ok: false, motif: "paquet-inconnu" });
  nettoyer(m);
});

test("un manifeste qui nomme un autre fichier que le notre est ignore", () => {
  const m = monde();
  fs.writeFileSync(
    path.join(m.dossierPaquets, "manifeste.json"),
    JSON.stringify({ paquets: [{ id: "battle_report", version: "0.2.0", fichier: "..\\..\\WorldOfTanks.exe", sha256: empreinte(V1), octets: V1.length }] }),
  );
  assert.deepEqual(m.installeur.paquets(), []);
  nettoyer(m);
});

test("sans dossier mods, ou sans dossier charge reconnu, rien n'est ecrit", () => {
  const m = monde();
  fs.writeFileSync(path.join(m.racine, "paths.xml"), "<root/>");
  const inconnue = { ...m.installation, version: "9.9.9" };
  assert.deepEqual(m.installeur.installer(inconnue, "battle_report"), { ok: false, motif: "dossier-inconnu" });
  fs.rmSync(path.join(m.racine, "mods"), { recursive: true });
  assert.deepEqual(m.installeur.installer(m.installation, "battle_report"), { ok: false, motif: "dossier-mods-absent" });
  assert.deepEqual(m.installeur.installer({ racine: "relatif" }, "battle_report"), { ok: false, motif: "aucune-installation" });
  assert.equal(fs.existsSync(path.join(m.racine, "mods")), false);
  nettoyer(m);
});

test("retirer enleve notre mod de tous les dossiers de version, et lui seul", () => {
  const m = monde();
  m.installeur.installer(m.installation, "battle_report");
  m.installeur.installer(m.installation, "sixieme_sens_son");
  fs.mkdirSync(path.join(m.racine, "mods", "2.4.1.0"));
  fs.writeFileSync(path.join(m.racine, "mods", "2.4.1.0", "fr.draftelyx.battle_report_0.1.0.wotmod"), "vieux");
  fs.writeFileSync(path.join(m.racine, "mods", m.version, "tiers.wotmod"), "tiers");
  assert.deepEqual(m.installeur.retirer(m.installation, "battle_report"), { ok: true });
  assert.deepEqual(m.mods(), ["fr.draftelyx.sixieme_sens_son_1.0.0.wotmod", "tiers.wotmod"]);
  assert.deepEqual(m.mods("2.4.1.0"), []);
  assert.deepEqual(m.installeur.retirer(m.installation, "battle_report"), { ok: false, motif: "mod-absent" });
  nettoyer(m);
});

test("sauvegarder puis restaurer rend l'etat d'avant", () => {
  const m = monde();
  m.installeur.installer(m.installation, "battle_report");
  const { sauvegarde } = m.installeur.sauvegarder(m.installation);
  assert.match(sauvegarde, /^\d{8}-\d{6}$/);
  m.installeur.installer(m.installation, "sixieme_sens_son");
  m.installeur.retirer(m.installation, "battle_report");
  assert.deepEqual(m.mods(), ["fr.draftelyx.sixieme_sens_son_1.0.0.wotmod"]);
  assert.deepEqual(m.installeur.restaurer(m.installation, sauvegarde), { ok: true });
  assert.deepEqual(m.mods(), ["fr.draftelyx.battle_report_0.2.0.wotmod"]);
  nettoyer(m);
});

test("une sauvegarde alteree ou inconnue n'est pas restauree, et l'etat present reste", () => {
  const m = monde();
  m.installeur.installer(m.installation, "battle_report");
  const { sauvegarde } = m.installeur.sauvegarder(m.installation);
  fs.writeFileSync(path.join(m.dossierDonnees, "wot-mods-sauvegardes", sauvegarde, "fr.draftelyx.battle_report_0.2.0.wotmod"), "altere");
  assert.deepEqual(m.installeur.restaurer(m.installation, sauvegarde), { ok: false, motif: "sauvegarde-corrompue" });
  assert.deepEqual(m.installeur.restaurer(m.installation, "..\\..\\x"), { ok: false, motif: "sauvegarde-inconnue" });
  assert.deepEqual(m.installeur.restaurer(m.installation, "20200101-000000"), { ok: false, motif: "sauvegarde-inconnue" });
  assert.deepEqual(m.mods(), ["fr.draftelyx.battle_report_0.2.0.wotmod"]);
  nettoyer(m);
});

test("reinitialiser retire tous nos mods, garde ceux des autres, et laisse une sauvegarde", () => {
  const m = monde();
  m.installeur.installer(m.installation, "battle_report");
  m.installeur.installer(m.installation, "sixieme_sens_son");
  fs.writeFileSync(path.join(m.racine, "mods", m.version, "tiers.wotmod"), "tiers");
  assert.deepEqual(m.installeur.reinitialiser(m.installation), { ok: true, retires: 2 });
  assert.deepEqual(m.mods(), ["tiers.wotmod"]);
  const derniere = m.installeur.sauvegardes()[0];
  assert.equal(derniere.mods.length, 2);
  assert.deepEqual(m.installeur.restaurer(m.installation, derniere.id), { ok: true });
  assert.equal(m.mods().length, 3);
  nettoyer(m);
});

test("rien a sauvegarder quand aucun de nos mods n'est pose", () => {
  const m = monde();
  assert.deepEqual(m.installeur.sauvegarder(m.installation), { ok: false, motif: "rien-a-sauvegarder" });
  nettoyer(m);
});

test("les sauvegardes sont plafonnees, les plus anciennes partent", () => {
  const m = monde();
  m.installeur.installer(m.installation, "battle_report");
  for (let i = 0; i < SAUVEGARDES_MAX + 3; i += 1) assert.equal(m.installeur.sauvegarder(m.installation).ok, true);
  assert.equal(m.installeur.sauvegardes().length, SAUVEGARDES_MAX);
  nettoyer(m);
});

test("le resume envoye a la page ne porte ni chemin ni empreinte", () => {
  const m = monde();
  m.installeur.installer(m.installation, "battle_report");
  m.installeur.sauvegarder(m.installation);
  const resume = m.installeur.resume();
  assert.deepEqual(resume.paquets, [
    { id: "battle_report", version: "0.2.0", octets: V1.length },
    { id: "sixieme_sens_son", version: "1.0.0", octets: SON.length },
  ]);
  assert.equal(resume.sauvegardes.length, 1);
  assert.equal(resume.historique[0].action, "sauvegarder");
  const texte = JSON.stringify(resume);
  assert.ok(!texte.includes(m.base) && !texte.includes("sha256") && !texte.includes(empreinte(V1)));
  nettoyer(m);
});

test("un lien a la place du dossier des mods n'est pas suivi", (t) => {
  const m = monde();
  const ailleurs = path.join(m.base, "ailleurs");
  fs.mkdirSync(path.join(ailleurs, m.version), { recursive: true });
  fs.rmSync(path.join(m.racine, "mods"), { recursive: true });
  try {
    fs.symlinkSync(ailleurs, path.join(m.racine, "mods"), "junction");
  } catch {
    nettoyer(m);
    return t.skip("liens indisponibles sur ce poste");
  }
  assert.deepEqual(m.installeur.installer(m.installation, "battle_report"), { ok: false, motif: "dossier-mods-absent" });
  assert.deepEqual(fs.readdirSync(path.join(ailleurs, m.version)), []);
  nettoyer(m);
});
