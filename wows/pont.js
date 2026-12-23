// =====================================================================
// DRAFTELYX — World of Warships : branchement dans l'application
// =====================================================================
//
// Les batailles se lisent sans agent : les replays restent sur le disque,
// et l'application regarde le dossier du jeu elle-meme, tant qu'elle
// tourne. Le guetteur (`agent.js`) ne sert qu'a l'ouvrir avec le jeu.
//
// ⚠️ CINQ REGLAGES, TOUS ETEINTS PAR DEFAUT (le cinquieme : ouvrir le resultat
// des equipes a la fin de chaque bataille) : lire les batailles, garder
// une copie des replays, s'ouvrir avec le jeu, suivre la bataille en cours
// (page Matchmaking, `matchmaking.js`). Sans l'un des deux
// premiers, le dossier des replays n'est meme pas liste.
//
// ⚠️ Chaque appel de la page est verifie : emetteur, puis contenu. Elle
// ne recoit ni chemin, ni pseudonyme — sauf ceux de la bataille en cours,
// pour la page Matchmaking, reglage allume (20 decembre 2026).

const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const { origineAutorisee } = require("../wot/decisions");
const { ecrireJson, lireJsonDetaille } = require("../wot/fichier-json");
const { DOSSIER, creerArchive } = require("./archive");
const { creerLecteurDesBatailles } = require("./batailles");
const { lireEquipes } = require("./resultats");
const { installationsWows } = require("./installation");
const { FICHIER_REGLAGES, canaux, demarrageWindows, lancerGuetteur } = require("./lancement");
const { creerLecteurDesFins, joindreLesFins } = require("./mod-resultats");
const { INTERVALLE_MS: INTERVALLE_BATAILLE_MS, creerGuetBataille } = require("./matchmaking");
const { VERSIONS_EMBARQUEES, agir, agirSurTous, estUnMod, estUneOpacite, estUneTaille, resumerMods } = require("./mods");
const { charger: chargerMods, mettreAJour: mettreAJourMods } = require("./mods-distants");
const { INTERVALLE_MS: INTERVALLE_PR_MS, creerGuetPr } = require("./pr-joueurs");
const { INTERVALLE_MS: INTERVALLE_DEGATS_MS, creerGuetDegats } = require("./degats-equipes");
const { creerSite } = require("./site");
const { ACTIONS_TOUS, resumerTous } = require("./tous-mods");

const REGLAGES = ["batailles", "archive", "ouvrirAvecLeJeu", "matchmaking", "detailEnFin"];
/** Page ouverte a la fin d'une bataille, sur le resultat des deux equipes (reglage `detailEnFin`). */
const PAGE_EQUIPES = "wows/batailles?equipes=";
/** Au-dela, la bataille n'est plus « celle qui vient de finir ». */
const FIN_RECENTE_MS = 15 * 60_000;
/** Page ouverte a chaque debut de bataille. */
const PAGE_MATCHMAKING = "wows/matchmaking";
/** Ceux que `modifierReglages` accepte ; `batailles` garde son propre appel. */
const MODIFIABLES = ["archive", "ouvrirAvecLeJeu", "detailEnFin"];
const INTERVALLE_MS = 10_000;
/** Le mod des PR ne se pose ni ne se retire que d'ici, jeu ferme : inutile de relire son etat a chaque passage. */
const MEMOIRE_PR_MS = 30_000;
/** Entre deux replays ouverts jusqu'au bout : l'application reste fluide. */
const ENTRE_DEUX_OUVERTURES_MS = 200;
/** La page est prevenue par paquets, pas a chaque replay. */
const OUVERTURES_PAR_ENVOI = 10;

/**
 * @param {object} contexte
 * @param {import('electron').App} contexte.app
 * @param {import('electron').IpcMain} contexte.ipcMain
 * @param {(message: string) => void} contexte.journal
 * @param {() => import('electron').BrowserWindow | null} contexte.fenetre
 * @param {(hote: string) => boolean} contexte.estHoteAutorise
 * @param {(chemin: string) => Promise<string>} [contexte.ouvrirDossier] `shell.openPath`
 * @param {(page: string) => void} [contexte.ouvrirPage] affiche une page du site dans la fenetre
 * @param {string} [contexte.urlCible] adresse du site ; absente, rien ne lui est demande
 * @param {typeof fetch} [contexte.aller] `fetch` de la session de l'application
 * @param {typeof fetch} [contexte.allerMods] `fetch` nu, pour les mods publies ; absent, seuls les mods livres servent
 * @param {() => { racine: string, version: string }[]} [contexte.installations] remplacable en test
 * @param {typeof lancerGuetteur} [contexte.guetter] remplacable en test
 * @param {() => Promise<boolean>} [contexte.jeuOuvert] remplacable en test
 * @returns {{ observer: () => void, regarderBataille: () => void, arreter: () => void }}
 */
