const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { BILANS_AFFICHES, SESSIONS_AFFICHEES, actionSurChangement, instantane, origineAutorisee } = require("../decisions");
const { construireBilan } = require("../replay");
const { blocDebut, blocResultats } = require("./fabrique-replay");
const { normaliserReglages } = require("../reglages");

const HOTES = ["draftelyx.fr", "www.draftelyx.fr"];
const estHoteAutorise = (hote) => HOTES.includes(String(hote).toLowerCase().split(":")[0]);

test("seule une page https du site peut appeler le pont d'une application installee", () => {
  assert.equal(origineAutorisee("https://draftelyx.fr/wot/compagnon", estHoteAutorise, true), true);
  assert.equal(origineAutorisee("https://www.draftelyx.fr/", estHoteAutorise, true), true);

  const refusees = [
    "http://draftelyx.fr/wot/compagnon",
    "https://draftelyx.fr.exemple.com/",
    "https://exemple.com/?draftelyx.fr",
    "https://pub.exemple.com/cadre",
    "data:text/html,<h1>hors ligne</h1>",
    "file:///C:/page.html",
    "about:blank",
    "",
    undefined,
    null,
  ];
  for (const url of refusees) assert.equal(origineAutorisee(url, estHoteAutorise, true), false, String(url));
});

test("http n'est tolere que hors empaquetage, et seulement pour un hote autorise", () => {
  const avecLocal = (hote) => hote.split(":")[0] === "localhost";

  assert.equal(origineAutorisee("http://localhost:3000/wot", avecLocal, false), true);
  assert.equal(origineAutorisee("http://localhost:3000/wot", avecLocal, true), false);
  assert.equal(origineAutorisee("http://exemple.com/", avecLocal, false), false);
});

test("le jeu apparait : la section s'active si le reglage le demande", () => {
  const actif = normaliserReglages({ ouvrirAvecLeJeu: true });
  const inactif = normaliserReglages({ ouvrirAvecLeJeu: false });

  for (const avant of [null, "absent"]) {
    assert.equal(actionSurChangement({ avant, apres: "present", reglages: actif, ouverteParLAgent: false }), "activer-section");
    assert.equal(actionSurChangement({ avant, apres: "present", reglages: inactif, ouverteParLAgent: false }), null);
  }
  assert.equal(actionSurChangement({ avant: "present", apres: "present", reglages: actif, ouverteParLAgent: false }), null);
});

test("le jeu se ferme : l'application ne se ferme que si l'agent l'avait ouverte ET que le reglage le demande", () => {
  const fermer = normaliserReglages({ fermerApresLeJeu: true });
  const garder = normaliserReglages({ fermerApresLeJeu: false });
  const cas = (reglages, ouverteParLAgent, avant = "present") =>
    actionSurChangement({ avant, apres: "absent", reglages, ouverteParLAgent });

  assert.equal(cas(fermer, true), "quitter");
  assert.equal(cas(fermer, false), null);
  assert.equal(cas(garder, true), null);
  assert.equal(cas(fermer, true, null), null);
  assert.equal(cas(fermer, true, "absent"), null);
});

test("sans agent, la page recoit un jeu « inconnu » et un agent inactif", () => {
  const photo = instantane({
    reglages: normaliserReglages({}),
    etatAgent: null,
    installations: [{ racine: "C:\\Users\\A\\Jeux\\WoT", version: "2.4.2.1", build: "1011", royaume: "EU" }],
    sessions: [],
    demarrageWindows: false,
  });

  assert.deepEqual(photo.agent, { actif: false, depuis: null });
  assert.equal(photo.jeu.etat, "inconnu");
  assert.deepEqual(photo.installations, [{ version: "2.4.2.1", royaume: "EU" }]);
});

test("la page ne recoit ni chemin, ni numero de processus, ni numero de version des reglages", () => {
  const photo = instantane({
    reglages: normaliserReglages({ surveillance: true, suiviDeSession: true }),
    etatAgent: {
      type: "etat",
      jeu: "present",
      depuis: "2026-12-09T20:00:00.000Z",
      version: "2.4.2.1",
      royaume: "EU",
      verifie: true,
      agentDepuis: "2026-12-09T19:00:00.000Z",
      pid: 100,
      racine: "C:\\Users\\A\\Jeux\\WoT",
    },
    installations: [{ racine: "C:\\Users\\A\\Jeux\\WoT", version: "2.4.2.1", royaume: "EU" }],
    sessions: [{ debut: "2026-12-08T20:00:00.000Z", fin: "2026-12-08T21:00:00.000Z", version: "2.4.2.1", royaume: "EU", racine: "C:\\x" }],
    demarrageWindows: true,
  });
  const texte = JSON.stringify(photo);

  assert.doesNotMatch(texte, /Users|racine|pid|"version":1[,}]/);
  assert.equal(photo.jeu.etat, "present");
  assert.equal(photo.agent.actif, true);
  assert.equal(photo.demarrageWindows, true);
  assert.equal("version" in photo.reglages, false);
});

