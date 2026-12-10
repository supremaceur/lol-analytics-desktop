const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  BILANS_MAX,
  DELAI_APRES_ECHEC_MS,
  DELAI_STABILITE_MS,
  LECTURES_ILLISIBLES_MAX,
  creerReleveur,
  dossierDesReplays,
  ecrireRegistre,
  importerBilans,
  lireRegistre,
  normaliserBilans,
  registreEfface,
  releverBilans,
} = require("../bilans");
const { construireBilan, lireBilan } = require("../replay");
const { PSEUDONYME_TIERS, blocDebut, blocResultats, dossierTemporaire, fabriquer } = require("./fabrique-replay");

const MAINTENANT = Date.parse("2026-12-10T08:00:00Z");
const ANCIEN = MAINTENANT - 60_000;

/** Pose un faux replay date dans `dossier`, ecrit pour la derniere fois a `modifie`. */
function poser(dossier, nom, { minute = 0, complet = true, modifie = ANCIEN, signature } = {}) {
  const debut = blocDebut({ dateTime: `09.12.2026 20:${String(minute).padStart(2, "0")}:00` });
  const blocs = complet ? [debut, blocResultats()] : [debut];
  const chemin = fabriquer(dossier, { blocs, nom, ...(signature === undefined ? {} : { signature }) });
  fs.utimesSync(chemin, modifie / 1000, modifie / 1000);
  return chemin;
}

function relever(dossier, precedent = {}, options = {}) {
  return releverBilans({
    dossier,
    bilans: precedent.bilans ?? [],
    nomsVus: precedent.nomsVus ?? new Set(),
    maintenant: MAINTENANT,
    ...options,
  });
}

// ---- releve du dossier ---------------------------------------------

test("un releve lit les replays termines, du plus recent au plus ancien", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  poser(dossier, "20261209_2005_b.wotreplay", { minute: 5, complet: false });

  const releve = relever(dossier);

  assert.equal(releve.nouveaux, 2);
  assert.equal(releve.refus, 0);
  assert.deepEqual(releve.bilans.map((b) => b.debut), ["2026-12-09T20:05:00", "2026-12-09T20:01:00"]);
  assert.deepEqual(releve.bilans.map((b) => b.complet), [false, true]);
  assert.equal(releve.nomsVus.size, 2);
});

test("le fichier temporaire du jeu et tout ce qui n'est pas un replay sont laisses de cote", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "temp.wotreplay", { minute: 1 });
  poser(dossier, "TEMP.WOTREPLAY.bak", { minute: 2 });
  fs.writeFileSync(path.join(dossier, "notes.txt"), "rien");
  fs.mkdirSync(path.join(dossier, "20261209_2003_dossier.wotreplay"));
  let lectures = 0;

  const releve = relever(dossier, {}, { lire: (chemin) => ((lectures += 1), lireBilan(chemin)) });

  assert.equal(lectures, 0);
  assert.deepEqual(releve.bilans, []);
});

test("un fichier encore chaud attend le releve suivant", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  const nom = "20261209_2001_a.wotreplay";
  poser(dossier, nom, { minute: 1, modifie: MAINTENANT - DELAI_STABILITE_MS + 500 });

  const premier = relever(dossier);
  assert.equal(premier.nouveaux, 0);
  assert.equal(premier.nomsVus.has(nom), false);

  const second = relever(dossier, premier, { maintenant: MAINTENANT + DELAI_STABILITE_MS });
  assert.equal(second.nouveaux, 1);
});

test("un fichier deja vu n'est jamais relu", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  const premier = relever(dossier);
  poser(dossier, "20261209_2002_b.wotreplay", { minute: 2 });
  const lus = [];

  const second = relever(dossier, premier, { lire: (chemin) => (lus.push(path.basename(chemin)), lireBilan(chemin)) });

  assert.deepEqual(lus, ["20261209_2002_b.wotreplay"]);
  assert.equal(second.nouveaux, 1);
  assert.equal(second.bilans.length, 2);
});

