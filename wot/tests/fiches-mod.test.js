const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { creerReleveur, lireRegistre, normaliserBilans, ecrireRegistre, registreEfface } = require("../bilans");
const {
  DELAI_STABILITE_MS,
  TOLERANCE_MS,
  construireFiche,
  debutDepuisInstant,
  dossierDesFiches,
  lireFiche,
  rapprocher,
  releverFiches,
} = require("../fiches-mod");
const { construireBilan } = require("../replay");
const { PSEUDONYME_TIERS, blocDebut, blocResultats, dossierTemporaire, fabriquer } = require("./fabrique-replay");

// Les fiches d'essai ont la forme que le mod ecrit (`mod/battle-report`,
// format 1). ⚠️ Cette forme n'a jamais ete produite par le vrai jeu.

/** Heure du poste, comme dans un replay : 9 decembre 2026, 20 h `minute`. */
function instantLocal(minute, seconde = 0) {
  return new Date(2026, 11, 9, 20, minute, seconde).getTime();
}

const MAINTENANT = instantLocal(59);
const ANCIEN = MAINTENANT - 60_000;

function ficheBrute({ minute = 1, seconde = 0, surcharge = {}, char = {}, commun = {} } = {}) {
  return {
    format: 1,
    mod: "fr.draftelyx.battle_report",
    version: "0.1.0",
    idBataille: "12345678901234567890",
    ecritLe: 1796937999,
    commun: { arenaTypeID: 19, arenaCreateTime: instantLocal(minute, seconde) / 1000, duration: 412, winnerTeam: 2, bonusType: 1, ...commun },
    carte: "38_mannerheim_line",
    quittee: true,
    chars: [
      {
        typeCompDescr: 7169, nom: "ussr:R45_IS-7", team: 1,
        damageDealt: 1200, kills: 1, spotted: 2, shots: 9, directHits: 7, piercings: 5,
        damageAssistedRadio: 300, damageAssistedTrack: 50, damageAssistedStun: 999,
        damageBlockedByArmor: 1250, damageReceived: 2250, xp: 317, credits: 15230,
        lifeTime: 96, deathReason: 0, mileage: 640, capturePoints: 0, droppedCapturePoints: 0,
        ...char,
      },
    ],
    equipes: [
      { team: 1, damageDealt: 1200, kills: 1, xp: 317, deathReason: 0 },
      { team: 1, damageDealt: 3000, kills: 2, xp: 900, deathReason: -1 },
      { team: 2, damageDealt: 2400, kills: 1, xp: 700, deathReason: -1 },
      { team: 2, damageDealt: 100, kills: 0, xp: 310, deathReason: 0 },
    ],
    ...surcharge,
  };
}

function poserFiche(dossier, nom, brut, modifie = ANCIEN) {
  fs.mkdirSync(dossier, { recursive: true });
  const chemin = path.join(dossier, nom);
  fs.writeFileSync(chemin, typeof brut === "string" ? brut : JSON.stringify(brut));
  fs.utimesSync(chemin, modifie / 1000, modifie / 1000);
  return chemin;
}

/** Bilan tire d'un faux replay commence a 20 h `minute`. */
function bilanDeReplay(minute, { complet = false, seconde = 0 } = {}) {
  const deux = (n) => String(n).padStart(2, "0");
  const debut = blocDebut({ dateTime: `09.12.2026 20:${deux(minute)}:${deux(seconde)}` });
  return construireBilan(complet ? [debut, blocResultats()] : [debut]);
}

// ---- lire une fiche -------------------------------------------------

test("une fiche du mod donne les memes chiffres qu'un replay, calcules par les memes regles", () => {
  const fiche = construireFiche(ficheBrute({ char: { originalXP: 317 } }));
  assert.equal(fiche.instant, instantLocal(1));
  assert.equal(fiche.carte, "38_mannerheim_line");
  // Le client ecrit « nation:char », le replay « nation-char ».
  assert.equal(fiche.char, "ussr-R45_IS-7");
  assert.equal(fiche.resultat, "defaite");
  assert.equal(fiche.dureeSecondes, 412);
  assert.equal(fiche.survie, false);
  assert.equal(fiche.chiffres.degatsBloques, 1250);
  assert.equal(fiche.chiffres.credits, 15230);
  assert.equal(fiche.chiffres.survieSecondes, 96);
  // Comme pour un replay : l'etourdissement n'entre pas dans l'assistance.
  assert.equal(fiche.chiffres.degatsAssistes, 350);
  assert.deepEqual(fiche.equipes, {
    alliee: { chars: 2, degats: 4200, destructions: 3, survivants: 1 },
    adverse: { chars: 2, degats: 2500, destructions: 1, survivants: 1 },
    rangAuxDegats: 2,
    rangALExperience: 2,
  });
});

