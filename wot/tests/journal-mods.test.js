const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { CODES_MOD } = require("../codes-mods");
const { instantane } = require("../decisions");
const { ACTION_DU_CODE, CODE_DU_MOTIF, ENTREES_MAX, SILENCE_MS, creerJournalDesMods, nouvelIncident } = require("../journal-mods");
const { REGLAGES_PAR_DEFAUT } = require("../reglages");

function monde() {
  const dossierDonnees = fs.mkdtempSync(path.join(os.tmpdir(), "draftelyx-journal-"));
  const horloge = { t: Date.UTC(2026, 11, 11, 10, 0, 0) };
  const journal = creerJournalDesMods({ dossierDonnees, maintenant: () => horloge.t });
  return { dossierDonnees, horloge, journal, fichier: path.join(dossierDonnees, "wot-mods-journal.json") };
}
const nettoyer = (m) => fs.rmSync(m.dossierDonnees, { recursive: true, force: true });

const sante = (controles, { id = "reticules", version = "0.1.0" } = {}) => [{ dossier: "2.4.2.1", journal: null, mods: [{ id, version, pastille: "rouge", codes: [], controles }] }];
const ALTERE = { id: "integrite", etat: "rouge", motif: "differente", code: CODES_MOD.PAQUET_POSE_DIFFERENT };