test("les sessions ne sont montrees que si le suivi est actif, et dix au plus", () => {
  const sessions = Array.from({ length: 25 }, (_, rang) => ({
    debut: new Date(Date.UTC(2026, 11, 1, rang)).toISOString(),
    fin: new Date(Date.UTC(2026, 11, 1, rang, 30)).toISOString(),
    version: "2.4.2.1",
    royaume: "EU",
  }));
  const base = { etatAgent: null, installations: [], sessions, demarrageWindows: false };

  assert.equal(instantane({ ...base, reglages: normaliserReglages({ suiviDeSession: true }) }).sessions.length, SESSIONS_AFFICHEES);
  assert.deepEqual(instantane({ ...base, reglages: normaliserReglages({ suiviDeSession: false }) }).sessions, []);
});

test("EMPAQUETAGE : tout module de wot/ requis par l'application est livre par l'installeur", () => {
  const paquet = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "package.json"), "utf8"));
  const principal = fs.readFileSync(path.join(__dirname, "..", "..", "main.js"), "utf8");

  assert.ok(paquet.build.files.includes("wot/*.js"), "wot/*.js doit figurer dans build.files");
  assert.match(principal, /require\("\.\/wot\/pont"\)/);
  for (const fichier of fs.readdirSync(path.join(__dirname, ".."))) {
    if (fichier.endsWith(".js")) assert.doesNotMatch(fichier, /\.test\.js$/, "aucun test au premier niveau de wot/");
  }
});

test("le relais de l'agent passe avant le verrou d'instance unique", () => {
  const principal = fs.readFileSync(path.join(__dirname, "..", "..", "main.js"), "utf8");

  const relais = principal.indexOf("if (relayerAgent(app)) return;");
  const verrou = principal.indexOf("app.requestSingleInstanceLock()");

  assert.ok(relais > 0, "le relais doit exister");
  assert.ok(relais < verrou, "le relais doit preceder le verrou");
});

test("REGRESSION : la page de connexion qui ramene a l'ecran compte comme « deja dessus »", () => {
  const { dejaSurLaSection } = require("../decisions");
  const section = "https://draftelyx.fr/wot/compagnon";

  assert.equal(dejaSurLaSection("https://draftelyx.fr/wot/compagnon", section), true);
  assert.equal(dejaSurLaSection("https://draftelyx.fr/wot/compagnon?x=1#bas", section), true);
  assert.equal(dejaSurLaSection("https://draftelyx.fr/connexion?retour=%2Fwot%2Fcompagnon&raison=privee", section), true);

  assert.equal(dejaSurLaSection("https://draftelyx.fr/connexion?retour=%2Fwot%2Fchars", section), false);
  assert.equal(dejaSurLaSection("https://draftelyx.fr/connexion", section), false);
  assert.equal(dejaSurLaSection("https://draftelyx.fr/wot/compagnon-archive", section), false);
  assert.equal(dejaSurLaSection("https://draftelyx.fr/wot", section), false);
  assert.equal(dejaSurLaSection("https://exemple.com/wot/compagnon", section), false);
  assert.equal(dejaSurLaSection("", section), false);
  assert.equal(dejaSurLaSection(undefined, section), false);
});

test("dejaSurLaSection : un retour detourne ne compte pas comme l'ecran", () => {
  const { dejaSurLaSection } = require("../decisions");
  const section = "https://draftelyx.fr/wot/compagnon";
  const connexion = (retour) => `https://draftelyx.fr/connexion?retour=${encodeURIComponent(retour)}`;

  assert.equal(dejaSurLaSection(connexion("/wot/compagnon/../../compte"), section), false);
  assert.equal(dejaSurLaSection(connexion("//exemple.com/wot/compagnon"), section), false);
  assert.equal(dejaSurLaSection(connexion("https://exemple.com/wot/compagnon"), section), false);
  assert.equal(dejaSurLaSection(connexion("/wot/compagnon?x=1"), section), true);
});