test("le rang a l'experience d'une fiche ignore les bonus du joueur", () => {
  // Chiffres de la fiche reelle : 2885 affiches, 769 de base.
  const gonflee = construireFiche(ficheBrute({ char: { xp: 2885, originalXP: 317 } }));
  assert.equal(gonflee.chiffres.experience, 2885);
  assert.equal(gonflee.equipes.rangALExperience, 2);
  const sansBase = construireFiche(ficheBrute({ char: { originalXP: undefined } }));
  assert.equal(sansBase.equipes.rangALExperience, null);
});

test("un champ que le mod n'a pas pu lire reste inconnu, jamais zero", () => {
  const fiche = construireFiche(ficheBrute({ char: { credits: null, damageBlockedByArmor: undefined } }));
  assert.equal(fiche.chiffres.credits, null);
  assert.equal(fiche.chiffres.degatsBloques, null);
});

test("une fiche sans equipes exploitables garde ses chiffres", () => {
  for (const equipes of [null, [], "x", [{ team: 1 }], [{ team: 1 }, { team: 7 }], [{ team: 1 }, { team: 1 }]]) {
    const fiche = construireFiche(ficheBrute({ surcharge: { equipes } }));
    assert.equal(fiche.equipes, null);
    assert.equal(fiche.chiffres.degats, 1200);
  }
});

test("ce qui n'est pas une fiche du mod est refuse", () => {
  const refuses = [
    null, [], "texte", {},
    ficheBrute({ surcharge: { format: 2 } }),
    ficheBrute({ surcharge: { mod: "un.autre.mod" } }),
    ficheBrute({ surcharge: { commun: null } }),
    ficheBrute({ surcharge: { chars: [] } }),
    ficheBrute({ surcharge: { chars: "x" } }),
    ficheBrute({ surcharge: { chars: [null] } }),
    ficheBrute({ surcharge: { chars: Array.from({ length: 9 }, () => ({ nom: "ussr:R45_IS-7" })) } }),
    ficheBrute({ surcharge: { carte: null } }),
    ficheBrute({ surcharge: { carte: "../../<script>" } }),
    ficheBrute({ char: { nom: null } }),
    ficheBrute({ char: { nom: "x".repeat(500) } }),
    ficheBrute({ commun: { arenaCreateTime: "1796937960" } }),
    ficheBrute({ commun: { arenaCreateTime: 12 } }),
    ficheBrute({ commun: { arenaCreateTime: 1e15 } }),
    ficheBrute({ commun: { arenaCreateTime: 1796937960.5 } }),
  ];
  for (const brut of refuses) assert.equal(construireFiche(brut), null, JSON.stringify(brut)?.slice(0, 80));
});

test("rien d'autre que les champs prevus ne sort d'une fiche, meme trafiquee", () => {
  const brut = ficheBrute({
    surcharge: { joueurs: [{ name: PSEUDONYME_TIERS }], idBataille: "999" },
    char: { name: PSEUDONYME_TIERS, accountDBID: 501234567 },
  });
  brut.equipes[2].name = PSEUDONYME_TIERS;
  const texte = JSON.stringify(construireFiche(brut));
  for (const interdit of [PSEUDONYME_TIERS, "501234567", "accountDBID", "idBataille", "999", "typeCompDescr"]) {
    assert.ok(!texte.includes(interdit), interdit);
  }
  assert.deepEqual(Object.keys(construireFiche(brut)).sort(), [
    "carte", "char", "chiffres", "complement", "dureeSecondes", "equipes", "instant", "resultat", "survie",
  ]);
});

