// ============================================================
// DRAFTELYX — World of Tanks : poser et retirer NOS mods dans le jeu
// ============================================================
//
// Phase 5 (pack de mods), lot 3. C'est le SEUL fichier de `wot/` qui
// ecrit dans le dossier d'installation du jeu. La regle « ne jamais
// ecrire dans le dossier du jeu » a ete levee par le proprietaire le
// 11 decembre 2026, dans cette limite exacte :
//
//   - uniquement dans `mods/<dossier que le jeu charge>/` (et, pour
//     RETIRER, dans les autres dossiers de version de `mods/`) ;
//   - uniquement des fichiers `fr.draftelyx.<id>_<version>.wotmod` ;
//   - jamais un fichier d'un autre auteur, jamais un autre dossier.
//
// Garde-fous :
//   - un paquet n'est pose que si son empreinte est celle du manifeste
//     embarque, et il est relu apres ecriture ;
//   - ecriture dans un fichier temporaire puis renommage : le jeu ne
//     voit jamais un paquet a moitie ecrit ;
//   - `mods` et le dossier de version doivent etre de VRAIS dossiers,
//     pas des liens : on n'ecrit pas la ou un lien nous enverrait ;
//   - avant tout changement, l'etat present est copie dans une
//     sauvegarde, hors du dossier du jeu ;
//   - l'appelant refuse d'agir quand le jeu tourne (`pont.js`).
//
// Tout rend `{ ok: true, ... }` ou `{ ok: false, motif }` : jamais
// d'exception vers la page, jamais un chemin dans la reponse.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { lireJson, ecrireJson } = require("./fichier-json");
const { comparerVersions, releverMods } = require("./mods");

const NOM_DE_PAQUET = /^fr\.draftelyx\.([a-z0-9_]{1,40})_(\d{1,4}\.\d{1,4}\.\d{1,4})\.wotmod$/;
const NOM_DE_DOSSIER = /^\d{1,4}(?:\.\d{1,6}){1,4}$/;
const ID_DE_MOD = /^[a-z0-9_]{1,40}$/;
const ID_DE_SAUVEGARDE = /^\d{8}-\d{6}(?:-\d{1,2})?$/;
const EMPREINTE = /^[0-9a-f]{64}$/;

const TAILLE_MAX_PAQUET = 64 * 1024 * 1024;
const SAUVEGARDES_MAX = 10;
const HISTORIQUE_MAX = 100;
const SUFFIXE_TEMPORAIRE = ".tmp-draftelyx";

const FICHIER_MANIFESTE = "manifeste.json";
const DOSSIER_SAUVEGARDES = "wot-mods-sauvegardes";
const FICHIER_HISTORIQUE = "wot-mods-historique.json";

const empreinte = (contenu) => crypto.createHash("sha256").update(contenu).digest("hex");

function estVraiDossier(chemin) {
  try {
    return fs.lstatSync(chemin).isDirectory();
  } catch {
    return false;
  }
}

/** Les paquets Draftelyx d'un dossier — nos fichiers, et eux seuls. */
function nosPaquets(dossier) {
  let noms;
  try {
    noms = fs.readdirSync(dossier);
  } catch {
    return [];
  }
  return noms.flatMap((nom) => {
    const lu = NOM_DE_PAQUET.exec(nom);
    return lu ? [{ nom, id: lu[1], version: lu[2] }] : [];
  });
}

function motifDErreur(erreur) {
  return ["EBUSY", "EPERM", "EACCES"].includes(erreur?.code) ? "fichier-verrouille" : "erreur-disque";
}

/**
 * @param {object} p
 * @param {string} p.dossierPaquets dossier des paquets embarques et de leur manifeste
 * @param {string} p.dossierDonnees dossier de donnees de l'application (sauvegardes, historique)
 * @param {() => number} [p.maintenant]
 * @param {(chemin: string, contenu: Buffer) => void} [p.ecrire] pour les essais : simuler un disque qui refuse
 */
