// =====================================================================
// Essai de bout en bout de l'agent — SANS le jeu
// =====================================================================
//
// Le vrai jeu n'est jamais lance. A la place, une copie de l'executable
// de Node est posee sous le nom `WorldOfTanks.exe` :
//   - dans un faux dossier d'installation complet (le « jeu ») ;
//   - dans un dossier nu (l'« intrus », qui ne doit rien declencher).
//
// L'agent, lui, est le vrai : vraies commandes `tasklist` et
// PowerShell, vrai canal nomme, vrais fichiers. Seule l'application est
// remplacee par un script temoin qui note ses arguments.
//
// Windows seulement : ailleurs l'essai est saute.
//
// ⚠️ SAUTE AUSSI SI UN DRAFTELYX INSTALLE SURVEILLE CE POSTE. Son agent
// ne peut pas distinguer le faux jeu du vrai : il ouvrait l'application
// a l'ecran et notait une session de dix secondes a chaque passage
// (constate le 10 decembre 2026). `DFX_ESSAI_AGENT=1` le lance quand
// meme, en connaissance de cause.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const { creerLecteur, nomDuCanal } = require("../canal");
const { FICHIERS } = require("../lancement");
const { ecrireReglages, normaliserReglages } = require("../reglages");
const { PSEUDONYME_JOUEUR, PSEUDONYME_TIERS, blocDebut, blocResultats, fabriquer } = require("./fabrique-replay");

const AGENT = path.join(__dirname, "..", "agent.js");
const INTERVALLE_MS = 400;
const NOM_APPLICATION = require("../../package.json").productName;

/** Vrai si l'agent d'une application installee repond sur son canal. */
function agentInstalleTourne() {
  if (!process.env.APPDATA || !NOM_APPLICATION) return Promise.resolve(false);
  return new Promise((resoudre) => {
    const sonde = net.connect(nomDuCanal(path.join(process.env.APPDATA, NOM_APPLICATION)));
    const conclure = (reponse) => {
      sonde.destroy();
      resoudre(reponse);
    };
    sonde.once("connect", () => conclure(true));
    sonde.once("error", () => conclure(false));
    setTimeout(() => conclure(false), 2000).unref();
  });
}

function attendre(condition, delaiMs, quoi) {
  const debut = Date.now();
  return new Promise((resoudre, rejeter) => {
    const essayer = () => {
      let valeur;
      try {
        valeur = condition();
      } catch {
        valeur = null;
      }
      if (valeur) resoudre(valeur);
      else if (Date.now() - debut > delaiMs) rejeter(new Error(`delai depasse : ${quoi}`));
      else setTimeout(essayer, 150);
    };
    essayer();
  });
}

function fabriquerFauxJeu(racine) {
  fs.mkdirSync(path.join(racine, "win64"), { recursive: true });
  fs.writeFileSync(path.join(racine, "WorldOfTanks.exe"), "");
  fs.writeFileSync(path.join(racine, "paths.xml"), "<root><Paths/></root>");
  fs.writeFileSync(path.join(racine, "version.xml"), "<version> v.2.4.2.1 #1011 </version><realm> EU </realm>");
  const executable = path.join(racine, "win64", "WorldOfTanks.exe");
  fs.copyFileSync(process.execPath, executable);
  return executable;
}

function lancerDormeur(executable) {
  return spawn(executable, ["-e", "setTimeout(() => {}, 120000)"], { stdio: "ignore", windowsHide: true });
}

function sortieDe(processus) {
  return new Promise((resoudre) => {
    if (processus.exitCode !== null) resoudre(processus.exitCode);
    else processus.once("exit", (code) => resoudre(code));
  });
}

