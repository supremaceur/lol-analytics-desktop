// Preload bridge — exposed via contextBridge so the web renderer can react
// to LCU events without ever having direct access to Node APIs. The actual
// HTTPS calls to the LCU happen in the main process.

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("rift", {
  isDesktop: true,
  version: "1.2.14",

  lcu: {
    /** Returns the currently connected LoL profile, or null. */
    getProfile: () => ipcRenderer.invoke("rift:get-lcu-profile"),

    /** Returns the active champ select snapshot, or null if none. */
    getChampSelect: () => ipcRenderer.invoke("rift:get-champ-select"),

    /**
     * Phase de jeu courante, lue a la demande.
     *
     * ⚠️ AJOUTE LE 8 DECEMBRE 2026. `onGameflowPhase` ne diffuse que les
     * TRANSITIONS : une page chargee pendant une partie deja en cours
     * n'apprenait rien jusqu'a la fin de celle-ci. C'est le pendant de
     * `getChampSelect`, qui comblait deja ce trou pour la draft.
     *
     * Rend `null` si la phase n'a pas pu etre lue -- « on ne sait pas »,
     * a ne pas confondre avec `"None"` qui signifie « pas de partie ».
     * @returns {Promise<string | null>}
     */
    getGameflowPhase: () => ipcRenderer.invoke("rift:get-gameflow-phase"),

    /**
     * Subscribe to LCU connect events. Returns an unsubscribe function.
     * @param {(profile: object) => void} cb
     */
    onConnected(cb) {
      const handler = (_evt, profile) => cb(profile);
      ipcRenderer.on("rift:lcu-connected", handler);
      return () => ipcRenderer.removeListener("rift:lcu-connected", handler);
    },

    /**
     * Subscribe to LCU disconnect events. Returns an unsubscribe function.
     * @param {() => void} cb
     */
    onDisconnected(cb) {
      const handler = () => cb();
      ipcRenderer.on("rift:lcu-disconnected", handler);
      return () => ipcRenderer.removeListener("rift:lcu-disconnected", handler);
    },

    /**
     * Subscribe to champ select session updates. Fires on every change
     * (picks, bans, hover, timer). Returns an unsubscribe function.
     * @param {(session: object) => void} cb
     */
    onChampSelect(cb) {
      const handler = (_evt, session) => cb(session);
      ipcRenderer.on("rift:champ-select", handler);
      return () => ipcRenderer.removeListener("rift:champ-select", handler);
    },

    /**
     * Subscribe to champ select end events (lobby closed / game starts).
     * @param {() => void} cb
     */
    onChampSelectEnd(cb) {
      const handler = () => cb();
      ipcRenderer.on("rift:champ-select-end", handler);
      return () => ipcRenderer.removeListener("rift:champ-select-end", handler);
    },

    /**
     * Subscribe to gameflow phase transitions (Lobby, Matchmaking,
     * ChampSelect, GameStart, InProgress, EndOfGame, None).
     * @param {(phase: string | null) => void} cb
     */
    onGameflowPhase(cb) {
      const handler = (_evt, phase) => cb(phase);
      ipcRenderer.on("rift:gameflow-phase", handler);
      return () => ipcRenderer.removeListener("rift:gameflow-phase", handler);
    },
  },

  /**
   * Mise a jour de l'application.
   *
   * ⚠️ AJOUT OPTIONNEL (12 decembre 2026). Une version anterieure ne
   * porte PAS ce champ : la page doit verifier sa presence. `version`,
   * plus haut, est un texte fige depuis la 1.2.14 : la version qui
   * tourne est celle de l'etat rendu ici.
   *
   * L'etat ne porte que des numeros de version, un pourcentage, un
   * instant et deux drapeaux (`maj-etat.js`).
   */
  maj: {
    /** Etat courant. `null` si l'appel est refuse. */
    obtenir: () => ipcRenderer.invoke("rift:maj-obtenir"),
    /** Lance une recherche de mise a jour. */
    verifier: () => ipcRenderer.invoke("rift:maj-verifier"),
    /** Redemarre pour installer une mise a jour deja telechargee. */
    installer: () => ipcRenderer.invoke("rift:maj-installer"),
    /** « Plus tard » : la proposition ne revient plus d'elle-meme. */
    reporter: () => ipcRenderer.invoke("rift:maj-reporter"),
    /**
     * S'abonne aux changements d'etat. Rend une fonction de desabonnement.
     * @param {(etat: object) => void} cb
     */
    onChangement(cb) {
      const handler = (_evt, etat) => cb(etat);
      ipcRenderer.on("rift:maj-changement", handler);
      return () => ipcRenderer.removeListener("rift:maj-changement", handler);
    },
  },

  /**
   * World of Tanks -- compagnon de session.
   *
   * ⚠️ AJOUT OPTIONNEL. Une version anterieure de l'application ne
   * porte PAS ce champ : la page doit verifier sa presence. Le contrat
   * est decrit dans `lib/desktop/rift-bridge.ts`, cote site.
   *
   * La page ne recoit ni chemin ni numero de processus, et ne peut
   * modifier que des reglages d'une liste fermee, verifiee dans le
   * processus principal.
   */
  wot: {
    /** Etat du compagnon. `null` si l'appel est refuse. */
    obtenir: () => ipcRenderer.invoke("rift:wot-obtenir"),

    /**
     * Modifie un ou plusieurs reglages.
     * @param {object} modification
     * @returns {Promise<{ok: true, instantane: object} | {ok: false, motif: string}>}
     */
    modifierReglages: (modification) => ipcRenderer.invoke("rift:wot-modifier-reglages", modification),

    /**
     * Efface l'historique local des sessions.
     * @returns {Promise<{ok: true, instantane: object} | {ok: false, motif: string}>}
     */
    effacerSessions: () => ipcRenderer.invoke("rift:wot-effacer-sessions"),

    /**
     * Efface les bilans de bataille gardes sur le poste. Les replays du
     * jeu ne sont pas touches.
     * @returns {Promise<{ok: true, instantane: object} | {ok: false, motif: string}>}
     */
    effacerBilans: () => ipcRenderer.invoke("rift:wot-effacer-bilans"),

    /**
     * Relit les replays deja presents dans les installations du jeu,
     * sans attendre qu'il tourne. Refuse si le reglage des bilans est
     * eteint. Le rapport ne porte que des nombres.
     * @returns {Promise<{ok: true, instantane: object, rapport: object} | {ok: false, motif: string}>}
     */
    importerBilans: () => ipcRenderer.invoke("rift:wot-importer-bilans"),

    /**
     * Pack de mods Draftelyx (Phase 5). Chaque appel nomme le RANG d'une
     * installation reconnue et, au besoin, un identifiant de mod ou de
     * sauvegarde : jamais un chemin. Refuse quand le jeu tourne.
     * @returns {Promise<{ok: true, instantane: object} | {ok: false, motif: string}>}
     */
    mods: {
      installer: (rang, id) => ipcRenderer.invoke("rift:wot-mods", { action: "installer", rang, id }),
      retirer: (rang, id) => ipcRenderer.invoke("rift:wot-mods", { action: "retirer", rang, id }),
      sauvegarder: (rang) => ipcRenderer.invoke("rift:wot-mods", { action: "sauvegarder", rang }),
      restaurer: (rang, id) => ipcRenderer.invoke("rift:wot-mods", { action: "restaurer", rang, id }),
      reinitialiser: (rang) => ipcRenderer.invoke("rift:wot-mods", { action: "reinitialiser", rang }),
      /** Phase 6 : repose le paquet d'origine d'un mod present, verifie, revient en arriere si echec. */
      reparer: (rang, id) => ipcRenderer.invoke("rift:wot-mods", { action: "reparer", rang, id }),
    },

    /**
     * S'abonne aux changements d'etat. Rend une fonction de desabonnement.
     * @param {(instantane: object) => void} cb
     */
    onChangement(cb) {
      const handler = (_evt, instantane) => cb(instantane);
      ipcRenderer.on("rift:wot-changement", handler);
      return () => ipcRenderer.removeListener("rift:wot-changement", handler);
    },
  },

  /**
   * World of Warships -- batailles lues dans les replays du jeu.
   *
   * ⚠️ AJOUT OPTIONNEL (16 decembre 2026). Une version anterieure ne
   * porte PAS ce champ : la page doit verifier sa presence. Ni chemin,
   * ni pseudonyme ne sont rendus (`wows/batailles.js`).
   */
  wows: {
    /** Etat courant. `null` si l'appel est refuse. */
    obtenir: () => ipcRenderer.invoke("rift:wows-obtenir"),
    /**
     * Autorise ou coupe la lecture des replays.
     * @param {boolean} active
     * @returns {Promise<{ok: true, instantane: object} | {ok: false, motif: string}>}
     */
    lireBatailles: (active) => ipcRenderer.invoke("rift:wows-lire-batailles", active),
    /**
     * Archive des replays et ouverture avec le jeu (1.2.33).
     * @param {{ archive?: boolean, ouvrirAvecLeJeu?: boolean, detailEnFin?: boolean }} modification (`detailEnFin` : 1.2.51)
     */
    modifierReglages: (modification) => ipcRenderer.invoke("rift:wows-modifier-reglages", modification),
    /** Ouvre le dossier des copies dans l'explorateur de Windows. */
    ouvrirArchive: () => ipcRenderer.invoke("rift:wows-ouvrir-archive"),
    /**
     * Depuis la 1.2.51 : les deux equipes d'une bataille, relues dans son replay.
     * ⚠️ Pseudonymes de tiers, pour l'affichage seulement. `{ etat: "lu", version, taille,
     * gagnante, joueurs }`, `{ etat: "absent" | "sans-resultats" }`, ou `null` si refuse.
     * @param {string} id identifiant de la bataille
     */
    equipes: (id) => ipcRenderer.invoke("rift:wows-equipes", id),
    /** Reticule Draftelyx (1.2.34) : jeu ferme, dans `res_mods` seulement. */
    mods: {
      /** `opacite` (1.2.35) : 0 a 100 ; `taille` (1.2.38) : 70 a 150. Pour un mod qui se regle ; absentes, les dernieres choisies. */
      installer: (id, opacite, taille) => ipcRenderer.invoke("rift:wows-mods", { action: "installer", id, opacite, taille }),
      retirer: (id) => ipcRenderer.invoke("rift:wows-mods", { action: "retirer", id }),
    },
    /** Depuis la 1.2.36 : tous les mods du jeu, ranges a cote puis remis. `action` : "retirer" ou "remettre". */
    tousLesMods: (action) => ipcRenderer.invoke("rift:wows-tous-les-mods", action),
    /**
     * Depuis la 1.2.41 : joueurs de la bataille en cours, pour la page
     * Matchmaking. ⚠️ SEUL endroit ou des pseudonymes sont rendus ; eteint
     * par defaut. Etat : `{ active, bataille: { cle, joueurs } | null }`.
     */
    bataille: {
      obtenir: () => ipcRenderer.invoke("rift:wows-bataille"),
      /** @param {boolean} active lit la liste du jeu et ouvre la page a chaque bataille */
      activer: (active) => ipcRenderer.invoke("rift:wows-bataille-activer", active),
      onChangement(cb) {
        const handler = (_evt, etat) => cb(etat);
        ipcRenderer.on("rift:wows-bataille-changement", handler);
        return () => ipcRenderer.removeListener("rift:wows-bataille-changement", handler);
      },
    },
    /**
     * S'abonne aux changements. Rend une fonction de desabonnement.
     * @param {(instantane: object) => void} cb
     */
    onChangement(cb) {
      const handler = (_evt, instantane) => cb(instantane);
      ipcRenderer.on("rift:wows-changement", handler);
      return () => ipcRenderer.removeListener("rift:wows-changement", handler);
    },
  },

  /**
   * F1 Manager 2024 (chantier F1M, decembre 2026). Nos paks de mods,
   * poses et retires dans le dossier des paks du jeu, jeu ferme. Ni
   * chemin ni empreinte ne sont rendus.
   */
  f1m: {
    /** Etat courant : jeu detecte, mods et leur etat. `null` si refuse. */
    obtenir: () => ipcRenderer.invoke("rift:f1m-obtenir"),
    /**
     * Derniere sauvegarde carriere, lue seule (editeur, phase 1) :
     * ecuries, pilotes, calendrier.
     * @returns {Promise<{ok: true, sauvegarde: object} | {ok: false, motif: string}>}
     */
    sauvegarde: () => ipcRenderer.invoke("rift:f1m-sauvegarde"),
    mods: {
      /** @param {string} id @returns {Promise<{ok: true, version: string, instantane: object} | {ok: false, motif: string}>} */
      installer: (id) => ipcRenderer.invoke("rift:f1m-mods", { action: "installer", id }),
      /** @param {string} id */
      retirer: (id) => ipcRenderer.invoke("rift:f1m-mods", { action: "retirer", id }),
    },
    /**
     * Ecriture de la sauvegarde carriere (editeur, phase 2) : copie de
     * secours automatique, refus jeu ouvert. Exposee a partir de 1.2.56.
     * @param {object} modifications { soldes?, stats?, meteo? }
     */
    sauvegardeEcrire: (modifications) =>
      ipcRenderer.invoke("rift:f1m-sauvegarde-ecrire", { modifications }),
    /**
     * Race Engineer vocal (projet Python du poste) : etat et pilotage.
     * Exposes a partir de la version 1.2.55.
     */
    vocal: {
      obtenir: () => ipcRenderer.invoke("rift:f1m-vocal-obtenir"),
      /** @param {string} chemin dossier du projet, saisi par l'utilisateur */
      regler: (chemin) => ipcRenderer.invoke("rift:f1m-vocal", { action: "regler", chemin }),
      lancer: () => ipcRenderer.invoke("rift:f1m-vocal", { action: "lancer" }),
      arreter: () => ipcRenderer.invoke("rift:f1m-vocal", { action: "arreter" }),
      /** Deplie le projet embarque et prepare son .venv (1.2.56+). */
      installer: () => ipcRenderer.invoke("rift:f1m-vocal", { action: "installer" }),
    },
    /**
     * Dashboard temps reel (serveur local du meme projet, port 8123) :
     * etat et pilotage. Lance aussi tout seul a l'ouverture de la page
     * /f1m/dashboard. Exposes a partir de la version 1.2.65.
     */
    dash: {
      obtenir: () => ipcRenderer.invoke("rift:f1m-dash-obtenir"),
      lancer: () => ipcRenderer.invoke("rift:f1m-dash", { action: "lancer" }),
      arreter: () => ipcRenderer.invoke("rift:f1m-dash", { action: "arreter" }),
    },
    /**
     * Analyse du dossier Content\Paks complet : fichiers du jeu, mods
     * Draftelyx et mods tiers, avec quarantaine reversible des mods
     * tiers. Exposee a partir de la version 1.2.59.
     */
    paks: {
      analyser: () => ipcRenderer.invoke("rift:f1m-paks", { action: "analyser" }),
      /** @param {string} nom nom de base du mod tiers (sans extension) */
      retirer: (nom) => ipcRenderer.invoke("rift:f1m-paks", { action: "retirer", nom }),
      restaurer: (nom) => ipcRenderer.invoke("rift:f1m-paks", { action: "restaurer", nom }),
    },
  },

  /**
   * Diablo 4 (Phases 2 et 3, decembre 2026). Donnees de reference
   * embarquees (saison courante : classes, builds, tiers), build actif
   * memorise sur ce poste, et overlay en jeu (fenetre externe au
   * premier plan — elle ne lit rien du jeu).
   */
  d4: {
    /**
     * Instantane : saison courante + build actif. `null` si refuse.
     * @returns {Promise<{ok: true, saison: object, buildActif: string | null}
     *   | {ok: false, motif: string} | null>}
     */
    obtenir: () => ipcRenderer.invoke("rift:d4-obtenir"),
    buildActif: {
      /**
       * Choisit le build suivi (`null` pour aucun). Refus si l'id ne
       * designe pas un build de la saison servie.
       * @param {string | null} id
       * @returns {Promise<{ok: true, instantane: object} | {ok: false, motif: string}>}
       */
      regler: (id) => ipcRenderer.invoke("rift:d4-build-actif", { id }),
    },
    overlay: {
      /**
       * Etat de l'overlay : visible, avertissement accepte, verrouille,
       * raccourcis. `null` si refuse.
       * @returns {Promise<{ok: true, visible: boolean, avertissementAccepte: boolean,
       *   verrouille: boolean, raccourcis: {basculer: string, verrouiller: string}} | null>}
       */
      etat: () => ipcRenderer.invoke("rift:d4-overlay-etat"),
      /**
       * Affiche ou masque l'overlay (avertissement d'abord, tant qu'il
       * n'a pas ete accepte sur ce poste). Rend l'etat, `null` si refuse.
       */
      basculer: () => ipcRenderer.invoke("rift:d4-overlay-basculer"),
    },
  },
});
