// =====================================================================
// DRAFTELYX — Desktop wrapper
// =====================================================================
// Loads the Vercel-deployed Next.js app in a windowed Chromium view.
// Acts as a thin shell : no server-side logic, no auth, just a Chromium
// view onto the live web app, plus an LCU bridge for live LoL events.

const { app, BrowserWindow, Menu, shell, globalShortcut, ipcMain, screen, session } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { LcuConnector } = require("./lcu");
const { brancherMiseAJour } = require("./maj");
const { cadreHorsEcranPrincipal } = require("./wot/ecran");
const { lireDrapeaux } = require("./wot/lancement");
const { brancherWot, relayerAgent } = require("./wot/pont");
const { lireDrapeauxWows, relayerGuetteur } = require("./wows/lancement");
const { brancherWows } = require("./wows/pont");
const { brancherF1m } = require("./f1m/pont");
const { brancherD4 } = require("./d4/pont");
const { brancherOverlayD4 } = require("./d4/overlay");

// =====================================================================
// DEVELOPPEMENT SEULEMENT -- deux reglages par variable d'environnement
// =====================================================================
//
// ⚠️ Ignores des que l'application est empaquetee : une version
// installee ne peut etre detournee ni vers un autre site, ni vers un
// autre dossier de donnees.
//
// `DRAFTELYX_DONNEES` : dossier de donnees distinct. Sans lui, une copie
// lancee depuis les sources partage le verrou d'instance unique de
// l'application installee et se ferme aussitot.
//
// `DRAFTELYX_URL` : serveur local du site. Seule une adresse de la
// machine elle-meme est acceptee.
const HOTES_LOCAUX = ["localhost", "127.0.0.1"];

function urlDeDeveloppement() {
  if (app.isPackaged || !process.env.DRAFTELYX_URL) return null;
  try {
    const adresse = new URL(process.env.DRAFTELYX_URL);
    if (adresse.protocol !== "http:" || !HOTES_LOCAUX.includes(adresse.hostname)) return null;
    return `${adresse.origin}/`;
  } catch {
    return null;
  }
}

// ⚠️ Lancee depuis les sources, l'application porte le meme nom que la
// version installee : son entree de demarrage Windows s'ecrivait donc au
// MEME endroit, et l'effacait au premier reglage modifie. Un identifiant
// distinct separe les deux (constate le 9 decembre 2026).
if (!app.isPackaged) app.setAppUserModelId("com.supremaceur.draftelyx.sources");

if (!app.isPackaged && process.env.DRAFTELYX_DONNEES && path.isAbsolute(process.env.DRAFTELYX_DONNEES)) {
  app.setPath("userData", process.env.DRAFTELYX_DONNEES);
}

// =====================================================================
// RELAIS DE L'AGENT WORLD OF TANKS -- AVANT le verrou d'instance unique
// =====================================================================
//
// Lancee par l'entree de demarrage Windows (`--agent-wot`),
// l'application demarre l'agent de surveillance puis se ferme, sans
// fenetre. Voir `wot/pont.js`.
if (relayerAgent(app)) return;
// Meme chose pour World of Warships (`--agent-wows`).
if (relayerGuetteur(app)) return;

/** Lancee par l'agent : elle doit s'ouvrir sur World of Tanks. */
const DRAPEAUX = lireDrapeaux(process.argv);
/** Lancee par le guetteur World of Warships (`--wows`). */
const DRAPEAUX_WOWS = lireDrapeauxWows(process.argv);

/**
 * Domaine de production.
 *
 * ⚠️ CORRIGE LE 7 DECEMBRE 2026. Pointait encore vers
 * `lol-analytics-kappa.vercel.app`, l'ancienne adresse d'avant le
 * renommage RIFT -> DRAFTELYX. L'application de bureau affichait donc
 * son ecran « hors ligne » au lancement : elle etait CASSEE, pas
 * simplement perimee.
 *
 * Chaine de deploiement : push Git -> Vercel -> draftelyx.fr
 */
const URL_LOCALE = urlDeDeveloppement();
const TARGET_URL = URL_LOCALE ?? "https://draftelyx.fr/";

