// =====================================================================
// DRAFTELYX — Desktop wrapper
// =====================================================================
// Loads the Vercel-deployed Next.js app in a windowed Chromium view.
// Acts as a thin shell : no server-side logic, no auth, just a Chromium
// view onto the live web app, plus an LCU bridge for live LoL events.

const { app, BrowserWindow, Menu, shell, globalShortcut, ipcMain } = require("electron");
const path = require("node:path");
const { LcuConnector } = require("./lcu");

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
const TARGET_URL = "https://draftelyx.fr/";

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
/** Did we already auto-navigate for the current LCU session ? */
let autoNavigatedOnce = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    frame: true,
    fullscreen: false,
    center: true,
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
    mainWindow?.show();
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

  mainWindow.loadURL(TARGET_URL);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();
  startLcu();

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
    mainWindow?.webContents.send("rift:lcu-connected", profile);
    if (!autoNavigatedOnce && mainWindow) {
      autoNavigatedOnce = true;
      mainWindow.loadURL(profileUrlFor(profile));
    }
  });

  lcu.on("disconnected", () => {
    lastLcuProfile = null;
    lastChampSelect = null;
    autoNavigatedOnce = false;
    mainWindow?.webContents.send("rift:lcu-disconnected");
  });

  lcu.on("champ-select", (session) => {
    lastChampSelect = session;
    mainWindow?.webContents.send("rift:champ-select", session);
  });

  lcu.on("champ-select-end", () => {
    lastChampSelect = null;
    mainWindow?.webContents.send("rift:champ-select-end");
  });

  lcu.on("gameflow-phase", (phase) => {
    mainWindow?.webContents.send("rift:gameflow-phase", phase);
  });

  lcu.start();
}

ipcMain.handle("rift:get-lcu-profile", () => lastLcuProfile);
ipcMain.handle("rift:get-champ-select", () => lastChampSelect);

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  lcu?.stop();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