test("un releve ne modifie ni la liste ni l'ensemble qu'on lui confie", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  const bilans = Object.freeze([]);
  const nomsVus = new Set();

  const releve = relever(dossier, { bilans, nomsVus });

  assert.equal(nomsVus.size, 0);
  assert.notEqual(releve.nomsVus, nomsVus);
  assert.equal(releve.bilans.length, 1);
});

test("un dossier tres rempli : seuls les plus recents sont lus, tous sont marques vus", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  const total = BILANS_MAX + 5;
  for (let i = 0; i < total; i += 1) {
    const nom = `20261209_${String(i).padStart(4, "0")}_x.wotreplay`;
    poser(dossier, nom, { minute: i % 60, complet: false, modifie: ANCIEN - (total - i) * 1000 });
  }
  let lectures = 0;

  const releve = relever(dossier, {}, { lire: (chemin) => ((lectures += 1), lireBilan(chemin)) });

  assert.equal(lectures, BILANS_MAX);
  assert.equal(releve.nomsVus.size, total);
  assert.ok(releve.bilans.length <= BILANS_MAX);
  // Le plus ancien (i = 0) n'a pas ete lu ; le plus recent l'a ete.
  assert.equal(relever(dossier, releve, { lire: () => assert.fail("relu") }).nouveaux, 0);
});

test("un fichier date qui n'est pas un replay est compte comme refuse, une fois", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_faux.wotreplay", { minute: 1, signature: 0xb });

  const premier = relever(dossier);
  assert.equal(premier.refus, 1);
  assert.equal(premier.nouveaux, 0);
  assert.equal(relever(dossier, premier).refus, 0);
});

test("la meme bataille sous deux noms ne donne qu'un bilan", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  poser(dossier, "copie.wotreplay", { minute: 1 });

  const releve = relever(dossier);

  assert.equal(releve.bilans.length, 1);
  assert.equal(releve.nouveaux, 1);
});

test("un dossier absent ou illisible ne change rien et ne jette pas", () => {
  const precedent = { bilans: [construireBilan([blocDebut()])], nomsVus: new Set(["x.wotreplay"]) };
  for (const dossier of [path.join(dossierTemporaire("dfx-bilans-"), "absent"), null, "relatif/replays"]) {
    const releve = relever(dossier, precedent);
    assert.equal(releve.nouveaux, 0);
    assert.equal(releve.bilans.length, 1);
    assert.equal(releve.nomsVus.size, 1);
  }
});

test("un refus passager est retente, un refus de forme ne l'est pas", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_verrouille.wotreplay", { minute: 1 });
  poser(dossier, "20261209_2002_faux.wotreplay", { minute: 2, signature: 0xb });
  let verrouille = true;
  const lire = (chemin) => (verrouille && chemin.includes("verrouille") ? { ok: false, raison: "illisible" } : lireBilan(chemin));

  const premier = relever(dossier, {}, { lire });
  assert.deepEqual([premier.nouveaux, premier.refus, premier.aRevoir], [0, 1, 1]);
  assert.deepEqual([...premier.nomsVus], ["20261209_2002_faux.wotreplay"]);

  verrouille = false;
  const second = relever(dossier, premier, { lire });
  assert.deepEqual([second.nouveaux, second.refus, second.aRevoir], [1, 0, 0]);
});

test("un replay ecrit « dans le futur » est lu quand meme, et une seule fois", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_futur.wotreplay", { minute: 1, modifie: MAINTENANT + 3_600_000 });
  const premier = relever(dossier);
  assert.equal(premier.nouveaux, 1);
  assert.equal(premier.nomsVus.size, 1);
});

// ---- le releveur de l'agent -----------------------------------------

function releveur(options = {}) {
  const base = dossierTemporaire("dfx-releveur-");
  const chemin = path.join(base, "donnees", "wot-bilans.json");
  const lignes = [];
  const relever = creerReleveur({ chemin, journal: (ligne) => lignes.push(ligne), ...options });
  return { base, chemin, lignes, relever };
}