/**
 * Hotes ou la navigation reste DANS l'application. Tout le reste part
 * dans le navigateur par defaut.
 *
 * ⚠️ Une LISTE et non une seule valeur, pour une raison concrete : une
 * redirection de `draftelyx.fr` vers `www.draftelyx.fr`, ou un acces par
 * l'URL Vercel, aurait ete traitee comme un lien EXTERNE. L'application
 * se serait videe de son contenu en ouvrant le navigateur — sur son
 * propre site.
 *
 * Le domaine Vercel reste autorise : c'est le filet si le domaine
 * personnalise tombe.
 */
const ALLOWED_HOSTS = [
  "draftelyx.fr",
  "www.draftelyx.fr",
  "lol-analytics-kappa.vercel.app",
  // Serveur local, en developpement seulement (voir `urlDeDeveloppement`).
  ...(URL_LOCALE ? [new URL(URL_LOCALE).hostname] : []),
];

/** Hote affiche a l'utilisateur dans l'ecran hors ligne. */
const ALLOWED_HOST = ALLOWED_HOSTS[0];

/**
 * ⚠️ Compare l'hote SANS le port et en minuscules. `URL.host` inclut le
 * port quand il est explicite, donc une comparaison brute laisserait
 * passer un `draftelyx.fr:8080` hostile et refuserait un lien legitime.
 */
function estHoteAutorise(host) {
  const nu = String(host).toLowerCase().split(":")[0];
  return ALLOWED_HOSTS.includes(nu);
}

/**
 * Builds the DRAFTELYX profile URL for a detected LoL account.
 * @param {{regionSlug: string, gameName: string, tagLine: string}} profile
 */
function profileUrlFor(profile) {
  const handle = encodeURIComponent(`${profile.gameName}-${profile.tagLine}`);
  return `${TARGET_URL}profile/${profile.regionSlug}/${handle}`;
}

/**
 * La page du Draft Assistant.
 *
 * ⚠️ Elle ne porte AUCUN parametre de joueur : la session de champion
 * select arrive par IPC, pas par l'URL. Y mettre un pseudo n'aurait
 * servi a rien et aurait expose le Riot ID dans l'historique.
 */
const ASSISTANT_URL = `${TARGET_URL}assistant`;

/**
 * La page du mode live.
 *
 * ⚠️ Comme `ASSISTANT_URL`, elle ne porte AUCUN parametre de joueur :
 * la page resout l'identite par le pont LCU. Y mettre un Riot ID
 * l'exposerait dans l'historique de navigation sans rien apporter.
 */
const LIVE_URL = `${TARGET_URL}live`;

/**
 * Phases pendant lesquelles le joueur est EN PARTIE.
 *
 * ⚠️ MIROIR DELIBERE de `PHASES_EN_PARTIE` dans
 * `hooks/use-desktop-gameflow.ts` du depot web. Les deux listes
 * doivent rester identiques : si l'une considere `Reconnect` comme une
 * partie et l'autre non, l'application navigue vers un ecran qui
 * affiche « en attente d'une partie ».
 *
 * `Reconnect` en fait partie, et c'est voulu : un joueur qui a perdu
 * la connexion est toujours dans sa partie. `GameStart` aussi -- la
 * partie est lancee, le chargement n'est pas termine, et c'est le bon
 * moment pour preparer l'ecran plutot qu'apres.
 */
const PHASES_EN_PARTIE = new Set(["GameStart", "InProgress", "Reconnect"]);

// Single-instance lock — launching the app twice just focuses the existing
// window instead of spinning up a second Electron process.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {LcuConnector | null} */
let lcu = null;
/** @type {import('./lcu').LcuProfile | null} */
let lastLcuProfile = null;
/** Last seen champ select snapshot (so the renderer can ask "what's active right now ?"). */
let lastChampSelect = null;
/** Derniere phase de jeu connue. `null` = inconnue (voir `lcu.js`). */
let lastGameflowPhase = null;
/**
 * Did we already auto-navigate for the current LCU session ?
 *
 * ⚠️ Vrai d'emblee quand l'agent World of Tanks a ouvert l'application
 * (`--wot`) : elle doit rester sur l'ecran World of Tanks, et non
 * sauter au profil League parce que ce client tourne aussi. Sans ce
 * drapeau, rien ne change.
 */
