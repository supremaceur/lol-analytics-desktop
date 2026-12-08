// =====================================================================
// LCU (League Client Update) connector — Phase 1 + 2
// =====================================================================
//
// The LCU is a local HTTPS server the LoL client starts on launch.
// It listens on `https://127.0.0.1:RANDOM_PORT` with HTTP Basic auth
// (user="riot", password=random) using a self-signed certificate.
//
// Connection details are dumped in a lockfile next to the client exe :
//   C:\Riot Games\League of Legends\lockfile
//
// Lockfile format (colon-separated, single line) :
//   <processName>:<pid>:<port>:<password>:<protocol>
//
// This connector :
//   - Polls the lockfile every 3s to detect client start / restart / shutdown
//   - On detection : authenticates against the LCU, fetches the current
//     summoner (puuid, gameName, tagLine) + region, and opens a WebSocket
//   - Emits `connected` / `disconnected` events with the resolved profile
//   - Emits `champ-select` events whenever the champ select session updates
//     (or `champ-select-end` when it disappears)
//
// TLS note : the LCU cert is self-signed by Riot. Since the connection is
// strictly local (127.0.0.1), we accept self-signed certs without risk.

const fs = require("node:fs");
const path = require("node:path");
const https = require("node:https");
const { EventEmitter } = require("node:events");
const WebSocket = require("ws");

const LOCKFILE_PATHS = [
  "C:\\Riot Games\\League of Legends\\lockfile",
  path.join(process.env.LOCALAPPDATA || "", "Riot Games\\League of Legends\\lockfile"),
];

const POLL_INTERVAL_MS = 3000;
const REQUEST_TIMEOUT_MS = 5000;
const WS_RECONNECT_DELAY_MS = 5000;

// Riot platform → RIFT URL slug (must match lib/riot/regions.ts in the web app).
const PLATFORM_TO_SLUG = {
  EUW1: "euw",
  EUN1: "eun",
  NA1: "na",
  KR: "kr",
  JP1: "jp",
  BR1: "br",
  LA1: "lan",
  LA2: "las",
  OC1: "oce",
  TR1: "tr",
  RU: "ru",
  PH2: "ph",
  SG2: "sg",
  TH2: "th",
  TW2: "tw",
  VN2: "vn",
};

/**
 * @typedef {object} LcuCredentials
 * @property {number} port
 * @property {string} password
 * @property {string} protocol
 */

/**
 * @typedef {object} LcuProfile
 * @property {string} puuid
 * @property {string} gameName
 * @property {string} tagLine
 * @property {string} platform   - Riot platform (EUW1, NA1, ...)
 * @property {string} regionSlug - RIFT URL slug (euw, na, ...)
 * @property {number} summonerLevel
 */

class LcuConnector extends EventEmitter {
  constructor() {
    super();
    /** @type {LcuCredentials | null} */
    this.creds = null;
    /** @type {LcuProfile | null} */
    this.profile = null;
    this.pollTimer = null;
    this.lastLockfileContent = null;
    /** @type {WebSocket | null} */
    this.ws = null;
    this.wsReconnectTimer = null;
    /** Currently known champ select session (null when none). */
    this.lastChampSelect = null;
    /**
     * Derniere phase de jeu connue (`null` tant qu'on n'a rien vu).
     *
     * ⚠️ `null` et `"None"` ne veulent PAS dire la meme chose : `null`
     * signifie « on ne sait pas encore », `"None"` signifie « le client
     * dit explicitement qu'il n'y a pas de partie ». Confondre les deux
     * ferait affirmer « pas en partie » sans preuve.
     */
    this.lastGameflowPhase = null;
  }

  start() {
    if (this.pollTimer) return;
    void this.tick();
    this.pollTimer = setInterval(() => void this.tick(), POLL_INTERVAL_MS);
  }