test("le releveur ecrit le registre quand un bilan arrive, et seulement alors", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  const { chemin, lignes, relever: passer } = releveur();
  assert.equal(passer(dossier, MAINTENANT), false);
  assert.equal(fs.existsSync(chemin), false);

  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  assert.equal(passer(dossier, MAINTENANT), true);
  assert.equal(lireRegistre(chemin).bilans.length, 1);
  assert.equal(passer(dossier, MAINTENANT), false);
  assert.equal(passer(null, MAINTENANT), false);
  assert.equal(lignes.length, 1);
  assert.doesNotMatch(lignes.join(" "), /wotreplay|dfx-|[A-Za-z]:\\/, "ni nom de fichier ni chemin au journal");
});

test("un autre dossier de replays repart de zero, sans perdre les bilans gardes", () => {
  const premier = dossierTemporaire("dfx-bilans-");
  const second = dossierTemporaire("dfx-bilans-");
  poser(premier, "20261209_2001_a.wotreplay", { minute: 1 });
  poser(second, "20261209_2001_a.wotreplay", { minute: 30 });
  const { chemin, relever: passer } = releveur();

  assert.equal(passer(premier, MAINTENANT), true);
  // Meme nom de fichier, autre installation : il doit etre lu.
  assert.equal(passer(second, MAINTENANT), true);
  assert.equal(lireRegistre(chemin).bilans.length, 2);
});

test("un registre illisible n'est pas ecrase : le releveur patiente, puis repart a neuf", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  const { chemin, lignes, relever: passer } = releveur();
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  fs.writeFileSync(chemin, "{ ecriture coupee");

  for (let i = 1; i < LECTURES_ILLISIBLES_MAX; i += 1) {
    assert.equal(passer(dossier, MAINTENANT), false, `passage ${i}`);
  }
  assert.equal(fs.readFileSync(chemin, "utf8"), "{ ecriture coupee");

  assert.equal(passer(dossier, MAINTENANT), true);
  assert.equal(lireRegistre(chemin).bilans.length, 1);
  assert.equal(lignes.filter((l) => /illisible/.test(l)).length, 1);
});

test("un registre redevenu lisible avant la limite garde ses bilans et son effacement", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  const { chemin, relever: passer } = releveur();
  const garde = { depuis: ANCIEN - 3_600_000, bilans: [construireBilan([blocDebut({ dateTime: "01.12.2026 10:00:00" })])] };
  ecrireRegistre(chemin, garde);
  const bon = fs.readFileSync(chemin, "utf8");

  fs.writeFileSync(chemin, "illisible un instant");
  assert.equal(passer(dossier, MAINTENANT), false);
  fs.writeFileSync(chemin, bon);
  assert.equal(passer(dossier, MAINTENANT), true);

  const registre = lireRegistre(chemin);
  assert.equal(registre.depuis, garde.depuis);
  assert.equal(registre.bilans.length, 2);
});

test("un effacement survenu pendant la lecture n'est pas recouvert", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_avant.wotreplay", { minute: 1, modifie: ANCIEN - 10_000 });
  let chemin = null;
  const lire = (fichier) => {
    // Le joueur efface pendant que l'agent lit.
    ecrireRegistre(chemin, registreEfface(ANCIEN));
    return lireBilan(fichier);
  };
  const outil = releveur({ lire });
  chemin = outil.chemin;

  assert.equal(outil.relever(dossier, MAINTENANT), false);
  assert.deepEqual(lireRegistre(chemin), { depuis: ANCIEN, bilans: [] });
  // Au passage suivant, la bataille d'avant l'effacement ne revient pas.
  assert.equal(outil.relever(dossier, MAINTENANT), false);
  assert.deepEqual(lireRegistre(chemin).bilans, []);
});