let autoNavigatedOnce = DRAPEAUX.sectionWot || DRAPEAUX_WOWS.section;
/**
 * Avons-nous deja navigue vers l'assistant pour CE champion select ?
 *
 * ⚠️ VERROU DISTINCT de `autoNavigatedOnce`, et remis a zero a la fin
 * de chaque draft. Raison : `champ-select` est emis a CHAQUE
 * changement (un ban, un hover, un pick), soit des dizaines de fois
 * par draft. Sans verrou, chaque evenement relancerait un `loadURL`
 * et la page se rechargerait en boucle, perdant l'etat a chaque fois.
 *
 * Il ne peut PAS etre fusionne avec `autoNavigatedOnce` : celui-ci ne
 * doit partir qu'une fois par session de client, alors que celui-ci
 * doit repartir a chaque nouveau draft.
 */
let navigueAssistantPourCeDraft = false;

/**
 * Avons-nous deja navigue vers le mode live pour CETTE partie ?
 *
 * ⚠️ TROISIEME VERROU, ET IL EN FAUT UN TROISIEME. `gameflow-phase`
 * n'est pas emis une fois par partie : le LCU renvoie la phase a
 * chaque transition, et `InProgress` peut revenir -- notamment apres
 * un `Reconnect`. Sans verrou, chaque reemission rechargerait la page
 * et effacerait la grille affichee.
 *
 * Il ne peut etre fusionne ni avec `autoNavigatedOnce` (une fois par
 * session de client) ni avec `navigueAssistantPourCeDraft` (une fois
 * par draft) : une session de client contient plusieurs parties, et un
 * draft precede la partie qu'il prepare.
 *
 * Remis a zero quand la phase quitte l'ensemble des phases de jeu,
 * c'est-a-dire quand la partie est terminee.
 */
let navigueLivePourCettePartie = false;

/**
 * Resolue quand la fenetre a FINI de charger l'accueil.
 *
 * ⚠️ CORRIGE LE 7 DECEMBRE 2026 -- la navigation automatique vers le
 * profil ne se produisait jamais quand le client League tournait DEJA
 * au lancement de l'application.
 *
 * Cause : `app.whenReady()` appelle `createWindow()` puis `startLcu()`
 * dans la foulee, et `LcuConnector.start()` declenche un `tick()`
 * IMMEDIAT. Les deux `loadURL` -- accueil puis profil -- partaient donc
 * a quelques millisecondes d'intervalle. Electron abandonne alors une
 * des deux navigations (`did-fail-load` avec `errorCode -3`), et c'est
 * en pratique celle du profil qui se perdait.
 *
 * Le defaut ne se voyait PAS en lancant League apres l'application :
 * la fenetre avait eu le temps de charger. Il ne se voyait que dans le
 * cas le plus courant -- le client deja ouvert.
 */
let premierChargementTermine = null;

/**
 * Journal de diagnostic.
 *
 * ⚠️ ECRIT DANS UN FICHIER, et pas seulement dans la console.
 *
 * Une application empaquetee n'a pas de console visible : `console.log`
 * seul laissait l'utilisateur sans aucun moyen de dire POURQUOI la
 * detection avait echoue. Le fichier vit a cote des donnees de
 * l'application (`%APPDATA%/DRAFTELYX/draftelyx.log`) et se lit sans
 * outil.
 *
 * ⚠️ Il n'est PAS envoye au site. Elargir `window.rift` changerait le
 * contrat partage avec `lib/desktop/rift-bridge.ts` cote web, et
 * casserait le pont de toute version deja installee.
 *
 * Aucune donnee personnelle n'y entre : un Riot ID et une region, que
 * le joueur affiche lui-meme publiquement.
 */
const CHEMIN_JOURNAL = path.join(app.getPath("userData"), "draftelyx.log");
const TAILLE_MAX_JOURNAL = 512 * 1024; // 512 Ko

function journal(message) {
  const ligne = `${new Date().toISOString()} ${message}
`;
  console.log(`[draftelyx] ${ligne.trim()}`);
  try {
    // Rotation simple : au-dela de 512 Ko on repart de zero. Sans cela
    // le fichier grossirait indefiniment sur une machine allumee en
    // permanence.
    if (
      fs.existsSync(CHEMIN_JOURNAL) &&
      fs.statSync(CHEMIN_JOURNAL).size > TAILLE_MAX_JOURNAL
    ) {
      fs.writeFileSync(CHEMIN_JOURNAL, "");
    }
    fs.appendFileSync(CHEMIN_JOURNAL, ligne);
  } catch {
    // Un journal qui echoue ne doit jamais empecher l'application de
    // fonctionner.
  }
}

