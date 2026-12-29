// Diablo 4 — Phase 3 : ce que le rendu de l'overlay voit.
//
// Rien d'autre que ces appels : pas de Node, pas d'Electron, pas de
// chemin. Le main vérifie de son côté que l'émetteur est bien cette
// fenêtre — ce préchargement n'est pas un périmètre de confiance.

"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("riftOverlay", {
  /** Données du panneau — ou le seul avertissement tant qu'il n'est pas accepté. */
  donnees: () => ipcRenderer.invoke("rift:d4-overlay-donnees"),
  /** Accepte l'avertissement (mémorisé sur ce poste) et rend les données. */
  accepter: () => ipcRenderer.invoke("rift:d4-overlay-accepter"),
  /** Refuse l'avertissement : l'overlay se masque, rien n'est mémorisé. */
  refuser: () => ipcRenderer.invoke("rift:d4-overlay-refuser"),
  /** Verrouille (clics traversants) ou déverrouille la fenêtre. */
  verrouiller: (verrouille) => ipcRenderer.invoke("rift:d4-overlay-verrouiller", { verrouille }),
  /** Règle l'opacité de la fenêtre (0,4 à 1). */
  opacite: (valeur) => ipcRenderer.invoke("rift:d4-overlay-opacite", { valeur }),
  /** Choisit le volet affiché : « saison » ou « histoire » (DD10). */
  volet: (volet) => ipcRenderer.invoke("rift:d4-overlay-volet", { volet }),
  /** Masque la fenêtre (le raccourci la ramène). */
  masquer: () => ipcRenderer.invoke("rift:d4-overlay-masquer"),
  /** Le main demande une actualisation (fenêtre réaffichée, verrou changé). */
  surActualisation: (rappel) => {
    ipcRenderer.on("d4-overlay-actualiser", () => rappel());
  },
  /** Le main pousse le verdict d'un objet noté (raccourci de notation). */
  surVerdict: (rappel) => {
    ipcRenderer.on("d4-overlay-verdict", (_evenement, verdict) => rappel(verdict));
  },
});