test("une ecriture impossible ne fait pas relire les replays a chaque passage", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  let lectures = 0;
  const outil = releveur({ lire: (fichier) => ((lectures += 1), lireBilan(fichier)) });
  // Un fichier a la place du dossier de donnees : l'ecriture echoue.
  fs.writeFileSync(path.dirname(outil.chemin), "pas un dossier");

  assert.equal(outil.relever(dossier, MAINTENANT), false);
  assert.equal(outil.relever(dossier, MAINTENANT + 5000), false);
  assert.equal(lectures, 1);
  assert.equal(outil.lignes.length, 1);
  assert.doesNotMatch(outil.lignes[0], /dfx-|[A-Za-z]:\\/, "pas de chemin au journal");

  // Le dossier revient : apres le delai, le bilan n'est pas perdu.
  fs.rmSync(path.dirname(outil.chemin));
  assert.equal(outil.relever(dossier, MAINTENANT + DELAI_APRES_ECHEC_MS), true);
  assert.equal(lireRegistre(outil.chemin).bilans.length, 1);
});

// ---- ou chercher ----------------------------------------------------

test("le dossier des replays est celui de l'installation verifiee du jeu en cours", () => {
  const racine = path.join(dossierTemporaire("dfx-bilans-"), "World_of_Tanks_EU");
  const reference = { racine, verifie: true };
  assert.equal(dossierDesReplays({ phase: "present", reference }, []), path.join(racine, "replays"));
  // A la fermeture, l'etat est deja « absent » : l'evenement porte la reference.
  assert.equal(
    dossierDesReplays({ phase: "absent", reference: null }, [{ type: "jeu-ferme", reference }]),
    path.join(racine, "replays"),
  );
});

test("sans installation verifiee, on ne cherche nulle part", () => {
  assert.equal(dossierDesReplays({ phase: "absent", reference: null }, []), null);
  assert.equal(dossierDesReplays({ phase: "present", reference: { racine: null, verifie: false } }, []), null);
  assert.equal(dossierDesReplays({ phase: "present", reference: { racine: "C:\\Jeu", verifie: false } }, []), null);
  assert.equal(dossierDesReplays({ phase: "present", reference: { racine: "relatif", verifie: true } }, []), null);
  assert.equal(dossierDesReplays({ phase: "absent", reference: null }, [{ type: "jeu-detecte" }]), null);
});

// ---- fichier des bilans --------------------------------------------

test("un fichier de bilans abime ou trafique est nettoye a la lecture", () => {
  const bon = construireBilan([blocDebut(), blocResultats()]);
  const propres = normaliserBilans([
    bon,
    { ...bon, id: "pas-un-identifiant" },
    { ...bon, id: "00000000000000aa", carte: "<script>", resultat: "triomphe", pseudonyme: PSEUDONYME_TIERS },
    { ...bon, id: "00000000000000bb", debut: "hier" },
    { ...bon, id: "00000000000000cc", complet: false },
    { ...bon, id: "00000000000000dd", chiffres: { degats: "beaucoup", intrus: 3 } },
    "texte",
    null,
  ]);

  assert.deepEqual(propres.map((b) => b.id).sort(), [bon.id, "00000000000000aa", "00000000000000cc", "00000000000000dd"].sort());
  const parId = Object.fromEntries(propres.map((b) => [b.id, b]));
  assert.deepEqual(parId[bon.id], bon);
  assert.equal(parId["00000000000000aa"].carte, null);
  assert.equal(parId["00000000000000aa"].resultat, null);
  assert.equal("pseudonyme" in parId["00000000000000aa"], false);
  // Une fiche reduite ne porte aucun resultat, quoi que dise le fichier.
  assert.equal(parId["00000000000000cc"].chiffres, null);
  assert.equal(parId["00000000000000cc"].resultat, null);
  assert.equal(parId["00000000000000dd"].chiffres.degats, null);
  assert.equal("intrus" in parId["00000000000000dd"].chiffres, false);
  assert.deepEqual(Object.keys(parId["00000000000000dd"].chiffres).sort(), Object.keys(bon.chiffres).sort());
});

test("la liste est bornee et sans doublon", () => {
  const bon = construireBilan([blocDebut()]);
  const beaucoup = Array.from({ length: BILANS_MAX + 20 }, (_, i) => ({
    ...bon,
    id: i.toString(16).padStart(16, "0"),
    debut: `2026-12-09T20:${String(i % 60).padStart(2, "0")}:00`,
  }));
  assert.equal(normaliserBilans([...beaucoup, ...beaucoup]).length, BILANS_MAX);
  assert.deepEqual(normaliserBilans("pas une liste"), []);
});