function createWindow() {
  // Ouverte par le lancement du jeu : pas sur l'ecran ou il tourne. Jeu
  // sur l'ecran principal, ou ecran inconnu : le plus grand des autres.
  // Jeu vu sur un autre ecran par l'agent : l'ecran principal, c'est-a-
  // dire le placement ordinaire (demande du proprietaire).
  const taille = { width: 1440, height: 900 };
  const minimum = { width: 1024, height: 640 };
  const avecLeJeu = DRAPEAUX.sectionWot || DRAPEAUX_WOWS.section;
  const cadre = avecLeJeu && !DRAPEAUX.jeuSurEcranSecondaire
    ? cadreHorsEcranPrincipal(screen.getAllDisplays(), screen.getPrimaryDisplay().id, taille, minimum)
    : null;
  mainWindow = new BrowserWindow({
    ...taille,
    ...(cadre ?? {}),
    minWidth: minimum.width,
    minHeight: minimum.height,
    frame: true,
    fullscreen: false,
    center: !cadre,
    backgroundColor: "#0b0f17",
    show: false,
    autoHideMenuBar: true,
    title: "DRAFTELYX",
    /**
     * ⚠️ Necessaire EN PLUS de l'icone declaree dans `build`.
     *
     * `build.win.icon` habille l'EXECUTABLE et les raccourcis. Elle ne
     * dit rien de la FENETRE : sans cette ligne, l'application affiche
     * l'icone Electron par defaut dans la barre des taches et dans
     * Alt+Tab pendant toute son execution.
     *
     * `path.join(__dirname, ...)` et non un chemin relatif : une fois
     * empaquetee, l'application s'execute depuis l'archive asar, ou le
     * repertoire courant n'est pas celui du code.
     */
    icon: path.join(__dirname, "build", "icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });

  Menu.setApplicationMenu(null);

  mainWindow.once("ready-to-show", () => {
    // Deux ecrans d'echelles differentes : Windows peut avoir applique a
    // la creation l'echelle de l'ecran principal. Redonner le cadre une
    // fois la fenetre sur son ecran le corrige ; sinon c'est sans effet.
    if (cadre) mainWindow?.setBounds(cadre);
    // Ouverte par l'agent en mode « reduite » : elle ne doit pas passer
    // devant le jeu qui vient de demarrer.
    if (DRAPEAUX.sectionWot && DRAPEAUX.reduite) mainWindow?.minimize();
    // World of Warships : sur l'autre ecran sans prendre la main au jeu, ou
    // dans la barre des taches s'il n'y a qu'un ecran.
    else if (DRAPEAUX_WOWS.section) {
      if (cadre || DRAPEAUX.jeuSurEcranSecondaire) mainWindow?.showInactive();
      else mainWindow?.minimize();
    }
    else mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url).catch(() => {});
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    try {
      const parsed = new URL(url);
      if (!estHoteAutorise(parsed.host)) {
        event.preventDefault();
        shell.openExternal(url).catch(() => {});
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on(
    "did-fail-load",
    (_e, errorCode, errorDescription, validatedURL) => {
      if (errorCode === -3) return; // user-initiated abort
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>DRAFTELYX — hors ligne</title><style>
        :root{color-scheme:dark}
        body{margin:0;height:100vh;display:grid;place-items:center;background:#0b0f17;color:#e2e8f0;font-family:system-ui,Segoe UI,Roboto,sans-serif}
        .card{max-width:480px;text-align:center;padding:40px 32px;border-radius:16px;background:#111827;border:1px solid #1f2937}
        h1{margin:0 0 12px;font-size:22px;letter-spacing:-.02em}
        p{margin:0 0 24px;color:#94a3b8;line-height:1.5}
        button{padding:10px 18px;border-radius:8px;border:1px solid #334155;background:#1f2937;color:#e2e8f0;cursor:pointer;font-size:13px}
        button:hover{background:#334155}
        code{font-family:ui-monospace,Consolas,monospace;background:#0b0f17;padding:2px 6px;border-radius:4px;color:#94a3b8}
      </style></head><body><div class="card">
        <h1>Connexion impossible</h1>
        <p>DRAFTELYX n'a pas pu joindre <code>${ALLOWED_HOST}</code>. Vérifie ta connexion internet puis réessaie.</p>
        <button onclick="location.href='${TARGET_URL}'">Réessayer</button>
        <p style="margin-top:24px;font-size:11px;color:#475569">${errorDescription} (${errorCode})</p>
      </div></body></html>`;
      mainWindow?.loadURL(
        "data:text/html;charset=utf-8," + encodeURIComponent(html),
      );
      void validatedURL;
    },
  );

  // ⚠️ La promesse est armee AVANT `loadURL`, sans quoi un chargement
  // tres rapide pourrait se terminer avant qu'on l'ecoute.
  premierChargementTermine = new Promise((resoudre) => {
    mainWindow.webContents.once("did-finish-load", () => resoudre());
    // Filet : si le chargement echoue (hors ligne), on ne bloque pas la
    // navigation automatique indefiniment -- l'ecran « hors ligne »
    // s'affiche, et une detection ulterieure pourra encore naviguer.
    mainWindow.webContents.once("did-fail-load", (_e, code) => {
      if (code !== -3) resoudre();
    });
  });

  mainWindow.loadURL(DRAPEAUX_WOWS.section ? `${TARGET_URL}wows/batailles` : TARGET_URL);

  mainWindow.on("closed", () => {
    mainWindow = null;
    premierChargementTermine = null;
  });
}

app.whenReady().then(() => {
  createWindow();
  startLcu();
  // World of Tanks : agent de surveillance et pont vers la page. La
  // fenetre et la promesse sont passees par des FONCTIONS, pour la meme
  // raison que plus bas : elles peuvent etre recreees.
  //
  // ⚠️ SEULEMENT SI CE PROCESSUS TIENT LE VERROU. Un second lancement
  // passe par ici avant de se fermer : sans ce garde, il se connectait
  // lui aussi a l'agent pendant un instant (constate a l'essai du
  // 9 decembre 2026 : « agent joint » ecrit deux fois).
  if (gotLock) brancherWot({
    app,
    ipcMain,
    journal,
    fenetre: () => mainWindow,
    urlCible: TARGET_URL,
    estHoteAutorise,
    premierChargement: () => premierChargementTermine,
  });
  // World of Warships : lecture et archive des replays, ouverture avec le jeu.
  if (gotLock) brancherWows({
    app,
    ipcMain,
    journal,
    fenetre: () => mainWindow,
    estHoteAutorise,
    ouvrirDossier: (chemin) => shell.openPath(chemin),
    // Page Matchmaking a chaque bataille : la fenetre change de page la ou
    // elle est, sans passer devant le jeu ni sortir de la barre des taches.
    ouvrirPage(page) {
      const contenu = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
      const adresse = `${TARGET_URL}${page}`;
      if (!contenu || contenu.getURL().split(/[?#]/)[0].replace(/\/$/, "") === adresse) return;
      contenu.loadURL(adresse).catch(() => {});
    },
    urlCible: TARGET_URL,
    aller: (adresse, options) => session.defaultSession.fetch(adresse, options),
    // Mods publies dans le depot de l'application : sans la session, donc sans cookie.
    allerMods: (adresse, options) => fetch(adresse, options),
  });
  // F1 Manager 2024 : nos paks de mods, poses et retires jeu ferme.
  if (gotLock) brancherF1m({ app, ipcMain, journal, estHoteAutorise });
  // Diablo 4 : donnees de reference embarquees et build actif (hors jeu).
  if (gotLock) brancherD4({ app, ipcMain, journal, estHoteAutorise });
  // Diablo 4 : overlay en jeu (Phase 3) — fenetre externe au premier
  // plan, avertissement avant la premiere activation, raccourcis.
  if (gotLock) {
    brancherOverlayD4({
      app,
      ipcMain,
      journal,
      estHoteAutorise,
      electron: { BrowserWindow, globalShortcut, screen },
    });
  }

  // ============================================================
  // MISE A JOUR -- notifier, ne pas imposer
  // ============================================================
  //
  // Demande du proprietaire du 7 decembre 2026. L'application
  // verifie, telecharge en fond, puis DEMANDE avant d'installer :
  // elle n'est pas signee, et du code non signe ne doit pas
  // s'installer en silence. Voir `maj.js`.
  //
  // ⚠️ La fenetre est passee par une FONCTION, pas par valeur :
  // `mainWindow` peut etre recreee (evenement `activate`) entre ce
  // branchement et la fin du telechargement. Capturer la reference
  // ici pointerait sur une fenetre detruite.
  brancherMiseAJour({ journal, fenetre: () => mainWindow, ipcMain, estHoteAutorise });

  globalShortcut.register("F11", () => {
    if (!mainWindow) return;
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
  });
  globalShortcut.register("CommandOrControl+R", () => {
    mainWindow?.webContents.reload();
  });
  if (!app.isPackaged) {
    globalShortcut.register("CommandOrControl+Shift+I", () => {
      mainWindow?.webContents.toggleDevTools();
    });
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

/**
 * Starts the LCU connector — auto-navigates to the player's DRAFTELYX profile
 * the first time the League client is detected during this app session,
 * and forwards champ select events to the renderer.
 */
function startLcu() {
  lcu = new LcuConnector();

  lcu.on("connected", (profile) => {
    lastLcuProfile = profile;
    journal(
      `client League detecte : ${profile.gameName}#${profile.tagLine} ` +
        `(${profile.platform} -> /${profile.regionSlug})`,
    );
    mainWindow?.webContents.send("rift:lcu-connected", profile);

    if (autoNavigatedOnce) {
      journal("navigation automatique deja faite pour cette session");
      return;
    }
    if (!mainWindow) {
      journal("aucune fenetre : navigation automatique abandonnee");
      return;
    }

    autoNavigatedOnce = true;
    const cible = profileUrlFor(profile);

    // ⚠️ ATTENDRE le premier chargement. Sans cette attente, les deux
    // `loadURL` -- accueil puis profil -- se chevauchent et Electron en
    // abandonne un : voir la note sur `premierChargementTermine`.
    Promise.resolve(premierChargementTermine)
      .then(() => {
        if (!mainWindow) return;
        journal(`navigation automatique vers ${cible}`);
        return mainWindow.loadURL(cible);
      })
      .catch((err) => {
        // Une navigation abandonnee n'est pas une panne : l'utilisateur
        // a pu cliquer ailleurs entre-temps.
        journal(`navigation automatique echouee : ${err?.message || err}`);
      });
  });

  lcu.on("debug", (message) => {
    // ⚠️ Cet evenement etait emis par `lcu.js` et ECOUTE PAR PERSONNE.
    // Toute la chaine de detection etait donc muette : une panne ne
    // laissait aucune trace, nulle part.
    journal(`lcu: ${message}`);
  });

  lcu.on("disconnected", () => {
    journal("client League ferme");
    lastLcuProfile = null;
    lastChampSelect = null;
    // Inconnue, et non « None » : le client est ferme, on ne sait plus.
    lastGameflowPhase = null;
    autoNavigatedOnce = false;
    navigueAssistantPourCeDraft = false;
    mainWindow?.webContents.send("rift:lcu-disconnected");
  });

  // ==================================================================
  // EVENEMENTS DE PARTIE -- JOURNALISES DEPUIS LE 8 DECEMBRE 2026
  // ==================================================================
  //
  // ⚠️ DEFAUT DIAGNOSTIQUE CORRIGE ICI. Ces trois branches etaient les
  // SEULES a ne rien journaliser : `connected`, `debug` et
  // `disconnected` ecrivaient dans le journal, les evenements de partie
  // non.
  //
  // Consequence mesuree le 7 decembre 2026 : le proprietaire lance une
  // partie, l'application ne reagit pas, et le journal ne contient
  // AUCUNE trace -- ni succes, ni echec. Impossible de distinguer
  // « l'evenement n'est jamais arrive » de « il est arrive et la page
  // ne l'a pas traite ». Le diagnostic etait donc impossible, et toute
  // correction aurait repose sur une hypothese.
  //
  // C'est le meme defaut que celui corrige pour `debug` juste au-dessus
  // -- emis, mais ecoute par personne -- un cran plus loin dans la
  // chaine.
  //
  // ------------------------------------------------------------------
  // POURQUOI JOURNALISER L'ECHEC DE LIVRAISON, ET PAS SEULEMENT L'ENVOI
  // ------------------------------------------------------------------
  //
  // `mainWindow?.webContents.send()` ne rend RIEN et ne jette RIEN. Si
  // la fenetre est absente, detruite, ou en cours de navigation, le
  // message part dans le vide sans un mot. Or l'application navigue
  // automatiquement vers le profil quelques secondes apres la
  // detection du client : un champ select qui tombe pendant cette
  // fenetre est perdu, en silence.
  //
  // `envoyerAuRenderer` rend donc un booleen, et le journal dit
  // laquelle des deux choses s'est produite. Sans cette distinction,
  // les deux pannes se ressemblent dans le journal.
  const envoyerAuRenderer = (canal, charge) => {
    const fenetre = mainWindow;
    if (!fenetre || fenetre.isDestroyed()) return false;
    const contenu = fenetre.webContents;
    if (!contenu || contenu.isDestroyed()) return false;
    try {
      // `isLoading()` n'est PAS une garantie de livraison : le canal est
      // pret des que le preload a tourne. On ne bloque donc pas
      // l'envoi, on le signale -- un faux negatif couterait un
      // evenement, ce qui est pire qu'une ligne de journal en trop.
      contenu.send(canal, charge);
      return true;
    } catch (err) {
      journal(`envoi ${canal} echoue : ${err?.message || err}`);
      return false;
    }
  };

  lcu.on("champ-select", (session) => {
    lastChampSelect = session;
    // On journalise la FORME, pas le contenu : le poste assigne et le
    // nombre de picks suffisent au diagnostic. Les `puuid` et
    // `summonerId` des neuf autres joueurs n'ont rien a faire dans un
    // journal -- ce sont des donnees personnelles de tiers.
    const poste = session?.me?.assignedPosition || "non-assigne";
    const picks = (session?.myTeam || []).filter((p) => p.championId > 0).length;
    const phase = session?.phase || "?";
    const livre = envoyerAuRenderer("rift:champ-select", session);
    journal(
      `champ select : phase=${phase} poste=${poste} picks=${picks}/5` +
        (livre ? "" : " ⚠️ NON LIVRE (pas de fenetre prete)"),
    );

    // ==============================================================
    // NAVIGATION VERS L'ASSISTANT -- AJOUTEE LE 8 DECEMBRE 2026
    // ==============================================================
    //
    // Defaut rapporte par le proprietaire : « l'assistant n'a pas
    // detecte en automatique le selec pick et est reste sur mon profil
    // au lieu de m'emmener sur la page de l'assistant draft ».
    //
    // Cause : la SEULE navigation automatique etait accrochee a
    // `connected` -- la detection du client League -- et verrouillee
    // par `autoNavigatedOnce`. Elle partait donc une fois, vers le
    // profil, et plus jamais. Le champion select, lui, ne declenchait
    // AUCUNE navigation : l'overlay etait le seul rendu prevu.
    //
    // ⚠️ POURQUOI NE PAS SE FIER A L'OVERLAY SEUL. Il se superpose a la
    // page courante ; s'il echoue a s'afficher, le joueur n'a plus
    // rien. Une vraie page est un second chemin vers la meme
    // information, qui ne depend d'aucune superposition.
    if (navigueAssistantPourCeDraft) return;

    // ⚠️ LA PARTIE PRIME SUR LE DRAFT. `champ-select` peut arriver
    // APRES `GameStart` : le LCU emet parfois un dernier instantane de
    // session une fois la partie lancee, et `champ-select-end` vient
    // de rearmer le verrou ci-dessus. Sans ce garde, cet evenement
    // tardif renaviguerait vers l'assistant et ANNULERAIT la bascule
    // vers le mode live -- exactement le defaut qu'on corrige.
    //
    // L'assistant ne sert plus a rien une fois les champions
    // verrouilles : aucun pick n'est plus possible.
    if (PHASES_EN_PARTIE.has(lastGameflowPhase)) {
      journal(
        `champ select ignore : partie deja en cours (${lastGameflowPhase})`,
      );
      return;
    }

    if (!mainWindow || mainWindow.isDestroyed()) {
      journal("champ select : aucune fenetre, navigation assistant ignoree");
      return;
    }

    navigueAssistantPourCeDraft = true;

    // Meme precaution que pour le profil : attendre le premier
    // chargement, sans quoi deux `loadURL` se chevauchent et Electron
    // en abandonne un.
    Promise.resolve(premierChargementTermine)
      .then(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        journal(`navigation automatique vers ${ASSISTANT_URL}`);
        return mainWindow.loadURL(ASSISTANT_URL);
      })
      .catch((err) => {
        // ⚠️ On REARME le verrou : un echec ne doit pas condamner le
        // reste du draft. Le prochain evenement -- un ban, un pick --
        // reessaiera.
        navigueAssistantPourCeDraft = false;
        journal(`navigation assistant echouee : ${err?.message || err}`);
      });
  });

  lcu.on("champ-select-end", () => {
    lastChampSelect = null;
    // ⚠️ SANS CETTE REMISE A ZERO, la navigation vers l'assistant
    // n'aurait lieu qu'au PREMIER draft suivant le lancement de
    // l'application : tous les suivants resteraient sur la page
    // courante. Le verrou protege d'une boucle pendant un draft, il
    // ne doit pas survivre a sa fin.
    navigueAssistantPourCeDraft = false;
    const livre = envoyerAuRenderer("rift:champ-select-end");
    journal(`champ select termine${livre ? "" : " ⚠️ NON LIVRE"}`);
  });

  lcu.on("gameflow-phase", (phase) => {
    lastGameflowPhase = phase;
    const livre = envoyerAuRenderer("rift:gameflow-phase", phase);
    // `InProgress` est LA phase qui dit « la partie a commence ». C'est
    // l'evenement dont l'absence etait invisible : on le marque pour
    // qu'un `grep InProgress` sur le journal reponde en une commande.
    const marque = phase === "InProgress" ? " [PARTIE EN COURS]" : "";
    journal(
      `phase de jeu : ${phase ?? "inconnue"}${marque}` +
        (livre ? "" : " ⚠️ NON LIVRE (pas de fenetre prete)"),
    );

    // ==============================================================
    // NAVIGATION VERS LE MODE LIVE -- AJOUTEE LE 8 DECEMBRE 2026
    // ==============================================================
    //
    // Defaut rapporte par le proprietaire : « pas pour le live ou du
    // moins pas de bascule automatique vers l'assistant live ».
    //
    // Cause : ce gestionnaire JOURNALISAIT la phase et la diffusait au
    // renderer, mais ne NAVIGUAIT jamais. La seule navigation
    // automatique etait celle du champion select, ajoutee le meme
    // jour. L'application restait donc sur l'assistant de draft
    // pendant toute la partie -- un ecran qui ne sert plus a rien une
    // fois les champions verrouilles.
    //
    // ⚠️ Le correctif ne se limitait PAS a ce fichier : il n'existait
    // aucune page vers laquelle naviguer. `/live` a ete creee avec lui.
    if (!PHASES_EN_PARTIE.has(phase)) {
      // ⚠️ REMISE A ZERO ICI, et non sur une phase precise. Les phases
      // de fin sont multiples (`WaitingForStats`, `PreEndOfGame`,
      // `EndOfGame`, `None`, `Lobby`...) et Riot en ajoute. Tester
      // leur absence de l'ensemble des phases de jeu couvre les
      // futures sans avoir a les enumerer.
      navigueLivePourCettePartie = false;
      return;
    }

    if (navigueLivePourCettePartie) return;
    if (!mainWindow || mainWindow.isDestroyed()) {
      journal("partie en cours : aucune fenetre, navigation live ignoree");
      return;
    }

    navigueLivePourCettePartie = true;

    // Meme precaution que pour l'assistant : attendre le premier
    // chargement, sans quoi deux `loadURL` se chevauchent et Electron
    // en abandonne un (`did-fail-load`, code -3).
    Promise.resolve(premierChargementTermine)
      .then(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        journal(`navigation automatique vers ${LIVE_URL}`);
        return mainWindow.loadURL(LIVE_URL);
      })
      .catch((err) => {
        // ⚠️ On REARME le verrou : un echec ne doit pas condamner toute
        // la partie. La prochaine transition de phase reessaiera.
        navigueLivePourCettePartie = false;
        journal(`navigation live echouee : ${err?.message || err}`);
      });
  });

  lcu.start();
}

ipcMain.handle("rift:get-lcu-profile", () => lastLcuProfile);
ipcMain.handle("rift:get-champ-select", () => lastChampSelect);
/**
 * Phase de jeu courante, a la demande.
 *
 * ⚠️ AJOUTE LE 8 DECEMBRE 2026. Le pont n'exposait AUCUN moyen de
 * demander la phase : seules les transitions etaient diffusees. Une page
 * chargee pendant une partie deja en cours restait donc sans information
 * jusqu'a la fin de cette partie.
 *
 * On relit le LCU plutot que de rendre la valeur memorisee : si le
 * WebSocket a manque une transition, la memoire est perimee alors que
 * le client, lui, connait la verite. Le repli sur `lastGameflowPhase`
 * couvre le cas ou la lecture echoue.
 */
ipcMain.handle("rift:get-gameflow-phase", async () => {
  if (!lcu) return null;
  const lue = await lcu.fetchGameflowPhase();
  return lue ?? lastGameflowPhase;
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  lcu?.stop();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
