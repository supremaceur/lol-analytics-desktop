const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { CODES_MOD } = require("../codes-mods");
const { creerInstalleur, empreinte } = require("../installeur-mods");
const { CODE_DU_MOTIF } = require("../journal-mods");
const { diagnostiquer } = require("../sante-mods");

// ⚠️ Tout se passe dans de FAUX dossiers d'installation, sous le dossier
// temporaire du systeme : aucun test ne touche un vrai jeu.

const BON = Buffer.from("PK res/scripts/client/gui/mods/mod_draftelyx_reticule.pyc original");
const SON = Buffer.from("PK res/audioww/sixthSense.mp3");
const NOM = "fr.draftelyx.reticules_0.1.0.wotmod";

function monde({ version = "2.4.2.1", ecrire } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-reparation-"));
  const racine = path.join(base, "World_of_Tanks_EU");
  const dossierPaquets = path.join(base, "paquets");
  const dossierDonnees = path.join(base, "donnees");
  for (const d of [path.join(racine, "mods", version), dossierPaquets, dossierDonnees]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(racine, "paths.xml"), `<root><Paths><Path>./mods/${version}</Path></Paths></root>`);
  const manifeste = [["reticules", "0.1.0", BON], ["sixieme_sens_son", "0.1.0", SON]].map(([id, v, contenu]) => {
    const fichier = `fr.draftelyx.${id}_${v}.wotmod`;
    fs.writeFileSync(path.join(dossierPaquets, fichier), contenu);
    return { id, version: v, fichier, sha256: empreinte(contenu), octets: contenu.length };
  });
  fs.writeFileSync(path.join(dossierPaquets, "manifeste.json"), JSON.stringify({ paquets: manifeste }));
  let horloge = Date.UTC(2026, 11, 11, 10, 0, 0);
  const installeur = creerInstalleur({ dossierPaquets, dossierDonnees, maintenant: () => (horloge += 1000), ...(ecrire ? { ecrire } : {}) });
  const installation = { racine, version, royaume: "EU" };
  const poser = (nom, contenu, dossier = version) => {
    fs.mkdirSync(path.join(racine, "mods", dossier), { recursive: true });
    fs.writeFileSync(path.join(racine, "mods", dossier, nom), contenu);
  };
  /** Tout le dossier `mods`, fichier par fichier, avec son contenu. */
  const etat = () =>
    fs
      .readdirSync(path.join(racine, "mods"), { recursive: true })
      .map(String)
      .sort()
      .flatMap((nom) => {
        const chemin = path.join(racine, "mods", nom);
        return fs.statSync(chemin).isFile() ? [[nom.replaceAll("\\", "/"), fs.readFileSync(chemin).toString()]] : [];
      });
  const pastille = () => diagnostiquer(installation, installeur.paquets()).mods.find((mod) => mod.id === "reticules");
  return { base, racine, installeur, installation, poser, etat, pastille, version };
}
const nettoyer = (m) => fs.rmSync(m.base, { recursive: true, force: true });

test("reparation volontaire : un paquet modifie redevient l'original, apres sauvegarde", () => {
  const m = monde();
  m.poser(NOM, "modifie par quelqu'un");
  m.poser("com.autre.mod_1.0.wotmod", "tiers");
  assert.equal(m.pastille().pastille, "rouge");
  const fait = m.installeur.reparer(m.installation, "reticules");
  assert.deepEqual(fait, { ok: true, version: "0.1.0", sauvegarde: fait.sauvegarde });
  assert.deepEqual(m.etat(), [
    ["2.4.2.1/com.autre.mod_1.0.wotmod", "tiers"],
    [`2.4.2.1/${NOM}`, BON.toString()],
  ]);
  // L'etat d'avant est garde, hors du jeu.
  const [sauvegarde] = m.installeur.sauvegardes();
  assert.equal(sauvegarde.id, fait.sauvegarde);
  assert.deepEqual(sauvegarde.mods.map((x) => [x.id, x.version]), [["reticules", "0.1.0"]]);
  assert.deepEqual([m.installeur.historique()[0].action, m.installeur.historique()[0].mod], ["reparer", "reticules"]);
  assert.notEqual(m.pastille().controles.find((c) => c.id === "integrite").etat, "rouge");
  nettoyer(m);
});