test("un fichier absent, abime ou trop gros est a retenter ; une forme inconnue est definitive", () => {
  const dossier = dossierTemporaire("dfx-fiches-");
  assert.deepEqual(lireFiche(path.join(dossier, "1.json")), { ok: false, raison: "illisible" });
  assert.deepEqual(lireFiche(poserFiche(dossier, "2.json", "{ pas du json")), { ok: false, raison: "illisible" });
  assert.deepEqual(lireFiche(poserFiche(dossier, "3.json", "x".repeat(300 * 1024))), { ok: false, raison: "illisible" });
  assert.deepEqual(lireFiche(poserFiche(dossier, "4.json", { format: 9 })), { ok: false, raison: "forme" });
  assert.equal(lireFiche(poserFiche(dossier, "5.json", ficheBrute())).ok, true);
});

test("le dossier des fiches est sous les preferences du jeu, jamais devine", () => {
  assert.equal(
    dossierDesFiches("C:\\Users\\x\\AppData\\Roaming"),
    path.join("C:\\Users\\x\\AppData\\Roaming", "Wargaming.net", "WorldOfTanks", "mods", "draftelyx", "battle-report")
  );
  for (const absent of [undefined, null, "", "relatif\\chemin", 12]) assert.equal(dossierDesFiches(absent), null);
});

// ---- rapprocher -----------------------------------------------------

test("une bataille quittee recoit les resultats du mod et garde l'identite de son replay", () => {
  const reduite = bilanDeReplay(1, { seconde: 40 });
  const [bilan] = rapprocher([reduite], [construireFiche(ficheBrute({ minute: 1 }))]);
  assert.equal(bilan.id, reduite.id);
  assert.equal(bilan.debut, reduite.debut);
  assert.equal(bilan.mode, "ctf");
  assert.equal(bilan.versionDuJeu, "2.4.2.1");
  assert.equal(bilan.complet, true);
  assert.equal(bilan.source, "mod");
  assert.equal(bilan.resultat, "defaite");
  assert.equal(bilan.chiffres.degatsBloques, 1250);
  assert.equal(bilan.equipes.alliee.chars, 2);
  // Et le tout passe le crible du registre sans rien perdre.
  assert.deepEqual(normaliserBilans([bilan]), [bilan]);
  assert.equal(reduite.complet, false, "la liste confiee n'est pas modifiee");
});

test("un replay complet n'est jamais modifie par une fiche du mod", () => {
  const complet = bilanDeReplay(1, { complet: true });
  const suivants = rapprocher([complet], [construireFiche(ficheBrute({ minute: 1 }))]);
  assert.deepEqual(suivants, [complet]);
  assert.equal(suivants[0].source, "replay");
  assert.equal(suivants[0].chiffres.degats, 5644);
});

test("sans replay, la fiche du mod donne un bilan a part, sans mode ni version", () => {
  const [bilan] = rapprocher([], [construireFiche(ficheBrute({ minute: 7, seconde: 5 }))]);
  assert.equal(bilan.source, "mod-seul");
  assert.equal(bilan.complet, true);
  assert.equal(bilan.debut, "2026-12-09T20:07:05");
  assert.match(bilan.id, /^[0-9a-f]{16}$/);
  assert.equal(bilan.mode, null);
  assert.equal(bilan.versionDuJeu, null);
  assert.equal(bilan.typeDeBataille, null);
  assert.equal(bilan.chiffres.credits, 15230);
  assert.deepEqual(normaliserBilans([bilan]), [bilan]);
});

test("la meme fiche relue ne cree jamais de doublon", () => {
  const fiche = construireFiche(ficheBrute({ minute: 7 }));
  const une = rapprocher([], [fiche]);
  assert.deepEqual(rapprocher(une, [fiche, fiche]), une);
  const quittee = rapprocher([bilanDeReplay(7)], [fiche]);
  assert.deepEqual(rapprocher(quittee, [fiche]), quittee);
});

