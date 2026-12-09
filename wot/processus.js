// =====================================================================
// DRAFTELYX — World of Tanks : lire la liste des processus de Windows
// =====================================================================
//
// La surveillance se fait en DEUX TEMPS, pour une raison de cout mesuree
// le 9 decembre 2026 :
//
// 1. `tasklist` filtre sur le nom : environ 0,1 s. Il dit si un
//    processus du bon NOM existe, pas d'ou il vient. C'est l'appel
//    repete.
// 2. La lecture du CHEMIN de l'executable, par PowerShell : environ
//    0,8 s. Elle n'a lieu que lorsque l'etape 1 trouve un numero de
//    processus encore inconnu.
//
// `wmic`, qui faisait les deux d'un coup, n'existe plus sur Windows 11.
//
// Ce fichier ne contient que les ANALYSEURS de sortie et la
// construction des commandes : rien ici ne lance de processus, ce qui
// le rend testable sans Windows.

const { NOM_EXECUTABLE } = require("./installation");

/** Arguments de `tasklist` : un tableau, jamais une ligne de commande. */
const ARGUMENTS_TASKLIST = Object.freeze([
  "/FI",
  `IMAGENAME eq ${NOM_EXECUTABLE}`,
  "/FO",
  "CSV",
  "/NH",
]);

/** Un numero de processus Windows : entier positif, multiple de 4 en pratique. */
function estPid(valeur) {
  return Number.isInteger(valeur) && valeur > 0 && valeur < 2 ** 32;
}

/**
 * Lit la sortie de `tasklist /FO CSV /NH`.
 *
 * Une ligne utile ressemble a
 * `"WorldOfTanks.exe","1234","Console","1","123 456 K"`. Quand rien ne
 * correspond, `tasklist` ecrit une phrase d'information TRADUITE selon
 * la langue de Windows : on ne la reconnait donc pas, on ignore tout ce
 * qui n'a pas la forme attendue.
 *
 * @param {string} sortie
 * @returns {number[]} numeros de processus, sans doublon, tries
 */
function analyserTasklist(sortie) {
  if (typeof sortie !== "string") return [];
  const pids = new Set();
  for (const ligne of sortie.split(/\r?\n/)) {
    const champs = /^"([^"]+)","(\d{1,10})"/.exec(ligne.trim());
    if (!champs) continue;
    if (champs[1].toLowerCase() !== NOM_EXECUTABLE.toLowerCase()) continue;
    const pid = Number(champs[2]);
    if (estPid(pid)) pids.add(pid);
  }
  return [...pids].sort((a, b) => a - b);
}

/**
 * Arguments de PowerShell pour lire le chemin des executables.
 *
 * ⚠️ Les numeros sont VERIFIES puis ecrits en chiffres : aucune chaine
 * venue de l'exterieur n'entre dans la commande.
 *
 * @param {number[]} pids
 * @returns {string[] | null} `null` si la liste est vide ou invalide
 */
function argumentsLectureChemins(pids) {
  if (!Array.isArray(pids) || pids.length === 0 || !pids.every(estPid)) return null;
  const filtre = pids.map((pid) => `ProcessId=${pid}`).join(" OR ");
  return [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    // ⚠️ Sans cela, PowerShell 5 ecrit dans la page de code de la
    // console (850 sur un Windows francais) et Node lit de l'UTF-8 : un
    // dossier « Jeux Ete » accentue devenait illisible, et le jeu
    // n'etait jamais reconnu.
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; " +
      `Get-CimInstance Win32_Process -Filter '${filtre}' | ` +
      "Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress",
  ];
}

/**
 * Lit la reponse de la commande ci-dessus.
 *
 * `ConvertTo-Json` rend un OBJET pour un seul processus et un TABLEAU
 * pour plusieurs. `ExecutablePath` vaut `null` quand Windows refuse de
 * le donner — c'est le cas d'un jeu lance en administrateur, vu depuis
 * un agent qui ne l'est pas.
 *
 * @param {string} sortie
 * @returns {Map<number, string | null>} chemin par numero de processus
 */