function creerInstalleur({ dossierPaquets, dossierDonnees, maintenant = Date.now, ecrire = fs.writeFileSync }) {
  const dossierSauvegardes = path.join(dossierDonnees, DOSSIER_SAUVEGARDES);
  const cheminHistorique = path.join(dossierDonnees, FICHIER_HISTORIQUE);

  /** Les paquets que cette application sait poser. */
  function paquets() {
    const manifeste = lireJson(path.join(dossierPaquets, FICHIER_MANIFESTE));
    const liste = Array.isArray(manifeste?.paquets) ? manifeste.paquets : [];
    return liste.flatMap((p) => {
      if (!ID_DE_MOD.test(p?.id ?? "") || typeof p.version !== "string" || !EMPREINTE.test(p.sha256 ?? "")) return [];
      const fichier = `fr.draftelyx.${p.id}_${p.version}.wotmod`;
      if (!NOM_DE_PAQUET.test(fichier) || p.fichier !== fichier) return [];
      if (!Number.isSafeInteger(p.octets) || p.octets <= 0 || p.octets > TAILLE_MAX_PAQUET) return [];
      return [{ id: p.id, version: p.version, fichier, sha256: p.sha256, octets: p.octets }];
    });
  }

  function historique() {
    const lu = lireJson(cheminHistorique);
    return (Array.isArray(lu?.entrees) ? lu.entrees : []).slice(0, HISTORIQUE_MAX);
  }

  function noter(action, details = {}) {
    try {
      const entree = { quand: new Date(maintenant()).toISOString(), action, ...details };
      ecrireJson(cheminHistorique, { entrees: [entree, ...historique()].slice(0, HISTORIQUE_MAX) });
    } catch {
      // L'historique est un confort : son echec ne defait pas l'action.
    }
  }

  /** Le dossier que le jeu charge, verifie. */
  function cible(installation, { creer = false } = {}) {
    if (typeof installation?.racine !== "string" || !path.isAbsolute(installation.racine)) {
      return { ok: false, motif: "aucune-installation" };
    }
    const racineDesMods = path.join(installation.racine, "mods");
    if (!estVraiDossier(racineDesMods)) return { ok: false, motif: "dossier-mods-absent" };
    const { dossier } = releverMods(installation);
    if (dossier === null || !NOM_DE_DOSSIER.test(dossier)) return { ok: false, motif: "dossier-inconnu" };
    const chemin = path.join(racineDesMods, dossier);
    if (path.dirname(chemin) !== racineDesMods) return { ok: false, motif: "dossier-inconnu" };
    if (!fs.existsSync(chemin)) {
      if (!creer) return { ok: true, racineDesMods, dossier, chemin, existe: false };
      fs.mkdirSync(chemin);
    }
    if (!estVraiDossier(chemin)) return { ok: false, motif: "dossier-inconnu" };
    return { ok: true, racineDesMods, dossier, chemin, existe: true };
  }

  /** Tous les dossiers de version de `mods/` — pour retirer nos paquets restes ailleurs. */
  function dossiersDeVersion(racineDesMods) {
    let noms;
    try {
      noms = fs.readdirSync(racineDesMods);
    } catch {
      return [];
    }
    return noms
      .filter((nom) => NOM_DE_DOSSIER.test(nom))
      .map((nom) => path.join(racineDesMods, nom))
      .filter(estVraiDossier);
  }

  function retirerDePartout(racineDesMods, garder = () => false) {
    let retires = 0;
    for (const dossier of dossiersDeVersion(racineDesMods)) {
      for (const paquet of nosPaquets(dossier)) {
        if (garder(paquet, dossier)) continue;
        fs.unlinkSync(path.join(dossier, paquet.nom));
        retires += 1;
      }
    }
    return retires;
  }

  function lireSauvegarde(id) {
    if (!ID_DE_SAUVEGARDE.test(id ?? "")) return null;
    const dossier = path.join(dossierSauvegardes, id);
    const fiche = lireJson(path.join(dossier, "sauvegarde.json"));
    if (fiche?.id !== id || !Array.isArray(fiche.mods)) return null;
    const mods = fiche.mods.flatMap((m) => {
      const fichier = `fr.draftelyx.${m?.id}_${m?.version}.wotmod`;
      return NOM_DE_PAQUET.test(fichier) && EMPREINTE.test(m.sha256 ?? "")
        ? [{ id: m.id, version: m.version, fichier, sha256: m.sha256 }]
        : [];
    });
    if (mods.length !== fiche.mods.length) return null;
    return { id, quand: fiche.quand, automatique: fiche.automatique === true, jeu: fiche.jeu ?? null, mods, dossier };
  }

  /** Les sauvegardes lisibles, de la plus recente a la plus ancienne. */
  function sauvegardes() {
    let noms;
    try {
      noms = fs.readdirSync(dossierSauvegardes);
    } catch {
      return [];
    }
    return noms
      .filter((nom) => ID_DE_SAUVEGARDE.test(nom))
      .sort()
      .reverse()
      .flatMap((nom) => {
        const lue = lireSauvegarde(nom);
        return lue ? [lue] : [];
      });
  }

  function nouvelId() {
    const d = new Date(maintenant());
    const deux = (n) => String(n).padStart(2, "0");
    const base =
      `${d.getUTCFullYear()}${deux(d.getUTCMonth() + 1)}${deux(d.getUTCDate())}` +
      `-${deux(d.getUTCHours())}${deux(d.getUTCMinutes())}${deux(d.getUTCSeconds())}`;
    for (let rang = 0; rang < 100; rang += 1) {
      const id = rang === 0 ? base : `${base}-${rang}`;
      if (!fs.existsSync(path.join(dossierSauvegardes, id))) return id;
    }
    throw Object.assign(new Error("trop de sauvegardes dans la meme seconde"), { code: "EEXIST" });
  }

  /** Copie nos paquets du dossier charge. Rend `null` s'il n'y a rien a garder. */
  function copierEtat(lieu, automatique) {
    const presents = lieu.existe ? nosPaquets(lieu.chemin) : [];
    if (presents.length === 0) return null;
    const id = nouvelId();
    const dossier = path.join(dossierSauvegardes, id);
    fs.mkdirSync(dossier, { recursive: true });
    const mods = presents.map((paquet) => {
      const contenu = fs.readFileSync(path.join(lieu.chemin, paquet.nom));
      fs.writeFileSync(path.join(dossier, paquet.nom), contenu);
      return { id: paquet.id, version: paquet.version, sha256: empreinte(contenu) };
    });
    ecrireJson(path.join(dossier, "sauvegarde.json"), {
      id,
      quand: new Date(maintenant()).toISOString(),
      automatique,
      jeu: lieu.dossier,
      mods,
    });
    // Au-dela de la limite, les plus anciennes partent — elles sont a nous.
    for (const ancienne of sauvegardes().slice(SAUVEGARDES_MAX)) {
      fs.rmSync(ancienne.dossier, { recursive: true, force: true });
    }
    return id;
  }

  function poser(lieu, nom, contenu, attendue) {
    const destination = path.join(lieu.chemin, nom);
    const temporaire = destination + SUFFIXE_TEMPORAIRE;
    try {
      ecrire(temporaire, contenu);
      if (empreinte(fs.readFileSync(temporaire)) !== attendue) {
        throw Object.assign(new Error("relecture differente"), { code: "DRAFTELYX_RELECTURE" });
      }
      fs.renameSync(temporaire, destination);
    } catch (erreur) {
      fs.rmSync(temporaire, { force: true });
      throw erreur;
    }
  }

  function proteger(action) {
    try {
      return action();
    } catch (erreur) {
      return { ok: false, motif: erreur?.code === "DRAFTELYX_RELECTURE" ? "ecriture-incomplete" : motifDErreur(erreur) };
    }
  }

  function installer(installation, id) {
    return proteger(() => {
      const paquet = paquets().find((p) => p.id === id);
      if (!paquet) return { ok: false, motif: "paquet-inconnu" };
      let contenu;
      try {
        contenu = fs.readFileSync(path.join(dossierPaquets, paquet.fichier));
      } catch {
        return { ok: false, motif: "paquet-corrompu" };
      }
      if (contenu.length !== paquet.octets || empreinte(contenu) !== paquet.sha256) {
        return { ok: false, motif: "paquet-corrompu" };
      }
      const lieu = cible(installation, { creer: true });
      if (!lieu.ok) return lieu;
      copierEtat(lieu, true);
      poser(lieu, paquet.fichier, contenu, paquet.sha256);
      // Les autres versions du meme mod, ou qu'elles soient, sont retirees.
      retirerDePartout(lieu.racineDesMods, (p, dossier) => p.id !== id || (dossier === lieu.chemin && p.nom === paquet.fichier));
      noter("installer", { mod: id, version: paquet.version });
      return { ok: true, version: paquet.version };
    });
  }

  function retirer(installation, id) {
    return proteger(() => {
      if (!ID_DE_MOD.test(id ?? "")) return { ok: false, motif: "paquet-inconnu" };
      const lieu = cible(installation);
      if (!lieu.ok) return lieu;
      const present = dossiersDeVersion(lieu.racineDesMods).some((d) => nosPaquets(d).some((p) => p.id === id));
      if (!present) return { ok: false, motif: "mod-absent" };
      copierEtat(lieu, true);
      retirerDePartout(lieu.racineDesMods, (p) => p.id !== id);
      noter("retirer", { mod: id });
      return { ok: true };
    });
  }

  function sauvegarder(installation) {
    return proteger(() => {
      const lieu = cible(installation);
      if (!lieu.ok) return lieu;
      const id = copierEtat(lieu, false);
      if (id === null) return { ok: false, motif: "rien-a-sauvegarder" };
      noter("sauvegarder", { sauvegarde: id });
      return { ok: true, sauvegarde: id };
    });
  }

  function restaurer(installation, idSauvegarde) {
    return proteger(() => {
      const sauvegarde = lireSauvegarde(idSauvegarde);
      if (!sauvegarde) return { ok: false, motif: "sauvegarde-inconnue" };
      const contenus = [];
      for (const mod of sauvegarde.mods) {
        let contenu;
        try {
          contenu = fs.readFileSync(path.join(sauvegarde.dossier, mod.fichier));
        } catch {
          return { ok: false, motif: "sauvegarde-corrompue" };
        }
        if (empreinte(contenu) !== mod.sha256) return { ok: false, motif: "sauvegarde-corrompue" };
        contenus.push([mod, contenu]);
      }
      const lieu = cible(installation, { creer: true });
      if (!lieu.ok) return lieu;
      copierEtat(lieu, true);
      retirerDePartout(lieu.racineDesMods);
      for (const [mod, contenu] of contenus) poser(lieu, mod.fichier, contenu, mod.sha256);
      noter("restaurer", { sauvegarde: sauvegarde.id });
      return { ok: true };
    });
  }

  function reinitialiser(installation) {
    return proteger(() => {
      const lieu = cible(installation);
      if (!lieu.ok) return lieu;
      copierEtat(lieu, true);
      const retires = retirerDePartout(lieu.racineDesMods);
      noter("reinitialiser", { retires });
      return { ok: true, retires };
    });
  }

  /** Nos paquets d'un mod, partout dans `mods/`, avec leur contenu. */
  function photographierLeMod(racineDesMods, id) {
    return dossiersDeVersion(racineDesMods).flatMap((dossier) =>
      nosPaquets(dossier)
        .filter((p) => p.id === id)
        .map((p) => {
          const chemin = path.join(dossier, p.nom);
          if (fs.lstatSync(chemin).size > TAILLE_MAX_PAQUET) throw Object.assign(new Error("paquet trop gros"), { code: "EFBIG" });
          return { dossier, nom: p.nom, contenu: fs.readFileSync(chemin) };
        }),
    );
  }

  /**
   * Phase 6, lot 4 : REPARER un mod deja present dans le jeu. Repose le
   * paquet d'origine a la place de ce qui s'y trouve (fichier modifie,
   * doublon, mod reste dans un ancien dossier), puis VERIFIE. Si quoi que
   * ce soit echoue, l'etat d'avant est remis, fichier pour fichier.
   *
   * Meme limite que le reste : nos fichiers `fr.draftelyx.*` seulement,
   * et l'appelant refuse quand le jeu tourne.
   *
   * Motifs propres : `reparation-echouee` (l'etat d'avant est revenu) et
   * `restauration-echouee` (il n'a pas pu l'etre : etat intermediaire).
   */
  function reparer(installation, id) {
    return proteger(() => {
      const paquet = paquets().find((p) => p.id === id);
      if (!paquet) return { ok: false, motif: "paquet-inconnu" };
      let contenu;
      try {
        contenu = fs.readFileSync(path.join(dossierPaquets, paquet.fichier));
      } catch {
        return { ok: false, motif: "paquet-corrompu" };
      }
      if (contenu.length !== paquet.octets || empreinte(contenu) !== paquet.sha256) {
        return { ok: false, motif: "paquet-corrompu" };
      }
      const lieu = cible(installation, { creer: true });
      if (!lieu.ok) return lieu;
      // Reparer n'est pas installer : un mod absent du jeu ne se repare pas.
      const avant = photographierLeMod(lieu.racineDesMods, id);
      if (avant.length === 0) return { ok: false, motif: "mod-absent" };
      const sauvegarde = copierEtat(lieu, true);

      const garderLeBon = (p, dossier) => p.id !== id || (dossier === lieu.chemin && p.nom === paquet.fichier);
      try {
        poser(lieu, paquet.fichier, contenu, paquet.sha256);
        retirerDePartout(lieu.racineDesMods, garderLeBon);
        // Verification : le fichier relu est l'original, et il est seul.
        const apres = photographierLeMod(lieu.racineDesMods, id);
        const seul = apres.length === 1 && apres[0].dossier === lieu.chemin && apres[0].nom === paquet.fichier;
        if (!seul || empreinte(apres[0].contenu) !== paquet.sha256) {
          throw Object.assign(new Error("verification"), { code: "DRAFTELYX_VERIFICATION" });
        }
      } catch {
        try {
          retirerDePartout(lieu.racineDesMods, (p) => p.id !== id);
          for (const fichier of avant) {
            const temporaire = path.join(fichier.dossier, fichier.nom + SUFFIXE_TEMPORAIRE);
            try {
              ecrire(temporaire, fichier.contenu);
              fs.renameSync(temporaire, path.join(fichier.dossier, fichier.nom));
            } catch (erreur) {
              fs.rmSync(temporaire, { force: true });
              throw erreur;
            }
          }
          const revenu = photographierLeMod(lieu.racineDesMods, id);
          const identique =
            revenu.length === avant.length &&
            avant.every((a) => revenu.some((r) => r.dossier === a.dossier && r.nom === a.nom && r.contenu.equals(a.contenu)));
          if (!identique) throw new Error("retour incomplet");
        } catch {
          // L'historique ne note que ce qui a reussi ; l'echec va au journal des mods.
          return { ok: false, motif: "restauration-echouee" };
        }
        return { ok: false, motif: "reparation-echouee" };
      }
      noter("reparer", { mod: id, version: paquet.version });
      return { ok: true, version: paquet.version, sauvegarde };
    });
  }

  /** Ce que la page recoit du pack : ni chemin, ni empreinte. */
  function resume() {
    return {
      paquets: paquets().map((p) => ({ id: p.id, version: p.version, octets: p.octets })),
      sauvegardes: sauvegardes()
        .slice(0, SAUVEGARDES_MAX)
        .map((s) => ({
          id: s.id,
          quand: s.quand,
          automatique: s.automatique,
          jeu: s.jeu,
          mods: s.mods.map((m) => ({ id: m.id, version: m.version })),
        })),
      historique: historique()
        .slice(0, 50)
        .map((e) => ({ quand: e.quand, action: e.action, mod: e.mod ?? null, version: e.version ?? null })),
    };
  }

  return { installer, paquets, reinitialiser, reparer, restaurer, resume, retirer, sauvegarder, sauvegardes, historique };
}

module.exports = { SAUVEGARDES_MAX, comparerVersions, creerInstalleur, empreinte };