test("un bilan du mod seul se fond dans le replay arrive apres lui", () => {
  const seul = rapprocher([], [construireFiche(ficheBrute({ minute: 7 }))]);
  // Le replay de la bataille quittee arrive ensuite.
  const reduite = bilanDeReplay(7, { seconde: 30 });
  const fondus = rapprocher([...seul, reduite], []);
  assert.equal(fondus.length, 1);
  assert.equal(fondus[0].id, reduite.id);
  assert.equal(fondus[0].source, "mod");
  assert.equal(fondus[0].chiffres.degatsBloques, 1250);
  // Ou bien un replay complet : il l'emporte, le bilan du mod disparait.
  const complet = bilanDeReplay(7, { complet: true });
  assert.deepEqual(rapprocher([...seul, complet], []), [complet]);
});

test("le rapprochement exige la meme carte, le meme char et une heure voisine", () => {
  const reduite = bilanDeReplay(10);
  const autres = [
    ficheBrute({ minute: 10, surcharge: { carte: "35_steppes" } }),
    ficheBrute({ minute: 10, char: { nom: "usa:A85_T110E3" } }),
    ficheBrute({ minute: 10 + TOLERANCE_MS / 60_000 + 1 }),
    ficheBrute({ minute: 10 - TOLERANCE_MS / 60_000 - 1 }),
  ];
  for (const brut of autres) {
    const suivants = rapprocher([reduite], [construireFiche(brut)]);
    assert.equal(suivants.length, 2);
    assert.equal(suivants.find((b) => b.id === reduite.id).complet, false);
  }
  // A la limite de la tolerance, de part et d'autre : c'est la meme bataille.
  for (const minute of [10 - TOLERANCE_MS / 60_000, 10 + TOLERANCE_MS / 60_000]) {
    assert.equal(rapprocher([reduite], [construireFiche(ficheBrute({ minute }))]).length, 1);
  }
});

test("entre deux replays voisins, la fiche va au plus proche", () => {
  const premiere = bilanDeReplay(10);
  const seconde = bilanDeReplay(13);
  const suivants = rapprocher([premiere, seconde], [construireFiche(ficheBrute({ minute: 12, seconde: 30 }))]);
  assert.equal(suivants.find((b) => b.id === premiere.id).complet, false);
  assert.equal(suivants.find((b) => b.id === seconde.id).source, "mod");
});

test("l'heure du poste fait l'aller et retour a la seconde", () => {
  assert.equal(debutDepuisInstant(instantLocal(7, 5)), "2026-12-09T20:07:05");
  assert.equal(debutDepuisInstant(new Date(2026, 0, 3, 4, 5, 6).getTime()), "2026-01-03T04:05:06");
});

// ---- releve du dossier ---------------------------------------------

test("un releve lit chaque fiche une fois, refroidie, et ignore le reste du dossier", () => {
  const dossier = dossierTemporaire("dfx-fiches-");
  poserFiche(dossier, "11.json", ficheBrute({ minute: 1 }));
  poserFiche(dossier, "12.json", ficheBrute({ minute: 2 }), MAINTENANT - DELAI_STABILITE_MS + 500);
  poserFiche(dossier, "13.json.tmp", ficheBrute({ minute: 3 }));
  poserFiche(dossier, "notes.json", ficheBrute({ minute: 4 }));
  poserFiche(dossier, "..json", ficheBrute({ minute: 5 }));
  fs.mkdirSync(path.join(dossier, "14.json"));

  const lues = [];
  const lire = (chemin) => (lues.push(path.basename(chemin)), lireFiche(chemin));
  const premier = releverFiches({ dossier, nomsVus: new Set(), maintenant: MAINTENANT, lire });
  assert.deepEqual(lues, ["11.json"]);
  assert.equal(premier.fiches.length, 1);
  assert.ok(premier.nomsVus.has("14.json"), "un dossier n'est pas reexamine");

  // Plus tard, la fiche chaude a refroidi ; la premiere n'est pas relue.
  const second = releverFiches({ dossier, nomsVus: premier.nomsVus, maintenant: MAINTENANT + 10_000, lire });
  assert.deepEqual(lues, ["11.json", "12.json"]);
  assert.equal(second.fiches.length, 1);
});

test("mod non installe : le dossier absent est le cas ordinaire", () => {
  const dossier = path.join(dossierTemporaire("dfx-fiches-"), "absent");
  assert.deepEqual(releverFiches({ dossier, nomsVus: new Set(["a"]), maintenant: MAINTENANT }), {
    fiches: [], nomsVus: new Set(["a"]), refus: 0, aRevoir: 0,
  });
  assert.equal(releverFiches({ dossier: null, nomsVus: new Set(), maintenant: MAINTENANT }).fiches.length, 0);
});