test("instantane : jamais plus d'installations que la page n'en accepte", () => {
  const { instantane } = require("../decisions");
  const { REGLAGES_PAR_DEFAUT } = require("../reglages");
  const installations = Array.from({ length: 40 }, () => ({ version: "2.4.2.1", royaume: "EU", racine: "X" }));

  const etat = instantane({ reglages: REGLAGES_PAR_DEFAUT, etatAgent: null, installations, sessions: [], demarrageWindows: false });

  assert.equal(etat.installations.length, 8);
  assert.deepEqual(Object.keys(etat.installations[0]).sort(), ["royaume", "version"]);
});

test("l'agent n'ouvre l'application que si le jeu tourne encore, les reglages le veulent et personne n'ecoute", () => {
  const { doitOuvrirApplication } = require("../decisions");
  const reglages = { surveillance: true, ouvrirAvecLeJeu: true };

  assert.equal(doitOuvrirApplication({ reglages, jeu: "present", clients: 0 }), true);
  // Jeu ferme pendant le delai de grace.
  assert.equal(doitOuvrirApplication({ reglages, jeu: "absent", clients: 0 }), false);
  // L'application a rejoint l'agent entre-temps.
  assert.equal(doitOuvrirApplication({ reglages, jeu: "present", clients: 1 }), false);
  // Reglage coupe entre-temps, ou reglages devenus illisibles.
  assert.equal(doitOuvrirApplication({ reglages: { ...reglages, ouvrirAvecLeJeu: false }, jeu: "present", clients: 0 }), false);
  assert.equal(doitOuvrirApplication({ reglages: { ...reglages, surveillance: false }, jeu: "present", clients: 0 }), false);
  assert.equal(doitOuvrirApplication({ reglages: null, jeu: "present", clients: 0 }), false);
});

test("REGRESSION : un jeu relance en quelques secondes prepare aussi l'ouverture de l'application", () => {
  const { delaiAvantOuverture } = require("../decisions");
  const GRACE = 5000;

  assert.equal(delaiAvantOuverture({ type: "jeu-detecte", dejaEnCours: false }, GRACE), 0);
  assert.equal(delaiAvantOuverture({ type: "jeu-detecte", dejaEnCours: true }, GRACE), GRACE);
  // Ferme puis relance avant la fin de la tolerance : ni fermeture, ni
  // nouvelle detection. Sans ce cas, l'application fermee restait fermee.
  assert.equal(delaiAvantOuverture({ type: "jeu-redemarre" }, GRACE), 0);
  assert.equal(delaiAvantOuverture({ type: "jeu-ferme" }, GRACE), null);
  assert.equal(delaiAvantOuverture(null, GRACE), null);
});

/** Une minute par rang, sur plusieurs heures : la borne depasse soixante. */
function instantDuRang(rang) {
  return new Date(Date.UTC(2026, 11, 9, 0, rang)).toISOString().slice(0, 19);
}

test("les bilans ne sont montres que si le reglage est allume, bornes et passes au crible", () => {
  const bon = construireBilan([blocDebut(), blocResultats()]);
  const bilans = Array.from({ length: BILANS_AFFICHES + 5 }, (_, rang) => ({
    ...bon,
    id: rang.toString(16).padStart(16, "0"),
    debut: instantDuRang(rang),
    racine: "C:\\Users\\A\\Jeux\\WoT",
    pseudonyme: "JoueurTiers_42",
  }));
  const base = { etatAgent: null, installations: [], sessions: [], demarrageWindows: false, bilans };

  const allume = instantane({ ...base, reglages: normaliserReglages({ bilansDeBataille: true }) });
  assert.equal(allume.bilans.length, BILANS_AFFICHES);
  assert.equal(allume.reglages.bilansDeBataille, true);
  // Le plus recent d'abord, et rien que les cles d'un bilan.
  assert.equal(allume.bilans[0].debut, instantDuRang(BILANS_AFFICHES + 4));
  assert.deepEqual(Object.keys(allume.bilans[0]).sort(), Object.keys(bon).sort());
  assert.doesNotMatch(JSON.stringify(allume), /Users|racine|JoueurTiers/);

  const eteint = instantane({ ...base, reglages: normaliserReglages({ bilansDeBataille: false }) });
  assert.deepEqual(eteint.bilans, []);
  // Un appelant d'avant les bilans n'en fournit pas : liste vide, pas d'erreur.
  const { bilans: _sans, ...ancien } = base;
  assert.deepEqual(instantane({ ...ancien, reglages: normaliserReglages({ bilansDeBataille: true }) }).bilans, []);
});