test("le registre ecrit se relit a l'identique, un fichier absent ou abime rend un registre vide", () => {
  const chemin = path.join(dossierTemporaire("dfx-bilans-"), "wot-bilans.json");
  assert.deepEqual(lireRegistre(chemin), { depuis: null, bilans: [] });
  const registre = { depuis: MAINTENANT, bilans: [construireBilan([blocDebut(), blocResultats()])] };
  ecrireRegistre(chemin, registre);
  assert.deepEqual(lireRegistre(chemin), registre);
  assert.equal(fs.readFileSync(chemin, "utf8").includes(PSEUDONYME_TIERS), false);

  for (const abime of ["pas du JSON", "[]", '{"depuis":"hier","bilans":"aucun"}', '{"depuis":-5,"bilans":[null]}']) {
    fs.writeFileSync(chemin, abime);
    assert.deepEqual(lireRegistre(chemin), { depuis: null, bilans: [] }, abime);
  }
});

test("apres un effacement, les batailles d'avant ne reviennent pas", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_avant.wotreplay", { minute: 1, modifie: ANCIEN - 10_000 });
  poser(dossier, "20261209_2005_apres.wotreplay", { minute: 5, modifie: ANCIEN + 10_000 });
  const efface = registreEfface(ANCIEN);
  assert.deepEqual(efface, { depuis: ANCIEN, bilans: [] });
  let lectures = 0;

  // Agent relance : il ne se souvient d'aucun nom, seulement du registre.
  const releve = relever(dossier, efface, { depuis: efface.depuis, lire: (c) => ((lectures += 1), lireBilan(c)) });

  assert.equal(lectures, 1);
  assert.deepEqual(releve.bilans.map((b) => b.debut), ["2026-12-09T20:05:00"]);
  assert.equal(releve.nomsVus.size, 2);
});

// ---- les equipes dans le registre (Phase 9) --------------------------

test("les equipes d'un bilan garde sont repassees au crible, cle par cle", () => {
  const bon = construireBilan([blocDebut(), blocResultats()]);
  const relu = (equipes) => normaliserBilans([{ ...bon, equipes }])[0].equipes;

  assert.deepEqual(relu({ ...bon.equipes, pseudonymes: ["JoueurTiers_42"], alliee: { ...bon.equipes.alliee, compte: 501234567 } }), bon.equipes);
  // Un bilan garde avant la Phase 9 n'a pas la cle.
  assert.equal(normaliserBilans([{ ...bon, equipes: undefined }])[0].equipes, null);
  assert.equal(relu("abime"), null);
  assert.equal(relu({ ...bon.equipes, adverse: null }), null);
  assert.equal(relu({ ...bon.equipes, alliee: { ...bon.equipes.alliee, degats: -1 } }), null);
  assert.equal(relu({ ...bon.equipes, alliee: { ...bon.equipes.alliee, chars: 0 } }), null);
  assert.equal(relu({ ...bon.equipes, alliee: { ...bon.equipes.alliee, survivants: 3 } }), null);
  // Un rang hors de l'equipe est efface, pas arrange.
  assert.equal(relu({ ...bon.equipes, rangAuxDegats: 9 }).rangAuxDegats, null);
  assert.equal(relu({ ...bon.equipes, rangALExperience: 0 }).rangALExperience, null);
  // Une fiche reduite n'a pas d'equipes, quoi que dise le fichier.
  assert.equal(normaliserBilans([{ ...bon, complet: false }])[0].equipes, null);
});

test("un bilan garde sans equipes est complete a la relecture de son replay", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_x.wotreplay", { minute: 1 });
  const premier = relever(dossier);
  assert.equal(premier.nouveaux, 1);
  assert.equal(premier.completes, 0);

  const ancien = premier.bilans.map((bilan) => ({ ...bilan, equipes: null }));
  const relu = relever(dossier, { bilans: ancien });
  assert.equal(relu.nouveaux, 0);
  assert.equal(relu.completes, 1);
  assert.notEqual(relu.bilans[0].equipes, null);
  // Deja complet : rien a signaler.
  assert.equal(relever(dossier, { bilans: relu.bilans }).completes, 0);
});