test("une fiche ecrite avant l'effacement n'est jamais lue", () => {
  const dossier = dossierTemporaire("dfx-fiches-");
  poserFiche(dossier, "11.json", ficheBrute({ minute: 1 }), ANCIEN - 5000);
  poserFiche(dossier, "12.json", ficheBrute({ minute: 2 }), ANCIEN);
  const releve = releverFiches({ dossier, nomsVus: new Set(), maintenant: MAINTENANT, depuis: ANCIEN - 1000 });
  assert.deepEqual(releve.fiches.map((f) => f.instant), [instantLocal(2)]);
  assert.ok(releve.nomsVus.has("11.json"));
});

test("une fiche abimee est retentee, une fiche de forme inconnue est laissee de cote", () => {
  const dossier = dossierTemporaire("dfx-fiches-");
  poserFiche(dossier, "11.json", "{ en cours d'ecr");
  poserFiche(dossier, "12.json", { format: 9 });
  const releve = releverFiches({ dossier, nomsVus: new Set(), maintenant: MAINTENANT });
  assert.equal(releve.aRevoir, 1);
  assert.equal(releve.refus, 1);
  assert.ok(!releve.nomsVus.has("11.json"));
  assert.ok(releve.nomsVus.has("12.json"));
});

// ---- le releveur de l'agent -----------------------------------------

function poserReplay(dossier, nom, minute, { complet = false, seconde = 0 } = {}) {
  const deux = (n) => String(n).padStart(2, "0");
  const debut = blocDebut({ dateTime: `09.12.2026 20:${deux(minute)}:${deux(seconde)}` });
  const chemin = fabriquer(dossier, { blocs: complet ? [debut, blocResultats()] : [debut], nom });
  fs.utimesSync(chemin, ANCIEN / 1000, ANCIEN / 1000);
}

function installer() {
  const racine = dossierTemporaire("dfx-releveur-");
  const replays = path.join(racine, "jeu", "replays");
  const mod = path.join(racine, "roaming", "battle-report");
  fs.mkdirSync(replays, { recursive: true });
  const chemin = path.join(racine, "wot-bilans.json");
  const lignes = [];
  const relever = creerReleveur({ chemin, journal: (ligne) => lignes.push(ligne), dossierDuMod: mod });
  return { racine, replays, mod, chemin, lignes, relever };
}

test("releveur : la bataille quittee est completee par la fiche du mod, sans doublon", () => {
  const { replays, mod, chemin, lignes, relever } = installer();
  poserReplay(replays, "a.wotreplay", 1, { seconde: 20 });
  assert.equal(relever(replays, MAINTENANT), true);
  assert.deepEqual(lireRegistre(chemin).bilans.map((b) => [b.complet, b.source]), [[false, "replay"]]);

  // La bataille finit ; le mod ecrit sa fiche.
  poserFiche(mod, "77.json", ficheBrute({ minute: 1 }));
  assert.equal(relever(replays, MAINTENANT + 1000), true);
  const { bilans } = lireRegistre(chemin);
  assert.equal(bilans.length, 1);
  assert.deepEqual([bilans[0].complet, bilans[0].source, bilans[0].chiffres.degatsBloques], [true, "mod", 1250]);
  assert.equal(lignes.at(-1), "bilans de bataille : 0 de plus, 1 completes, 1 gardes");

  // Rien ne bouge ensuite : ni reecriture, ni doublon.
  assert.equal(relever(replays, MAINTENANT + 2000), false);
});

test("releveur : apres un redemarrage, la fiche reduite relue ne fait pas reperdre les resultats", () => {
  const { replays, mod, chemin } = installer();
  poserReplay(replays, "a.wotreplay", 1);
  poserFiche(mod, "77.json", ficheBrute({ minute: 1 }));
  const premier = creerReleveur({ chemin, journal: () => {}, dossierDuMod: mod });
  assert.equal(premier(replays, MAINTENANT), true);
  const avant = lireRegistre(chemin);

  // La fiche du mod a disparu (le mod n'en garde que 200) : le replay,
  // lui, est relu par un agent neuf.
  fs.rmSync(path.join(mod, "77.json"));
  const second = creerReleveur({ chemin, journal: () => {}, dossierDuMod: mod });
  assert.equal(second(replays, MAINTENANT + 1000), false);
  assert.deepEqual(lireRegistre(chemin), avant);
});