  stop() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.closeWs();
  }

  async tick() {
    const content = readLockfile();
    if (content === this.lastLockfileContent) return; // no change
    this.lastLockfileContent = content;

    if (!content) {
      if (this.profile || this.creds) {
        this.creds = null;
        this.profile = null;
        this.closeWs();
        this.emit("disconnected");
      }
      return;
    }

    const creds = parseLockfile(content);
    if (!creds) return;
    this.creds = creds;

    try {
      const summoner = await this.lcuRequest("/lol-summoner/v1/current-summoner");
      if (!summoner || !summoner.puuid) {
        // ⚠️ Le lockfile existe des que le client DEMARRE, bien avant que
        // le joueur soit connecte. Il faut donc re-essayer au tick
        // suivant -- d'ou la reinitialisation ci-dessous.
        this.emit("debug", "pas encore connecte au client, nouvel essai");
        this.lastLockfileContent = null;
        return;
      }
      const platformId = await this.fetchPlatformId();
      /** @type {LcuProfile} */
      const profile = {
        puuid: summoner.puuid,
        gameName: summoner.gameName || summoner.displayName || "",
        tagLine: summoner.tagLine || "",
        platform: platformId,
        regionSlug: PLATFORM_TO_SLUG[platformId] || "euw",
        summonerLevel: summoner.summonerLevel || 0,
      };

      if (!profile.gameName || !profile.tagLine) {
        // ⚠️ DEFAUT CORRIGE LE 7 DECEMBRE 2026 -- cette sortie etait
        // DEFINITIVE, pas temporaire.
        //
        // `tick()` commence par `if (content === this.lastLockfileContent)
        // return;`. Or le lockfile ne change PLUS une fois le client
        // demarre. Sortir ici sans rien reinitialiser gelait donc la
        // detection jusqu'au redemarrage du client : le Riot ID se
        // resolvait quelques secondes plus tard, mais plus personne ne
        // regardait.
        //
        // Remettre `lastLockfileContent` a `null` force une nouvelle
        // tentative complete au tick suivant (3 s).
        this.emit("debug", "riot id pas encore resolu, nouvel essai");
        this.lastLockfileContent = null;
        return;
      }
      const changed =
        !this.profile || this.profile.puuid !== profile.puuid;
      this.profile = profile;
      if (changed) this.emit("connected", profile);

      // Open WS for live champ select tracking. Safe to call repeatedly
      // (no-op if already open with same creds).
      this.openWs();
    } catch (err) {
      // Client encore en demarrage. ⚠️ Meme raison que ci-dessus : sans
      // reinitialiser, l'echec serait definitif et non « au prochain
      // tick » comme le disait l'ancien commentaire.
      this.emit("debug", `requete lcu echouee: ${err?.message || err}`);
      this.lastLockfileContent = null;
    }
  }

  /**
   * Resout la plateforme Riot (EUW1, NA1...).
   *
   * ⚠️ LE PREMIER POINT D'ENTREE REPOND 404 DEPUIS AU MOINS LE
   * 7 DECEMBRE 2026 : `Could not find the namespace "LoginDataPacket"`.
   * Riot l'a retire. Mesure sur un client reel ce jour-la.
   *
   * Le repli `/riotclient/region-locale` fonctionne, lui, et rend
   * `{ region: "EUW", ... }`. Il est donc essaye EN PREMIER depuis cette
   * correction : interroger d'abord un point mort ajoutait une requete
   * et un aller-retour a chaque detection, pour rien.
   *
   * L'ancien point d'entree est CONSERVE en second : s'il revient, il
   * rend la plateforme exacte (`EUW1`) la ou `region-locale` ne donne
   * que la region (`EUW`), qu'il faut traduire par une table.
   *
   * ⚠️ Les echecs ne sont plus avales en silence : chacun emet
   * `debug`, desormais ECOUTE par `main.js`. Avant cette correction,
   * les deux `catch {}` etaient vides -- une panne de resolution ne
   * laissait aucune trace.
   */
  async fetchPlatformId() {
    try {
      const data = await this.lcuRequest("/riotclient/region-locale");
      if (data && data.region) {
        const map = {
          EUW: "EUW1", EUNE: "EUN1", NA: "NA1", KR: "KR", JP: "JP1",
          BR: "BR1", LAN: "LA1", LAS: "LA2", OCE: "OC1", TR: "TR1",
          RU: "RU", PH: "PH2", SG: "SG2", TH: "TH2", TW: "TW2", VN: "VN2",
        };
        const plateforme = map[data.region];
        if (plateforme) return plateforme;
        this.emit("debug", `region inconnue: ${data.region}`);
      }
    } catch (err) {
      this.emit("debug", `region-locale indisponible: ${err?.message || err}`);
    }

    // Second essai : l'ancien point d'entree. 404 depuis decembre 2026,
    // mais s'il revient il rend la plateforme EXACTE (EUW1), sans passer
    // par la table ci-dessus.
    try {
      const data = await this.lcuRequest(
        "/lol-platform-config/v1/namespaces/LoginDataPacket/platformId",
      );
      if (typeof data === "string") return data.replace(/"/g, "");
      if (data && typeof data === "object" && data.platformId) {
        return data.platformId;
      }
    } catch (err) {
      this.emit("debug", `platformId indisponible: ${err?.message || err}`);
    }

    // ⚠️ DERNIER RECOURS, et il est FAUX pour tout joueur hors Europe
    // de l'Ouest. Il vaut mieux qu'une navigation vers une mauvaise
    // region qu'aucune navigation -- mais le journal doit le dire.
    this.emit("debug", "plateforme non resolue, repli sur EUW1");
    return "EUW1";
  }

  /**
   * Authenticated request to the local LCU. Always GET (we only read).
   * @param {string} pathname
   * @returns {Promise<any>}
   */
  lcuRequest(pathname) {
    if (!this.creds) return Promise.reject(new Error("no credentials"));
    const { port, password } = this.creds;
    const authHeader =
      "Basic " + Buffer.from(`riot:${password}`).toString("base64");

    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: "127.0.0.1",
          port,
          path: pathname,
          method: "GET",
          headers: {
            Authorization: authHeader,
            Accept: "application/json",
          },
          rejectUnauthorized: false,
          timeout: REQUEST_TIMEOUT_MS,
        },
        (res) => {
          let body = "";
          res.setEncoding("utf-8");
          res.on("data", (chunk) => (body += chunk));
          res.on("end", () => {
            if (res.statusCode && res.statusCode >= 400) {
              reject(new Error(`LCU ${res.statusCode} on ${pathname}`));
              return;
            }
            try {
              resolve(body ? JSON.parse(body) : null);
            } catch {
              resolve(body);
            }
          });
        },
      );
      req.on("error", reject);
      req.on("timeout", () => {
        req.destroy(new Error("LCU request timeout"));
      });
      req.end();
    });
  }

  // -------------------------------------------------------------------
  // WebSocket — live events (champ select, gameflow, etc.)
  // -------------------------------------------------------------------

  openWs() {
    if (!this.creds) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const { port, password } = this.creds;
    const url = `wss://127.0.0.1:${port}`;
    const authHeader = "Basic " + Buffer.from(`riot:${password}`).toString("base64");

    const ws = new WebSocket(url, "wamp", {
      headers: { Authorization: authHeader },
      rejectUnauthorized: false,
    });
    this.ws = ws;

    ws.on("open", () => {
      // Subscribe to champ select session updates.
      // WAMP protocol: [5, "EventName"] is the SUBSCRIBE opcode.
      this.wsSend([5, "OnJsonApiEvent_lol-champ-select_v1_session"]);
      this.wsSend([5, "OnJsonApiEvent_lol-gameflow_v1_gameflow-phase"]);
      // Push an initial snapshot if a champ select is already active when
      // we (re)connect mid-session.
      void this.fetchChampSelectSnapshot();
      // Meme raison pour la phase de jeu : le WebSocket ne rejoue PAS les
      // transitions passees. Sans cette lecture, se brancher pendant une
      // partie en cours laissait la phase inconnue jusqu'a la fin de
      // celle-ci.
      void this.fetchGameflowPhase();
    });

    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString("utf-8"));
      } catch {
        return;
      }
      if (!Array.isArray(msg) || msg.length < 3) return;
      // WAMP event: [8, "EventName", { eventType, uri, data }]
      const [, eventName, payload] = msg;
      if (!payload || typeof payload !== "object") return;
      if (eventName === "OnJsonApiEvent_lol-champ-select_v1_session") {
        this.handleChampSelectEvent(payload);
      } else if (eventName === "OnJsonApiEvent_lol-gameflow_v1_gameflow-phase") {
        // payload.data is a JSON string like "\"ChampSelect\"" or "\"None\""
        const phase = typeof payload.data === "string"
          ? payload.data.replace(/"/g, "")
          : null;
        this.lastGameflowPhase = phase;
        this.emit("gameflow-phase", phase);
        // When leaving champ select, push a clean end event.
        if (phase && phase !== "ChampSelect" && this.lastChampSelect) {
          this.lastChampSelect = null;
          this.emit("champ-select-end");
        }
      }
    });

    ws.on("error", (err) => {
      this.emit("debug", `lcu ws error: ${err?.message || err}`);
    });

    ws.on("close", () => {
      this.ws = null;
      // Reconnect while the client is still running (creds still present).
      if (this.creds && !this.wsReconnectTimer) {
        this.wsReconnectTimer = setTimeout(() => {
          this.wsReconnectTimer = null;
          this.openWs();
        }, WS_RECONNECT_DELAY_MS);
      }
    });
  }

  closeWs() {
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.lastChampSelect = null;
    // ⚠️ La phase redevient INCONNUE, pas « None » : le client est parti,
    // on ne sait plus ou en est le joueur.
    this.lastGameflowPhase = null;
  }

  wsSend(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch (err) {
      this.emit("debug", `lcu ws send failed: ${err?.message || err}`);
    }
  }

  /**
   * Fired on every champ-select-session update (create / update / delete).
   * @param {{eventType: string, data: any, uri: string}} payload
   */
  handleChampSelectEvent(payload) {
    if (payload.eventType === "Delete" || !payload.data) {
      if (this.lastChampSelect) {
        this.lastChampSelect = null;
        this.emit("champ-select-end");
      }
      return;
    }
    const summary = this.summarizeChampSelect(payload.data);
    if (!summary) return;
    this.lastChampSelect = summary;
    this.emit("champ-select", summary);
  }

  /**
   * Best-effort fetch of the current champ select session — used on
   * (re)connect to catch sessions that started before we were watching.
   */
  async fetchChampSelectSnapshot() {
    try {
      const data = await this.lcuRequest("/lol-champ-select/v1/session");
      if (!data) return;
      const summary = this.summarizeChampSelect(data);
      if (summary) {
        this.lastChampSelect = summary;
        this.emit("champ-select", summary);
      }
    } catch {
      // No active champ select — silent.
    }
  }

  /**
   * Lit la phase de jeu courante directement, sans attendre une transition.
   *
   * ============================================================
   * POURQUOI CETTE LECTURE EST NECESSAIRE
   * ============================================================
   *
   * Le WebSocket ne notifie que les CHANGEMENTS. Un client deja en partie
   * quand l'application demarre -- ou quand le WebSocket se reconnecte --
   * n'emettra donc plus rien jusqu'a la fin de la partie.
   *
   * `/lol-gameflow/v1/gameflow-phase` rend l'etat courant a la demande.
   * C'est le pendant de `fetchChampSelectSnapshot`, qui comblait deja ce
   * trou pour la selection des champions.
   *
   * Rend la phase, ou `null` si elle n'a pas pu etre lue.
   */
  async fetchGameflowPhase() {
    try {
      const data = await this.lcuRequest("/lol-gameflow/v1/gameflow-phase");
      // Le point d'entree rend une chaine JSON, soit `"InProgress"`.
      const phase = typeof data === "string" ? data.replace(/"/g, "") : null;
      if (!phase) return null;
      const changement = phase !== this.lastGameflowPhase;
      this.lastGameflowPhase = phase;
      // N'emettre que sur changement reel : relire la meme phase a chaque
      // reconnexion du WebSocket produirait des evenements en double.
      if (changement) this.emit("gameflow-phase", phase);
      return phase;
    } catch (err) {
      this.emit("debug", `gameflow-phase indisponible: ${err?.message || err}`);
      return null;
    }
  }

  /**
   * Reduces the raw LCU champ-select session to the renderer-friendly
   * shape we want to expose. Filters out the noisy internals.
   * @param {any} data
   */
  summarizeChampSelect(data) {
    if (!data || !data.myTeam) return null;
    const localPlayerCellId = data.localPlayerCellId;

    /** @param {any} p */
    const mapPlayer = (p) => ({
      cellId: p.cellId,
      championId: p.championId || p.championPickIntent || 0,
      assignedPosition: (p.assignedPosition || "").toUpperCase() || null,
      summonerId: p.summonerId || null,
      puuid: p.puuid || null,
      spell1Id: p.spell1Id || 0,
      spell2Id: p.spell2Id || 0,
      isLocalPlayer: p.cellId === localPlayerCellId,
    });

    const myTeam = Array.isArray(data.myTeam) ? data.myTeam.map(mapPlayer) : [];
    const theirTeam = Array.isArray(data.theirTeam) ? data.theirTeam.map(mapPlayer) : [];

    const bans = {
      myTeam: (data.bans?.myTeamBans || []).filter((id) => id > 0),
      theirTeam: (data.bans?.theirTeamBans || []).filter((id) => id > 0),
    };

    // Find self position (used by the web overlay to spotlight matchups).
    const me = myTeam.find((p) => p.isLocalPlayer) || null;

    return {
      timer: data.timer || null,
      phase: data.timer?.phase || null,
      localPlayerCellId,
      me,
      myTeam,
      theirTeam,
      bans,
    };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function readLockfile() {
  for (const p of LOCKFILE_PATHS) {
    if (!p) continue;
    try {
      return fs.readFileSync(p, "utf-8");
    } catch {}
  }
  return null;
}

/**
 * @param {string} content
 * @returns {LcuCredentials | null}
 */
function parseLockfile(content) {
  const parts = content.trim().split(":");
  if (parts.length < 5) return null;
  const port = Number(parts[2]);
  const password = parts[3];
  const protocol = parts[4];
  if (!Number.isFinite(port) || !password) return null;
  return { port, password, protocol };
}

module.exports = { LcuConnector };
