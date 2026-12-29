// Diablo 4 — Phase 4 : lecture de l'écran par l'OCR Windows (DD3).
//
// Le travail se fait dans `d4/ocr/capture-ocr.ps1` (PowerShell 5.1,
// Windows.Media.Ocr — rien d'installé, rien d'ajouté aux dépendances).
// Ce module lance l'aide, borne et contrôle sa sortie, et ne lève
// jamais : tout échec devient `{ ok: false, motif }`, à dire tel quel.
//
// La sortie de l'aide est traitée comme une entrée externe : JSON
// contrôlé champ par champ, lignes bornées en nombre et en longueur.

"use strict";

const path = require("node:path");
const { execFile } = require("node:child_process");

/** L'aide PowerShell embarquée (voir `d4/ocr/` dans build.files). */
const SCRIPT_OCR = path.join(__dirname, "ocr", "capture-ocr.ps1");

/** Délai au-delà duquel la lecture est abandonnée (processus tué). */
const DELAI_MS = 15000;

/** Bornes de la sortie, alignées sur celles de la notation. */
const MAX_LIGNES = 200;
const MAX_LONGUEUR_LIGNE = 300;

/**
 * Contrôle la sortie texte de l'aide. Fail closed : tout ce qui n'est
 * pas exactement la forme attendue devient un refus motivé.
 * @param {string} sortie
 * @returns {{ ok: true, langue: string, lignes: string[] } | { ok: false, motif: string }}
 */
function analyserSortie(sortie) {
  let brut;
  try {
    brut = JSON.parse(String(sortie));
  } catch {
    return { ok: false, motif: "sortie-illisible" };
  }
  if (!brut || typeof brut !== "object") return { ok: false, motif: "sortie-illisible" };
  if (brut.ok === false) {
    const motif = typeof brut.motif === "string" ? brut.motif.slice(0, 100) : "echec-ocr";
    return { ok: false, motif };
  }
  if (brut.ok !== true || !Array.isArray(brut.lignes)) {
    return { ok: false, motif: "sortie-illisible" };
  }
  const lignes = [];
  for (const ligne of brut.lignes) {
    if (typeof ligne !== "string") continue;
    lignes.push(ligne.slice(0, MAX_LONGUEUR_LIGNE));
    if (lignes.length >= MAX_LIGNES) break;
  }
  return {
    ok: true,
    langue: typeof brut.langue === "string" ? brut.langue.slice(0, 20) : "",
    lignes,
  };
}

/**
 * Capture l'écran (ou lit une image) et rend les lignes lues.
 * @param {{
 *   executer?: typeof execFile,
 *   cheminScript?: string,
 *   cheminImage?: string,
 *   delaiMs?: number,
 * }} [options] `executer` et `cheminScript` sont remplaçables en essai ;
 *   `cheminImage` lit un fichier au lieu de capturer (lot 2, essais).
 * @returns {Promise<{ ok: true, langue: string, lignes: string[] } | { ok: false, motif: string }>}
 */
function lireEcran(options = {}) {
  const executer = options.executer ?? execFile;
  const args = [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    options.cheminScript ?? SCRIPT_OCR,
  ];
  if (typeof options.cheminImage === "string" && options.cheminImage !== "") {
    // WinRT (GetFileFromPathAsync) refuse les barres obliques : chemin
    // absolu en antislashs, toujours (piège consigné au lot 1).
    args.push("-Image", path.resolve(options.cheminImage));
  }
  return new Promise((resoudre) => {
    executer(
      "powershell.exe",
      args,
      { timeout: options.delaiMs ?? DELAI_MS, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (erreur, sortie) => {
        if (erreur && erreur.killed) return resoudre({ ok: false, motif: "delai-depasse" });
        const texte = String(sortie ?? "");
        if (erreur && texte.trim() === "") {
          return resoudre({ ok: false, motif: "echec-lancement" });
        }
        resoudre(analyserSortie(texte));
      }
    );
  });
}

module.exports = { SCRIPT_OCR, analyserSortie, lireEcran };