test("reparation : doublon et ancien dossier sont ramenes a un seul paquet, dans le dossier charge", () => {
  const m = monde({ version: "2.5.0.0" });
  m.poser("fr.draftelyx.reticules_0.0.9.wotmod", "vieux", "2.5.0.0");
  m.poser(NOM, BON, "2.4.2.1");
  m.poser("fr.draftelyx.sixieme_sens_son_0.1.0.wotmod", SON, "2.4.2.1");
  m.poser("aslain.son_1.0.wotmod", "tiers", "2.4.2.1");
  assert.equal(m.installeur.reparer(m.installation, "reticules").ok, true);
  assert.deepEqual(m.etat(), [
    ["2.4.2.1/aslain.son_1.0.wotmod", "tiers"],
    // Un AUTRE de nos mods n'est pas touche par la reparation de celui-ci.
    ["2.4.2.1/fr.draftelyx.sixieme_sens_son_0.1.0.wotmod", SON.toString()],
    [`2.5.0.0/${NOM}`, BON.toString()],
  ]);
  assert.deepEqual(m.pastille().codes, []);
  nettoyer(m);
});

test("reparer n'est pas installer : mod absent, mod inconnu, paquet embarque altere", () => {
  const m = monde();
  assert.deepEqual(m.installeur.reparer(m.installation, "reticules"), { ok: false, motif: "mod-absent" });
  assert.deepEqual(m.installeur.reparer(m.installation, "inconnu"), { ok: false, motif: "paquet-inconnu" });
  assert.deepEqual(m.installeur.reparer(m.installation, "../x"), { ok: false, motif: "paquet-inconnu" });
  m.poser(NOM, "modifie");
  fs.writeFileSync(path.join(m.base, "paquets", NOM), "altere");
  assert.deepEqual(m.installeur.reparer(m.installation, "reticules"), { ok: false, motif: "paquet-corrompu" });
  assert.deepEqual(m.etat(), [[`2.4.2.1/${NOM}`, "modifie"]]);
  assert.deepEqual(m.installeur.historique(), []);
  nettoyer(m);
});

test("reparation echouee : le disque refuse la pose, l'etat d'avant est intact", () => {
  let appels = 0;
  const m = monde({
    version: "2.5.0.0",
    ecrire: (chemin, contenu) => {
      appels += 1;
      if (appels === 1) throw Object.assign(new Error("verrou"), { code: "EBUSY" });
      fs.writeFileSync(chemin, contenu);
    },
  });
  m.poser("fr.draftelyx.reticules_0.0.9.wotmod", "vieux", "2.5.0.0");
  m.poser(NOM, "modifie", "2.4.2.1");
  m.poser("com.autre.mod_1.0.wotmod", "tiers", "2.5.0.0");
  const avant = m.etat();
  assert.deepEqual(m.installeur.reparer(m.installation, "reticules"), { ok: false, motif: "reparation-echouee" });
  assert.deepEqual(m.etat(), avant);
  // Un echec n'entre pas dans l'historique des reussites.
  assert.equal(m.installeur.historique().some((e) => e.action === "reparer"), false);
  assert.equal(CODE_DU_MOTIF["reparation-echouee"], CODES_MOD.REPARATION_ECHOUEE);
  nettoyer(m);
});