const INTERVALLE_MODS_MS = 30 * 60_000;
const ENTRE_DEUX_MODS_MS = 60_000;

function brancherWows({
  app,
  ipcMain,
  journal,
  fenetre,
  estHoteAutorise,
  ouvrirDossier,
  ouvrirPage,
  urlCible,
  aller,
  allerMods,
  installations = () => installationsWows(),
  guetter = lancerGuetteur,
  jeuOuvert,
}) {
  const donnees = app.getPath("userData");
  const cheminReglages = path.join(donnees, FICHIER_REGLAGES);
  const dossierArchive = path.join(donnees, DOSSIER);
  const lecteur = creerLecteurDesBatailles();
  const lecteurDesFins = creerLecteurDesFins();
  const archive = creerArchive({ dossier: dossierArchive, journal });
  let reglages = { batailles: false, archive: false, ouvrirAvecLeJeu: false, matchmaking: false, detailEnFin: false };
  /** Seules les batailles finies depuis l'ouverture de l'application (a une minute pres) font ouvrir leur detail. */
  const demarreLe = Date.now() - 60_000;
  let finAnnoncee = null;
  /** Derniere raison de ne pas l'ouvrir ecrite au journal, pour ne pas la repeter. */
  let attenteDite = null;
  /** Une bataille est en cours tant que le jeu garde sa liste de joueurs dans `replays`. */
  const enBataille = () =>
    installations().some(({ racine }) => fs.existsSync(path.join(racine, "replays", "tempArenaInfo.json")));
  /** Derniere photographie envoyee ou rendue ; `null` avant la premiere. */
  let derniere = null;
  const site = urlCible && aller ? creerSite({ urlCible, aller }) : null;
  /** Mods plus recents que ceux livres, recus du depot de l'application (`mods-distants.js`). */
  const versions = { versionApp: app.getVersion?.() ?? "0.0.0", embarquees: VERSIONS_EMBARQUEES };
  let modsVusLe = -Infinity;
  try {
    chargerMods(donnees, versions);
  } catch (erreur) {
    journal(`wows: mods recus illisibles (${erreur?.code || "erreur"})`);
  }
  /** Au plus une lecture du manifeste par minute ; ne leve jamais. */
  async function rafraichirMods() {
    if (!allerMods || Date.now() - modsVusLe < ENTRE_DEUX_MODS_MS) return;
    modsVusLe = Date.now();
    await mettreAJourMods(donnees, { ...versions, aller: allerMods, journal });
  }
  /** Installations ou le mod des PR est pose ; relues a chaque pose, sinon toutes les 30 s. */
  let avecPr = { le: -Infinity, posees: [] };
  function installationsAvecPr() {
    if (Date.now() - avecPr.le > MEMOIRE_PR_MS) {
      const posee = (i) => resumerMods([i], donnees).some(({ id, etats }) => id === "pr-joueurs" && etats[0] === "installe");
      avecPr = { le: Date.now(), posees: installations().filter(posee) };
    }
    return avecPr.posees;
  }
  const guetPr = site && creerGuetPr({ donnees, installations: installationsAvecPr, demander: site.prDesJoueurs, journal });
  /** Meme memoire de 30 s pour le mod des degats des equipes : sans lui, aucun replay n'est ouvert. */
  let avecDegats = { le: -Infinity, posees: [] };
  function installationsAvecDegats() {
    if (Date.now() - avecDegats.le > MEMOIRE_PR_MS) {
      const posee = (i) => resumerMods([i], donnees).some(({ id, etats }) => id === "degats-equipes" && etats[0] === "installe");
      avecDegats = { le: Date.now(), posees: installations().filter(posee) };
    }
    return avecDegats.posees;
  }
  const guetDegats = creerGuetDegats({ installations: installationsAvecDegats, journal });
  const guetBataille = creerGuetBataille({ installations });
  /** Cle de la derniere bataille annoncee a la page ; `null` hors bataille. */
  let annoncee = null;
  /** Minuterie de la prochaine ouverture ; `null` au repos. */
  let ouvertures = null;

  /** Un fichier illisible un instant ne coupe pas la lecture : on garde le dernier reglage connu. */
  function relireReglage() {
    const lecture = lireJsonDetaille(cheminReglages);
    if (lecture.etat === "illisible") return;
    const lus = lecture.etat === "lu" ? lecture.valeur : null;
    reglages = Object.fromEntries(REGLAGES.map((nom) => [nom, lus?.[nom] === true]));
  }

  function photographier() {
    const trouvees = installations();
    const lire = reglages.batailles || reglages.archive;
    const batailles = lire ? lecteur.lire(trouvees.map(({ racine }) => racine), Date.now()) : [];
    const instantane = {
      // Sans `matchmaking` : il a son propre etat (`etatBataille`), et la photographie garde sa forme.
      reglages: { batailles: reglages.batailles, archive: reglages.archive, ouvrirAvecLeJeu: reglages.ouvrirAvecLeJeu, detailEnFin: reglages.detailEnFin },
      installations: trouvees.map(({ version }) => ({ version })),
      batailles: reglages.batailles ? joindreLesFins(batailles, lecteurDesFins.lire(trouvees)) : [],
      archive: archive.resume(),
      mods: resumerMods(trouvees, donnees),
      tousLesMods: resumerTous(trouvees),
    };
    derniere = JSON.stringify(instantane);
    if (reglages.archive) void archive.archiver(lecteur.fichiers());
    if (reglages.batailles) ouvertures ??= setTimeout(ouvrirUnReplay, ENTRE_DEUX_OUVERTURES_MS, 1);
    return instantane;
  }

  /** Ouvre les replays en attente, un par un, puis previent la page. */
  function ouvrirUnReplay(rang) {
    ouvertures = null;
    if (!reglages.batailles) return;
    const ouvert = lecteur.ouvrirSuivant();
    if (ouvert && rang % OUVERTURES_PAR_ENVOI !== 0) {
      ouvertures = setTimeout(ouvrirUnReplay, ENTRE_DEUX_OUVERTURES_MS, rang + 1);
    } else if (ouvert || rang > 1) {
      observer();
    }
  }

  /** La bataille qui vient de finir, une fois ses resultats lus : la page s'ouvre sur les deux equipes. */
  function annoncerFin(batailles) {
    const b = batailles[0];
    if (!reglages.detailEnFin || !b || b.id === finAnnoncee) return;
    const fin = Date.parse(b.ecritLe);
    // Bataille d'avant l'ouverture de l'application : rien a dire.
    if (!(fin >= demarreLe)) return;
    // Demande du proprietaire (24 dec. 2026) : seulement s'il a attendu le resultat, et jamais
    // pendant une autre bataille. Celle-ci finie, c'est son resultat a elle qui s'ouvrira.
    const attente =
      b.resultats === undefined
        ? "resultats pas encore lus"
        : !b.resultats
          ? "bataille quittee avant le resultat"
          : Date.now() - fin > FIN_RECENTE_MS
            ? "trop ancienne"
            : enBataille()
              ? "autre bataille en cours"
              : null;
    if (attente) {
      // Une ligne par raison : sans elle, une ouverture qui ne vient pas ne s'explique pas.
      if (attenteDite !== `${b.id}:${attente}`) journal(`wows: detail des equipes pas ouvert (${attente})`);
      attenteDite = `${b.id}:${attente}`;
      return;
    }
    finAnnoncee = b.id;
    journal("wows: bataille finie, detail des equipes ouvert");
    ouvrirPage?.(`${PAGE_EQUIPES}${b.id}`);
  }

  function observer() {
    relireReglage();
    if (!reglages.batailles && !reglages.archive) return;
    try {
      const avant = derniere;
      const instantane = photographier();
      annoncerFin(instantane.batailles);
      if (derniere === avant) return;
      const cible = fenetre();
      if (!cible || cible.isDestroyed() || cible.webContents.isDestroyed()) return;
      cible.webContents.send("rift:wows-changement", instantane);
      journal(`wows: ${instantane.batailles.length} bataille(s) lue(s)`);
    } catch (erreur) {
      journal(`wows: lecture impossible (${erreur?.code || "erreur"})`);
    }
  }

  const autorise = (evenement) => {
    const ok = origineAutorisee(evenement?.senderFrame?.url, estHoteAutorise, app.isPackaged);
    if (!ok) journal("wows: appel refuse");
    return ok;
  };

  ipcMain.handle("rift:wows-obtenir", (evenement) => {
    if (!autorise(evenement)) return null;
    relireReglage();
    return photographier();
  });

  function enregistrer(modification) {
    relireReglage();
    const suivants = { ...reglages, ...modification };
    try {
      ecrireJson(cheminReglages, { version: 1, ...suivants });
    } catch (erreur) {
      journal(`wows: reglage non enregistre (${erreur?.code || "erreur"})`);
      return { ok: false, motif: "ecriture-impossible" };
    }
    reglages = suivants;
    journal(`wows: reglages ${JSON.stringify(modification)}`);
    if ("ouvrirAvecLeJeu" in modification) appliquerOuverture();
    if ("matchmaking" in modification) guetBataille.oublier();
    return { ok: true, instantane: photographier() };
  }

  /** L'entree de demarrage Windows suit le reglage ; coupe, le guetteur s'arrete de lui-meme. */
  function appliquerOuverture() {
    const active = reglages.ouvrirAvecLeJeu;
    try {
      const dossierApplication = app.isPackaged ? null : app.getAppPath();
      app.setLoginItemSettings(demarrageWindows({ active, executable: process.execPath, dossierApplication }));
    } catch (erreur) {
      journal(`wows: demarrage Windows non applique (${erreur?.message || erreur})`);
    }
    if (active) guetter(app, journal);
  }

  ipcMain.handle("rift:wows-lire-batailles", (evenement, valeur) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    if (typeof valeur !== "boolean") return { ok: false, motif: "valeur-invalide" };
    return enregistrer({ batailles: valeur });
  });

  ipcMain.handle("rift:wows-modifier-reglages", (evenement, modification) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const champs = modification && typeof modification === "object" ? Object.entries(modification) : [];
    const valide = champs.length > 0 && champs.every(([nom, v]) => MODIFIABLES.includes(nom) && typeof v === "boolean");
    return valide ? enregistrer(Object.fromEntries(champs)) : { ok: false, motif: "valeur-invalide" };
  });

  /** Ce que la page Matchmaking recoit : le reglage, et la bataille s'il est allume. */
  const etatBataille = () => ({ active: reglages.matchmaking, bataille: reglages.matchmaking ? guetBataille.regarder() : null });

  /** Nouvelle bataille : la page s'ouvre, une fois ; fin de bataille : la page est prevenue. */
  function regarderBataille() {
    if (!reglages.matchmaking) return void (annoncee = null);
    const etat = etatBataille();
    const cle = etat.bataille?.cle ?? null;
    if (cle === annoncee) return;
    annoncee = cle;
    const cible = fenetre();
    if (cible && !cible.isDestroyed() && !cible.webContents.isDestroyed()) cible.webContents.send("rift:wows-bataille-changement", etat);
    if (!cle) return;
    // Jamais de pseudonyme au journal.
    journal(`wows: bataille detectee, ${etat.bataille.joueurs.length} joueur(s)`);
    ouvrirPage?.(PAGE_MATCHMAKING);
  }

  ipcMain.handle("rift:wows-bataille", (evenement) => {
    if (!autorise(evenement)) return null;
    relireReglage();
    return etatBataille();
  });

  ipcMain.handle("rift:wows-bataille-activer", (evenement, valeur) => {
    if (!autorise(evenement) || typeof valeur !== "boolean") return null;
    if (!enregistrer({ matchmaking: valeur }).ok) return null;
    const etat = etatBataille();
    // Deja sur la page : la bataille en cours s'affiche sans la rouvrir.
    annoncee = etat.bataille?.cle ?? null;
    return etat;
  });

  /**
   * Les deux equipes d'une bataille, relues dans son replay a la demande de la page.
   * ⚠️ Pseudonymes de tiers : lecture des batailles allumee seulement, rien au journal.
   */
  ipcMain.handle("rift:wows-equipes", (evenement, id) => {
    if (!autorise(evenement) || typeof id !== "string" || !/^[0-9a-f]{16}$/.test(id)) return null;
    relireReglage();
    if (!reglages.batailles) return null;
    const replay = lecteur.cheminDe(id);
    if (!replay) return { etat: "absent" };
    const equipes = lireEquipes(replay.chemin);
    return equipes ? { etat: "lu", version: replay.version, ...equipes } : { etat: "sans-resultats" };
  });

  /** Ouvre NOTRE dossier de copies ; la page n'en donne ni n'en recoit le chemin. */
  ipcMain.handle("rift:wows-ouvrir-archive", async (evenement) => {
    if (!autorise(evenement) || !ouvrirDossier || !fs.existsSync(dossierArchive)) return { ok: false };
    return { ok: (await ouvrirDossier(dossierArchive)) === "" };
  });

  /** Pose ou retire un de nos mods, seulement sur demande de la page et jeu ferme (`mods.js`). */
  let modEnCours = false;
  /** Une seule operation sur les mods a la fois. */
  async function seul(operation) {
    if (modEnCours) return { ok: false, motif: "deja-en-cours" };
    modEnCours = true;
    try {
      const resultat = await operation();
      avecPr.le = -Infinity;
      avecDegats.le = -Infinity;
      return { ...resultat, instantane: photographier() };
    } finally {
      modEnCours = false;
    }
  }
  ipcMain.handle("rift:wows-mods", async (evenement, demande) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    const action = demande?.action;
    if (!["installer", "retirer"].includes(action) || !estUnMod(demande.id)) return { ok: false, motif: "valeur-invalide" };
    const { opacite, taille } = demande;
    if (opacite !== undefined && !estUneOpacite(opacite)) return { ok: false, motif: "valeur-invalide" };
    if (taille !== undefined && !estUneTaille(taille)) return { ok: false, motif: "valeur-invalide" };
    return seul(async () => {
      // Poser prend la derniere version publiee, si le reseau repond.
      if (action === "installer") await rafraichirMods();
      return agir({ id: demande.id, action, installations: installations(), donnees, journal, ouvert: jeuOuvert, opacite, taille, navires: site?.navires, garage: site?.garage });
    });
  });

  /** Retire ou remet TOUS les mods, ceux des autres compris : ranges a cote, jamais effaces. */
  ipcMain.handle("rift:wows-tous-les-mods", async (evenement, action) => {
    if (!autorise(evenement)) return { ok: false, motif: "origine-refusee" };
    if (typeof action !== "string" || !Object.hasOwn(ACTIONS_TOUS, action)) return { ok: false, motif: "valeur-invalide" };
    return seul(() => agirSurTous({ action, installations: installations(), journal, ouvert: jeuOuvert }));
  });

  // Dit au guetteur que l'application est deja ouverte. Rien n'y passe.
  const presence = net.createServer((client) => client.destroy());
  presence.on("error", (erreur) => journal(`wows: canal indisponible (${erreur.code || "erreur"})`));
  presence.listen(canaux(donnees).application);
  presence.unref();

  relireReglage();
  void archive.recompter();
  // Arrete par une mise a jour ou un plantage, le guetteur repart avec l'application.
  if (reglages.ouvrirAvecLeJeu) guetter(app, journal);

  const minuterie = setInterval(observer, INTERVALLE_MS);
  minuterie.unref?.();
  const minuteriePr =
    guetPr &&
    setInterval(() => {
      guetPr.regarder().catch((erreur) => journal(`wows: PR des joueurs, lecture impossible (${erreur?.code || "erreur"})`));
    }, INTERVALLE_PR_MS);
  minuteriePr?.unref?.();
  const minuterieDegats = setInterval(() => {
    try {
      guetDegats.regarder();
    } catch (erreur) {
      journal(`wows: degats des equipes, lecture impossible (${erreur?.code || "erreur"})`);
    }
  }, INTERVALLE_DEGATS_MS);
  minuterieDegats.unref?.();
  const minuterieBataille = setInterval(() => {
    try {
      regarderBataille();
    } catch (erreur) {
      journal(`wows: bataille en cours, lecture impossible (${erreur?.code || "erreur"})`);
    }
  }, INTERVALLE_BATAILLE_MS);
  minuterieBataille.unref?.();
  void rafraichirMods();
  const minuterieMods = setInterval(() => void rafraichirMods(), INTERVALLE_MODS_MS);
  minuterieMods.unref?.();
  return {
    observer,
    regarderBataille,
    arreter: () => {
      clearInterval(minuterie);
      clearInterval(minuteriePr);
      clearInterval(minuterieDegats);
      clearInterval(minuterieBataille);
      clearInterval(minuterieMods);
      clearTimeout(ouvertures);
      presence.close();
    },
  };
}

module.exports = { FICHIER_REGLAGES, brancherWows };