test("nouvelIncident : la forme du site, lisible a l'oral", () => {
  for (let i = 0; i < 50; i += 1) assert.match(nouvelIncident(), /^INC-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(nouvelIncident(() => 0), "INC-AAAAAA");
});

test("chaque code emis a une action, chaque motif mene a un code connu", () => {
  const codes = Object.values(CODES_MOD);
  for (const code of codes) assert.match(ACTION_DU_CODE[code], /^[a-z-]{1,40}$/);
  for (const code of Object.values(CODE_DU_MOTIF)) assert.equal(codes.includes(code), true);
});

test("noterRefus : une entree complete, dix champs, et l'incident rendu", () => {
  const m = monde();
  const note = m.journal.noterRefus({ operation: "installer", motif: "jeu-en-cours", mod: "reticules" });
  assert.equal(note.code, CODES_MOD.JEU_EN_COURS);
  assert.deepEqual(m.journal.entrees(), [
    {
      quand: "2026-12-11T10:00:00.000Z",
      mod: "reticules",
      version: null,
      service: "installeur",
      operation: "installer",
      code: "DFX-MOD-007",
      incident: note.incident,
      diagnostic: "jeu-en-cours",
      action: "fermer-le-jeu",
      resultat: "refuse",
    },
  ]);
  nettoyer(m);
});

test("noterRefus : un refus ordinaire n'est pas une anomalie", () => {
  const m = monde();
  for (const motif of ["mod-absent", "rien-a-sauvegarder", "action-inconnue", "origine-refusee", "__proto__"]) {
    assert.equal(m.journal.noterRefus({ operation: "retirer", motif }), null);
  }
  assert.deepEqual(m.journal.entrees(), []);
  assert.equal(fs.existsSync(m.fichier), false);
  nettoyer(m);
});

test("constater : une anomalie du diagnostic est notee une fois, puis de nouveau apres un jour", () => {
  const m = monde();
  assert.equal(m.journal.constater(sante([ALTERE, { id: "presence", etat: "vert", motif: "dossier-courant", code: null }])), 1);
  assert.equal(m.journal.constater(sante([ALTERE])), 0);
  m.horloge.t += SILENCE_MS - 1000;
  assert.equal(m.journal.constater(sante([ALTERE])), 0);
  // Une autre version du mod, ou un autre mod : c'est une autre anomalie.
  assert.equal(m.journal.constater(sante([ALTERE], { version: "0.2.0" })), 1);
  assert.equal(m.journal.constater(sante([ALTERE], { id: "battle_report" })), 1);
  m.horloge.t += 2000;
  assert.equal(m.journal.constater(sante([ALTERE])), 1);
  const [derniere] = m.journal.entrees();
  assert.deepEqual(
    [derniere.service, derniere.operation, derniere.code, derniere.diagnostic, derniere.action, derniere.resultat],
    ["diagnostic", "integrite", "DFX-MOD-004", "differente", "reparer", "constate"],
  );
  assert.equal(m.journal.entrees().length, 4);
  nettoyer(m);
});

test("constater : rien a noter, rien d'ecrit ; des donnees abimees ne cassent rien", () => {
  const m = monde();
  assert.equal(m.journal.constater(sante([{ id: "presence", etat: "vert", motif: "dossier-courant", code: null }])), 0);
  assert.equal(m.journal.constater(null), 0);
  assert.equal(m.journal.constater([null, { mods: [null, { id: "x", version: "1.0.0", controles: [null, { code: "AUTRE-1", id: "a", motif: "b" }] }] }].filter(Boolean).map((s) => ({ ...s, mods: s.mods.filter(Boolean).map((mod) => ({ ...mod, controles: mod.controles.filter(Boolean) })) }))), 0);
  assert.equal(fs.existsSync(m.fichier), false);
  nettoyer(m);
});

test("le journal ne garde que des mots : ni chemin, ni texte libre", () => {
  const m = monde();
  m.journal.constater(sante([{ id: "chargement", etat: "rouge", motif: "C:\\Users\\kevin\\secret", code: CODES_MOD.ERREUR_AU_JOURNAL }]));
  m.journal.noterRefus({ operation: "C:\\Games\\x", motif: "erreur-disque", mod: "reticules" });
  assert.deepEqual(m.journal.entrees(), []);
  // Un fichier retouche a la main est repasse au crible a la lecture.
  fs.writeFileSync(
    m.fichier,
    JSON.stringify({
      entrees: [
        { quand: "2026-12-11T10:00:00.000Z", mod: "../x", version: "abc", service: "installeur", operation: "installer", code: "DFX-MOD-008", incident: "INC-ABCDEF", diagnostic: "erreur-disque", action: "reessayer", resultat: "refuse", chemin: "C:\\Games" },
        { quand: "hier", service: "installeur", operation: "installer", code: "DFX-MOD-008", incident: "INC-ABCDEF", diagnostic: "erreur-disque", action: "reessayer", resultat: "refuse" },
        { quand: "2026-12-11T10:00:00.000Z", service: "autre", operation: "installer", code: "DFX-MOD-008", incident: "INC-ABCDEF", diagnostic: "erreur-disque", action: "reessayer", resultat: "refuse" },
        { quand: "2026-12-11T10:00:00.000Z", service: "installeur", operation: "installer", code: "DFX-RIOT-001", incident: "INC-ABCDEF", diagnostic: "erreur-disque", action: "reessayer", resultat: "refuse" },
        "n'importe quoi",
      ],
    }),
  );
  const lues = m.journal.entrees();
  assert.equal(lues.length, 1);
  assert.deepEqual([lues[0].mod, lues[0].version, Object.keys(lues[0]).length], [null, null, 10]);
  assert.equal(/Games|kevin/.test(JSON.stringify(lues)), false);
  nettoyer(m);
});

test("le journal est borne, le plus recent en premier, et s'efface", () => {
  const m = monde();
  for (let i = 0; i < ENTREES_MAX + 5; i += 1) {
    m.horloge.t += 1000;
    m.journal.noterRefus({ operation: "installer", motif: "jeu-en-cours", mod: "reticules" });
  }
  const lues = m.journal.entrees();
  assert.equal(lues.length, ENTREES_MAX);
  assert.equal(lues[0].quand > lues[1].quand, true);
  m.journal.effacer();
  assert.deepEqual(m.journal.entrees(), []);
  nettoyer(m);
});

test("instantane : le journal des mods arrive a la page, borne a cinquante", () => {
  const base = { reglages: REGLAGES_PAR_DEFAUT, etatAgent: null, installations: [], sessions: [], demarrageWindows: false };
  assert.deepEqual(instantane(base).journalMods, []);
  const m = monde();
  for (let i = 0; i < 60; i += 1) m.journal.noterRefus({ operation: "installer", motif: "jeu-en-cours", mod: "reticules" });
  const photo = instantane({ ...base, journalMods: m.journal.entrees() });
  assert.equal(photo.journalMods.length, 50);
  assert.deepEqual(photo.journalMods[0], m.journal.entrees()[0]);
  nettoyer(m);
});