// ---- l'import demande par le joueur (Phase 9) -------------------------

test("l'import relit les replays deja presents, de plusieurs installations, et rend un rapport en nombres", () => {
  const eu = dossierTemporaire("dfx-bilans-");
  const test = dossierTemporaire("dfx-bilans-");
  poser(eu, "20261209_2001_a.wotreplay", { minute: 1 });
  poser(eu, "20261209_2002_b.wotreplay", { minute: 2, complet: false });
  poser(eu, "20261209_2003_c.wotreplay", { minute: 3, signature: 0xdeadbeef });
  poser(eu, "temp.wotreplay", { minute: 9 });
  poser(test, "20261209_2004_d.wotreplay", { minute: 4 });

  const { registre, rapport } = importerBilans({
    dossiers: [eu, test, path.join(eu, "absent")],
    bilans: [],
    maintenant: MAINTENANT,
  });

  assert.deepEqual(rapport, { dossiers: 2, nouveaux: 3, reduits: 1, completes: 0, refus: 1, aRevoir: 0, gardes: 3 });
  assert.deepEqual(registre.bilans.map((b) => b.debut), ["2026-12-09T20:04:00", "2026-12-09T20:02:00", "2026-12-09T20:01:00"]);
  assert.doesNotMatch(JSON.stringify(rapport), /dfx-bilans|wotreplay/);
});

test("un second import n'ajoute rien, et complete les bilans gardes sans equipes", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  const premier = importerBilans({ dossiers: [dossier], bilans: [], maintenant: MAINTENANT });

  const second = importerBilans({ dossiers: [dossier], bilans: premier.registre.bilans, maintenant: MAINTENANT });
  assert.equal(second.rapport.nouveaux, 0);
  assert.equal(second.rapport.gardes, 1);

  const anciens = premier.registre.bilans.map((bilan) => ({ ...bilan, equipes: null }));
  const complete = importerBilans({ dossiers: [dossier], bilans: anciens, maintenant: MAINTENANT });
  assert.equal(complete.rapport.completes, 1);
  assert.notEqual(complete.registre.bilans[0].equipes, null);
});

test("l'import passe outre l'effacement : le registre rendu n'a plus de date", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  // Le releve, lui, ne lit rien d'anterieur a l'effacement.
  assert.equal(relever(dossier, {}, { depuis: MAINTENANT }).nouveaux, 0);

  const { registre, rapport } = importerBilans({ dossiers: [dossier], bilans: [], maintenant: MAINTENANT });
  assert.equal(rapport.nouveaux, 1);
  assert.equal(registre.depuis, null);
});

test("l'import garde ce qui est deja la, reste borne et ne jette pas sur des entrees abimees", () => {
  const dossier = dossierTemporaire("dfx-bilans-");
  poser(dossier, "20261209_2001_a.wotreplay", { minute: 1 });
  const garde = construireBilan([blocDebut({ dateTime: "01.12.2026 10:00:00" }), blocResultats()]);

  const { registre, rapport } = importerBilans({ dossiers: [dossier], bilans: [garde], maintenant: MAINTENANT });
  assert.equal(rapport.nouveaux, 1);
  assert.equal(rapport.gardes, 2);
  assert.ok(registre.bilans.some((b) => b.id === garde.id));

  for (const dossiers of [undefined, "texte", [], [42, null, "relatif"]]) {
    const vide = importerBilans({ dossiers, bilans: [garde], maintenant: MAINTENANT });
    assert.deepEqual(vide.rapport, { dossiers: 0, nouveaux: 0, reduits: 0, completes: 0, refus: 0, aRevoir: 0, gardes: 1 });
  }
  const trop = Array.from({ length: 12 }, () => dossier);
  assert.equal(importerBilans({ dossiers: trop, bilans: [], maintenant: MAINTENANT }).rapport.dossiers, 8);
});