test("reparation echouee apres la pose : ce qui a ete retire est remis, fichier pour fichier", () => {
  // La pose reussit, puis la relecture trouve autre chose que l'original :
  // un disque qui ecrit de travers apres le renommage.
  let appels = 0;
  let racine = "";
  const m = monde({
    version: "2.5.0.0",
    ecrire: (chemin, contenu) => {
      appels += 1;
      fs.writeFileSync(chemin, contenu);
      if (appels === 1) {
        // Un intrus pose une troisieme version pendant la reparation.
        fs.writeFileSync(path.join(racine, "mods", "2.4.2.1", "fr.draftelyx.reticules_9.9.9.wotmod"), "intrus");
        fs.chmodSync(path.join(racine, "mods", "2.4.2.1", "fr.draftelyx.reticules_9.9.9.wotmod"), 0o444);
      }
    },
  });
  racine = m.racine;
  m.poser(NOM, "modifie", "2.4.2.1");
  m.poser("fr.draftelyx.reticules_0.0.9.wotmod", "vieux", "2.5.0.0");
  const avant = m.etat();
  const rendu = m.installeur.reparer(m.installation, "reticules");
  // Selon le systeme, le fichier en lecture seule bloque le retrait (echec,
  // etat d'avant remis) ou non (reparation reussie). Jamais d'etat batard.
  if (rendu.ok) {
    assert.deepEqual(m.etat(), [[`2.5.0.0/${NOM}`, BON.toString()]]);
  } else {
    assert.equal(rendu.motif, "reparation-echouee");
    assert.deepEqual(m.etat(), avant);
  }
  nettoyer(m);
});

test("restauration echouee : dit tel quel, et la sauvegarde garde l'etat du dossier charge", () => {
  const m = monde({
    ecrire: () => {
      throw Object.assign(new Error("disque plein"), { code: "ENOSPC" });
    },
  });
  m.poser(NOM, "modifie");
  m.poser("com.autre.mod_1.0.wotmod", "tiers");
  assert.deepEqual(m.installeur.reparer(m.installation, "reticules"), { ok: false, motif: "restauration-echouee" });
  assert.equal(CODE_DU_MOTIF["restauration-echouee"], CODES_MOD.RESTAURATION_ECHOUEE);
  // Le fichier d'un autre auteur n'a pas bouge, quoi qu'il arrive.
  assert.deepEqual(m.etat().filter(([nom]) => nom.includes("com.autre")), [["2.4.2.1/com.autre.mod_1.0.wotmod", "tiers"]]);
  // L'etat d'avant existe toujours : dans la sauvegarde automatique.
  const [sauvegarde] = m.installeur.sauvegardes();
  assert.equal(fs.readFileSync(path.join(m.base, "donnees", "wot-mods-sauvegardes", sauvegarde.id, NOM), "utf8"), "modifie");
  nettoyer(m);
});

test("aucun fichier etranger n'est supprime ni modifie par une reparation", () => {
  const m = monde();
  m.poser(NOM, "modifie");
  m.poser("com.autre.mod_1.0.wotmod", "tiers");
  m.poser("fr.draftelyx.notes.txt", "pas un paquet");
  m.poser("fr.draftelyx.reticules_0.1.0.wotmod.bak", "copie du joueur");
  m.poser("configs.json", "{}", "configs");
  const etrangers = () => m.etat().filter(([nom]) => nom !== `2.4.2.1/${NOM}`);
  const avant = etrangers();
  assert.equal(m.installeur.reparer(m.installation, "reticules").ok, true);
  assert.deepEqual(etrangers(), avant);
  nettoyer(m);
});

test("dossier de mods remplace par autre chose : refus, rien n'est ecrit", () => {
  const m = monde();
  m.poser(NOM, "modifie");
  fs.rmSync(path.join(m.racine, "mods"), { recursive: true });
  fs.writeFileSync(path.join(m.racine, "mods"), "pas un dossier");
  assert.deepEqual(m.installeur.reparer(m.installation, "reticules"), { ok: false, motif: "dossier-mods-absent" });
  nettoyer(m);
});