test("releveur : la fiche arrivee avant le replay ne laisse pas deux bilans", () => {
  const { replays, mod, chemin, relever } = installer();
  poserFiche(mod, "77.json", ficheBrute({ minute: 1 }));
  assert.equal(relever(replays, MAINTENANT), true);
  assert.deepEqual(lireRegistre(chemin).bilans.map((b) => b.source), ["mod-seul"]);

  poserReplay(replays, "a.wotreplay", 1, { seconde: 20 });
  assert.equal(relever(replays, MAINTENANT + 1000), true);
  const { bilans } = lireRegistre(chemin);
  assert.deepEqual(bilans.map((b) => [b.source, b.debut, b.mode]), [["mod", "2026-12-09T20:01:20", "ctf"]]);
});

test("releveur : les fiches du mod sont lues meme sans jeu en cours", () => {
  const { mod, chemin, relever } = installer();
  poserFiche(mod, "77.json", ficheBrute({ minute: 1 }));
  assert.equal(relever(null, MAINTENANT), true);
  assert.equal(lireRegistre(chemin).bilans.length, 1);
  assert.equal(relever(null, MAINTENANT + 1000), false);
});

test("releveur : sans mod installe, rien ne change au comportement d'avant", () => {
  const { replays, chemin, lignes, relever } = installer();
  poserReplay(replays, "a.wotreplay", 1, { complet: true });
  poserReplay(replays, "b.wotreplay", 2);
  assert.equal(relever(replays, MAINTENANT), true);
  assert.deepEqual(lireRegistre(chemin).bilans.map((b) => [b.complet, b.source]), [[false, "replay"], [true, "replay"]]);
  assert.deepEqual(lignes, ["bilans de bataille : 2 de plus, 0 completes, 2 gardes"]);
  assert.equal(relever(replays, MAINTENANT + 1000), false);

  const sansDossier = creerReleveur({ chemin, journal: () => {} });
  assert.equal(sansDossier(null, MAINTENANT), false);
});

test("releveur : apres un effacement, les fiches deja ecrites ne reviennent pas", () => {
  const { mod, chemin, relever } = installer();
  poserFiche(mod, "77.json", ficheBrute({ minute: 1 }));
  assert.equal(relever(null, MAINTENANT), true);
  ecrireRegistre(chemin, registreEfface(MAINTENANT + 500));
  assert.equal(relever(null, MAINTENANT + 1000), false);
  assert.deepEqual(lireRegistre(chemin).bilans, []);
  // Un agent neuf non plus.
  const neuf = creerReleveur({ chemin, journal: () => {}, dossierDuMod: mod });
  assert.equal(neuf(null, MAINTENANT + 2000), false);
  assert.deepEqual(lireRegistre(chemin).bilans, []);
});

test("releveur : le journal ne porte ni chemin, ni nom de fichier, ni identifiant de bataille", () => {
  const { replays, mod, lignes, relever, racine } = installer();
  poserReplay(replays, "a.wotreplay", 1);
  poserFiche(mod, "77.json", ficheBrute({ minute: 1 }));
  poserFiche(mod, "78.json", { format: 9 });
  relever(replays, MAINTENANT);
  const texte = lignes.join("\n");
  assert.ok(texte.includes("fiches du mod inexploitables laissees de cote : 1"));
  for (const interdit of [racine, "77.json", "78.json", "12345678901234567890", "battle-report"]) {
    assert.ok(!texte.includes(interdit), interdit);
  }
});

test("un registre trafique ne peut pas se dire complete par le mod sans resultats", () => {
  const reduite = { ...bilanDeReplay(1), source: "mod" };
  assert.equal(normaliserBilans([reduite])[0].source, "replay");
  assert.equal(normaliserBilans([{ ...bilanDeReplay(1, { complet: true }), source: "autre" }])[0].source, "replay");
});