test(
  "l'agent detecte le faux jeu, ouvre l'application, ignore l'intrus, releve les bilans, note la session et s'arrete",
  { skip: process.platform !== "win32" ? "Windows seulement" : false, timeout: 120000 },
  async (t) => {
    if (process.env.DFX_ESSAI_AGENT !== "1" && (await agentInstalleTourne())) {
      t.skip("un Draftelyx installe surveille ce poste : DFX_ESSAI_AGENT=1 pour lancer l'essai quand meme");
      return;
    }
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "dfx-agent-"));
    const donnees = path.join(base, "donnees");
    const temoin = path.join(base, "application-ouverte.json");
    const fausseApplication = path.join(base, "application.js");
    const aTuer = [];
    t.after(() => {
      for (const processus of aTuer) processus.kill();
      // Les executables copies restent verrouilles un court instant.
      setTimeout(() => fs.rm(base, { recursive: true, force: true }, () => {}), 500).unref();
    });

    fs.writeFileSync(
      fausseApplication,
      `require("node:fs").writeFileSync(${JSON.stringify(temoin)}, JSON.stringify(process.argv.slice(2)));`,
    );
    const cheminReglages = path.join(donnees, FICHIERS.reglages);
    ecrireReglages(
      cheminReglages,
      normaliserReglages({
        surveillance: true,
        ouvrirAvecLeJeu: true,
        ouverture: "reduite",
        suiviDeSession: true,
        bilansDeBataille: true,
      }),
    );
    // Espace et accent : PowerShell rendait un tel chemin abime, et le jeu
    // n'etait jamais reconnu (relecture du 9 decembre 2026).
    const jeu = fabriquerFauxJeu(path.join(base, "Jeux été", "World_of_Tanks_EU"));
    // Deux replays d'avant, et le fichier que le client ecrit en bataille.
    const replays = path.join(path.dirname(path.dirname(jeu)), "replays");
    fs.mkdirSync(replays);
    const poserReplay = (nom, minute, blocs) => {
      const debut = blocDebut({ dateTime: `09.12.2026 20:${minute}:00` });
      const chemin = fabriquer(replays, { blocs: blocs(debut), nom });
      const hier = Date.now() / 1000 - 86400;
      fs.utimesSync(chemin, hier, hier);
    };
    poserReplay("20261209_2001_complete.wotreplay", "01", (debut) => [debut, blocResultats()]);
    poserReplay("20261209_2005_quittee.wotreplay", "05", (debut) => [debut]);
    // Signature valide expres : s'il etait ouvert, il donnerait un bilan.
    poserReplay("temp.wotreplay", "09", (debut) => [debut]);
    const registre = () => JSON.parse(fs.readFileSync(path.join(donnees, FICHIERS.bilans), "utf8"));
    const dossierIntrus = path.join(base, "ailleurs");
    fs.mkdirSync(dossierIntrus);
    const intrus = path.join(dossierIntrus, "WorldOfTanks.exe");
    fs.copyFileSync(process.execPath, intrus);

    const lancerAgent = () => {
      const agent = spawn(
        process.execPath,
        [AGENT, `--donnees=${donnees}`, `--application=${fausseApplication}`, `--intervalle=${INTERVALLE_MS}`],
        { stdio: "ignore", windowsHide: true },
      );
      aTuer.push(agent);
      return agent;
    };
    const journal = () => fs.readFileSync(path.join(donnees, FICHIERS.journal), "utf8");

    // --- 1. l'agent demarre ; un second s'efface devant lui -----------
    const agent = lancerAgent();
    await attendre(() => /agent demarre/.test(journal()), 10000, "demarrage de l'agent");
    const second = lancerAgent();
    assert.equal(await sortieDe(second), 0, "le second agent doit sortir proprement");
    assert.equal(agent.exitCode, null, "le premier agent doit continuer");
    assert.equal(journal().match(/agent demarre/g).length, 1, "un seul agent a demarre");

    // --- 2. l'intrus tourne : rien ne se passe -----------------------
    const processusIntrus = lancerDormeur(intrus);
    aTuer.push(processusIntrus);
    await attendre(() => /refuse : il ne vient pas d'une installation/.test(journal()), 30000, "refus de l'intrus");
    assert.equal(fs.existsSync(temoin), false, "l'intrus ne doit pas ouvrir l'application");

    // --- 3. le faux jeu demarre : l'application s'ouvre --------------
    const processusJeu = lancerDormeur(jeu);
    aTuer.push(processusJeu);
    const argumentsRecus = await attendre(() => JSON.parse(fs.readFileSync(temoin, "utf8")), 30000, "ouverture de l'application");
    assert.deepEqual(argumentsRecus, ["--wot", "--reduite"]);

    // --- 4. l'application se connecte : elle recoit l'etat -----------
    const etats = [];
    const client = net.connect(nomDuCanal(donnees));
    client.on("data", creerLecteur((etat) => etats.push(etat)));
    t.after(() => client.destroy());
    const present = await attendre(() => etats.find((e) => e.jeu === "present"), 10000, "etat « present »");
    assert.equal(present.version, "2.4.2.1");
    assert.equal(present.royaume, "EU");
    assert.equal(present.verifie, true);
    assert.ok(Date.parse(present.depuis) <= Date.now());
    assert.doesNotMatch(JSON.stringify(present), /dfx-agent-|[A-Za-z]:\\\\/, "l'etat ne porte aucun chemin");

    // --- 4 bis. les replays termines sont releves, puis le suivant ----
    const premiers = await attendre(() => (registre().bilans.length === 2 ? registre() : null), 20000, "bilans releves");
    assert.deepEqual(premiers.bilans.map((b) => b.complet), [false, true]);
    assert.equal(premiers.bilans[1].resultat, "victoire");
    poserReplay("20261209_2030_suivante.wotreplay", "30", (debut) => [debut, blocResultats({ equipe: 2 })]);
    const suivants = await attendre(() => (registre().bilans.length === 3 ? registre() : null), 20000, "bilan suivant");
    assert.equal(suivants.bilans[0].resultat, "defaite");
    const brut = fs.readFileSync(path.join(donnees, FICHIERS.bilans), "utf8");
    assert.equal(brut.includes(PSEUDONYME_TIERS) || brut.includes(PSEUDONYME_JOUEUR), false, "aucun pseudonyme garde");
    assert.doesNotMatch(brut, /dfx-agent-|[A-Za-z]:\\\\/, "le fichier des bilans ne porte aucun chemin");
    assert.deepEqual(fs.readdirSync(replays).sort(), [
      "20261209_2001_complete.wotreplay",
      "20261209_2005_quittee.wotreplay",
      "20261209_2030_suivante.wotreplay",
      "temp.wotreplay",
    ], "le dossier du jeu n'a recu ni perdu aucun fichier");

    // --- 5. le faux jeu se ferme : etat « absent », session notee ----
    processusJeu.kill();
    await attendre(() => etats.find((e) => e.jeu === "absent"), 20000, "etat « absent »");
    const historique = JSON.parse(fs.readFileSync(path.join(donnees, FICHIERS.historique), "utf8"));
    assert.equal(historique.length, 1);
    assert.deepEqual(Object.keys(historique[0]).sort(), ["debut", "fin", "royaume", "version"]);
    assert.equal(historique[0].version, "2.4.2.1");

    // --- 6. la surveillance est coupee : l'agent s'arrete seul -------
    ecrireReglages(cheminReglages, normaliserReglages({ surveillance: false }));
    assert.equal(await sortieDe(agent), 0);
    assert.match(journal(), /agent arrete : surveillance coupee/);
    assert.doesNotMatch(journal(), /[A-Za-z]:\\/, "le journal ne porte aucun chemin");
  },
);

test(
  "sans surveillance dans les reglages, l'agent ne reste pas en memoire",
  { skip: process.platform !== "win32" ? "Windows seulement" : false, timeout: 30000 },
  async (t) => {
    const donnees = fs.mkdtempSync(path.join(os.tmpdir(), "dfx-agent-eteint-"));
    t.after(() => fs.rmSync(donnees, { recursive: true, force: true }));

    const agent = spawn(process.execPath, [AGENT, `--donnees=${donnees}`], { stdio: "ignore", windowsHide: true });
    t.after(() => agent.kill());

    assert.equal(await sortieDe(agent), 0);
  },
);

test("sans dossier de donnees, l'agent refuse de demarrer", { timeout: 30000 }, async () => {
  const agent = spawn(process.execPath, [AGENT], { stdio: "ignore", windowsHide: true });

  assert.equal(await sortieDe(agent), 2);
});