function analyserChemins(sortie) {
  const chemins = new Map();
  let donnees;
  try {
    donnees = JSON.parse(String(sortie).trim());
  } catch {
    return chemins;
  }
  for (const element of Array.isArray(donnees) ? donnees : [donnees]) {
    if (typeof element !== "object" || element === null) continue;
    const pid = element.ProcessId;
    if (!estPid(pid)) continue;
    const chemin = element.ExecutablePath;
    chemins.set(pid, typeof chemin === "string" && chemin.length > 0 ? chemin : null);
  }
  return chemins;
}

/** Temps laisse au jeu pour montrer sa fenetre, en secondes. */
const ATTENTE_FENETRE_S = 10;

/**
 * Arguments de PowerShell pour savoir SUR QUEL ECRAN le jeu s'affiche.
 *
 * Une seule question est posee a Windows : la fenetre principale de ces
 * processus est-elle sur l'ecran principal ? Ni son contenu, ni son
 * titre, ni sa position ne sont lus, et rien n'est envoye au jeu.
 *
 * La commande ATTEND la fenetre : au moment ou l'agent voit le
 * processus, elle n'existe pas encore. Elle ne repond qu'apres DEUX
 * lectures identiques a 1,5 s d'ecart -- un jeu regle sur un autre ecran
 * peut naitre sur le principal avant de s'y deplacer. A l'echeance, la
 * derniere lecture fait foi.
 *
 * Les numeros sont essayes DANS L'ORDRE DONNE : l'appelant met le jeu
 * avant son lanceur (voir `pidsParPriorite`).
 *
 * ⚠️ Les numeros sont VERIFIES puis ecrits en chiffres : aucune chaine
 * venue de l'exterieur n'entre dans la commande.
 *
 * @param {number[]} pids
 * @returns {string[] | null} `null` si la liste est vide ou invalide
 */
function argumentsLectureEcran(pids) {
  if (!Array.isArray(pids) || pids.length === 0 || !pids.every(estPid)) return null;
  return [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "Add-Type -AssemblyName System.Windows.Forms; " +
      `$numeros = @(${pids.join(",")}); ` +
      `$fin = (Get-Date).AddSeconds(${ATTENTE_FENETRE_S}); $ecran = 'inconnu'; $avant = ''; ` +
      "while ((Get-Date) -lt $fin) { " +
      "$vivants = 0; $vu = ''; " +
      "foreach ($numero in $numeros) { " +
      "$p = Get-Process -Id $numero -ErrorAction SilentlyContinue; if (-not $p) { continue }; $vivants++; " +
      "$h = $p.MainWindowHandle; " +
      "if ($h -ne [IntPtr]::Zero) { " +
      "if ([System.Windows.Forms.Screen]::FromHandle($h).Primary) { $vu = 'principal' } else { $vu = 'secondaire' }; " +
      "break } }; " +
      "if ($vivants -eq 0) { break }; " +
      "if ($vu) { $ecran = $vu; if ($vu -eq $avant) { break }; $avant = $vu; Start-Sleep -Milliseconds 1500 } " +
      "else { Start-Sleep -Milliseconds 500 } }; " +
      "Write-Output ('ecran=' + $ecran)",
  ];
}

/**
 * Dans quel ordre chercher la fenetre : le jeu, puis un processus dont
 * Windows cache le chemin (jeu lance en administrateur), puis le
 * lanceur -- qui n'a pas de fenetre et se retire.
 *
 * @param {Array<{ pid: number, role: string }>} processus processus RECONNUS
 * @returns {number[]}
 */
function pidsParPriorite(processus) {
  if (!Array.isArray(processus)) return [];
  const rang = { jeu: 0, inconnu: 1, lanceur: 2 };
  return processus
    .filter((p) => p && estPid(p.pid) && p.role in rang)
    .sort((a, b) => rang[a.role] - rang[b.role] || a.pid - b.pid)
    .map((p) => p.pid);
}

/**
 * Lit la reponse de la commande ci-dessus.
 *
 * @param {string} sortie
 * @returns {"principal" | "secondaire" | null} `null` : on ne sait pas
 */
function analyserEcran(sortie) {
  if (typeof sortie !== "string") return null;
  const lu = /^ecran=(principal|secondaire)\s*$/m.exec(sortie);
  return lu ? /** @type {"principal" | "secondaire"} */ (lu[1]) : null;
}

module.exports = {
  ARGUMENTS_TASKLIST,
  analyserChemins,
  analyserEcran,
  analyserTasklist,
  argumentsLectureChemins,
  argumentsLectureEcran,
  estPid,
  pidsParPriorite,
};
