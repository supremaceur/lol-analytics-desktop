// =====================================================================
// DRAFTELYX — Mise a jour automatique
// =====================================================================
//
// Demande du proprietaire du 7 decembre 2026 : « peux tu integrer une
// verif de mise a jour dans l'application afin que l'application
// s'actualise si jamais on fait une nouvelle maj ».
//
// Politique retenue le meme jour : NOTIFIER, puis laisser l'utilisateur
// decider. L'application verifie au lancement, telecharge en arriere
// plan, et propose de redemarrer. Rien ne s'installe sans un clic.
//
// ---------------------------------------------------------------------
// ⚠️ POURQUOI PAS D'INSTALLATION SILENCIEUSE
// ---------------------------------------------------------------------
//
// L'application N'EST PAS SIGNEE : `package.json` ne porte aucun
// `certificateFile`. Sur Windows, `electron-updater` verifie normalement
// la signature du paquet avant de l'installer ; sans certificat, cette
// protection n'existe pas.
//
// Installer en silence du code non signe reviendrait a executer sur la
// machine de l'utilisateur un binaire dont rien n'atteste l'origine,
// sans qu'il le voie passer. Et une version cassee se propagerait sans
// point d'arret.
//
// La notification garde l'utilisateur dans la boucle. C'est ce que font
// VS Code, Slack et Discord.
//
// ⚠️ A REVOIR LE JOUR OU UN CERTIFICAT EXISTE : l'installation
// silencieuse deviendra defendable, pas avant.
//
// ---------------------------------------------------------------------
// ⚠️ IL FAUT `latest.yml` DANS LA RELEASE, SANS QUOI RIEN NE MARCHE
// ---------------------------------------------------------------------
//
// `electron-updater` n'interroge PAS l'API GitHub pour lister les
// versions : il telecharge `latest.yml` a la racine de la derniere
// release et y lit la version, le nom du fichier et son empreinte.
//
// Constate le 7 decembre : la release `v1.2.1` ne contenait QUE
// `DRAFTELYX-Setup-1.2.1.exe`. Sans `latest.yml`, la verification
// echoue en silence -- aucune erreur visible cote utilisateur.
//
// Il est genere et publie par `npm run release`, qui appelle
// `electron-builder --publish always`. Construire avec
// `build:installer` puis televerser l'exe a la main NE SUFFIT PAS.

// ---------------------------------------------------------------------
// ⚠️ DEPUIS LE 12 DECEMBRE 2026 : LA PAGE AFFICHE, CE MODULE DECIDE
// ---------------------------------------------------------------------
//
// Demande du proprietaire : version visible, bouton de recherche (sans
// lui, une mise a jour publiee apres le lancement n'etait vue qu'au
// redemarrage), et une proposition integree a l'application.
//
// La page recoit l'etat (`maj-etat.js`) par `window.rift.maj` et dessine
// la proposition elle-meme. La boite Windows ne reste qu'en REPLI : si
// aucune page n'ecoute (site d'avant cet ajout, ecran « hors ligne »),
// la mise a jour doit quand meme pouvoir s'installer.

const { app, dialog } = require("electron");
const { origineAutorisee } = require("./wot/decisions");
const { etatInitial, peutVerifier, suivant } = require("./maj-etat");

/** Laisse a la page le temps de se dire a l'ecoute avant la boite de repli. */
const DELAI_REPLI_MS = 4000;

/**
 * Branche la verification de mise a jour.
 *
 * @param {object} p
 * @param {(message: string) => void} p.journal  Journalisation de l'app.
 * @param {() => Electron.BrowserWindow | null} p.fenetre  La fenetre
 *   principale, lue au moment de l'affichage et non capturee : elle
 *   peut etre recreee entre le branchement et la fin du telechargement.
 * @param {Electron.IpcMain} p.ipcMain
 * @param {(hote: string) => boolean} p.estHoteAutorise
 */
function brancherMiseAJour({ journal, fenetre, ipcMain, estHoteAutorise }) {
  let etat = etatInitial(app.getVersion(), app.isPackaged);
  /** Identifiant du contenu dont la page a demande l'etat depuis son chargement. */
  let pageALEcoute = null;
  let autoUpdater = null;

  const prevenirLaPage = () => {
    const cible = fenetre();
    if (!cible || cible.isDestroyed()) return;
    try {
      cible.webContents.send("rift:maj-changement", etat);
    } catch (erreur) {
      journal(`maj: page non prevenue : ${erreur?.message || erreur}`);
    }
  };

  const avancer = (evenement) => {
    const apres = suivant(etat, evenement);
    if (apres === etat) return;
    etat = apres;
    prevenirLaPage();
  };

  // ⚠️ Tout ce qui arrive de la page est une entree externe : l'emetteur
  // doit etre une page du site, pas un cadre tiers. Meme regle que le
  // pont World of Tanks.
  const appelAutorise = (evenement) => origineAutorisee(evenement?.senderFrame?.url, estHoteAutorise, app.isPackaged);

  const ecoute = () => {
    const cible = fenetre();
    return !!cible && !cible.isDestroyed() && pageALEcoute === cible.webContents.id;
  };

  const installer = () => {
    if (etat.etat !== "prete" || !autoUpdater) return false;
    journal("maj: redemarrage demande par l'utilisateur");
    // `isSilent: true` evite un second assistant d'installation ;
    // `isForceRunAfter: true` relance l'application apres coup.
    autoUpdater.quitAndInstall(true, true);
    return true;
  };

  const verifier = () => {
    if (!autoUpdater || !peutVerifier(etat)) return false;
    avancer({ type: "verification" });
    autoUpdater.checkForUpdates().catch((err) => {
      journal(`maj: verification impossible : ${err?.message || err}`);
      avancer({ type: "erreur" });
    });
    return true;
  };

  ipcMain.handle("rift:maj-obtenir", (evenement) => {
    if (!appelAutorise(evenement)) return null;
    pageALEcoute = evenement.sender.id;
    // Une navigation complete charge une autre page : elle devra se
    // redire a l'ecoute. Les changements de page internes au site ne
    // passent pas par ici.
    evenement.sender.once("did-navigate", () => {
      if (pageALEcoute === evenement.sender.id) pageALEcoute = null;
    });
    return etat;
  });

  ipcMain.handle("rift:maj-verifier", (evenement) => {
    if (!appelAutorise(evenement)) return { ok: false, motif: "origine-refusee" };
    if (etat.etat === "inactive") return { ok: false, motif: "inactive", etat };
    if (!verifier()) return { ok: false, motif: "deja-en-cours", etat };
    return { ok: true, etat };
  });

  ipcMain.handle("rift:maj-installer", (evenement) => {
    if (!appelAutorise(evenement)) return { ok: false, motif: "origine-refusee" };
    return installer() ? { ok: true, etat } : { ok: false, motif: "rien-a-installer", etat };
  });

  ipcMain.handle("rift:maj-reporter", (evenement) => {
    if (!appelAutorise(evenement)) return { ok: false, motif: "origine-refusee" };
    if (etat.etat !== "prete") return { ok: false, motif: "rien-a-installer", etat };
    journal("maj: reportee par l'utilisateur");
    avancer({ type: "reportee" });
    return { ok: true, etat };
  });

  // ⚠️ EN DEVELOPPEMENT, ON NE VERIFIE RIEN.
  //
  // `app.isPackaged` est faux quand on lance `npm start` : la version
  // courante est alors celle de `package.json`, et `electron-updater`
  // refuse de toute facon de fonctionner hors paquet. Appeler quand
  // meme produirait une erreur a chaque lancement de developpement.
  // La page recoit l'etat « inactive » et la version, rien de plus.
  if (!app.isPackaged) {
    journal("maj: ignoree, application non empaquetee (developpement)");
    return;
  }

  // ⚠️ `require` ICI, PAS EN TETE DE FICHIER.
  //
  // `electron-updater` INSTANCIE `autoUpdater` au moment de l'import,
  // et le constructeur lit aussitot `app.getVersion()`. Hors Electron
  // -- ou avant que `app` soit pret -- cela jette
  // `Cannot read properties of undefined (reading 'getVersion')`.
  //
  // Constate le 7 decembre en chargeant ce module avec Node pur. Un
  // import en tete de fichier aurait fait tomber le processus avant
  // meme d'atteindre le garde `isPackaged` ci-dessus.
  ({ autoUpdater } = require("electron-updater"));

  // On telecharge tout seul, mais on n'installe RIEN sans accord.
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;

  // ⚠️ `autoUpdater` emet sur un `EventEmitter` : une erreur sans
  // ecouteur `error` ferait tomber le processus principal. Celui-ci
  // n'est donc pas optionnel.
  autoUpdater.on("error", (err) => {
    // Une panne reseau, un depot injoignable ou un `latest.yml` absent
    // passent par ici. La page le dit sobrement (« verification
    // impossible ») ; le detail ne va qu'au journal.
    journal(`maj: echec de la verification : ${err?.message || err}`);
    avancer({ type: "erreur" });
  });

  autoUpdater.on("checking-for-update", () => {
    journal(`maj: verification (version courante ${app.getVersion()})`);
    avancer({ type: "verification" });
  });

  autoUpdater.on("update-not-available", (info) => {
    avancer({ type: "a-jour", maintenant: Date.now() });
    // ⚠️ `info.version` est la version PUBLIEE, pas celle qui tourne.
    //
    // L'ancien message n'affichait que la premiere, ce qui se lisait
    // « vous etes en 1.2.3 » alors que l'application tournait en 1.2.5 --
    // observe le 8 decembre 2026, deux lignes apres un
    // « version courante 1.2.5 » qui disait l'inverse.
    //
    // Les deux sont donc nommees. Quand la version locale est PLUS
    // RECENTE que la publiee -- une installation manuelle, un build local
    // non publie -- on le dit explicitement : c'est une situation
    // normale, mais elle doit etre lisible plutot que deroutante.
    const locale = app.getVersion();
    const publiee = info?.version || "?";
    if (publiee !== "?" && publiee !== locale) {
      journal(
        `maj: aucune mise a jour (locale ${locale}, publiee ${publiee} — build local non publie)`,
      );
      return;
    }
    journal(`maj: deja a jour (${locale})`);
  });

  autoUpdater.on("update-available", (info) => {
    journal(`maj: version ${info?.version} disponible, telechargement`);
    avancer({ type: "disponible", version: info?.version, maintenant: Date.now() });
  });

  let dernierPalier = -1;
  autoUpdater.on("download-progress", (p) => {
    avancer({ type: "progression", pourcent: p?.percent });
    // Journalise par paliers de 25 % : une ligne par paquet TCP
    // remplirait le fichier pour rien.
    const palier = Math.floor((Number(p?.percent) || 0) / 25);
    if (palier !== dernierPalier) {
      dernierPalier = palier;
      journal(`maj: telechargement ${palier * 25} %`);
    }
  });

  autoUpdater.on("update-downloaded", (info) => {
    const version = info?.version || "?";
    journal(`maj: version ${version} telechargee, attente de l'utilisateur`);
    avancer({ type: "prete", version: info?.version });

    // REPLI : aucune page du site n'ecoute. On attend un instant -- la
    // page peut etre en train de charger -- puis on propose par la boite
    // Windows, comme avant.
    setTimeout(() => {
      if (ecoute() || etat.etat !== "prete" || etat.reportee) return;
      proposerParBoite(version).catch((err) => journal(`maj: boite de repli : ${err?.message || err}`));
    }, DELAI_REPLI_MS);
  });

  async function proposerParBoite(version) {
    journal("maj: aucune page a l'ecoute, proposition par la boite Windows");
    const parent = fenetre();
    const options = {
      type: "info",
      buttons: ["Redémarrer maintenant", "Plus tard"],
      defaultId: 0,
      cancelId: 1,
      title: "Mise à jour disponible",
      message: `DRAFTELYX ${version} est prête à être installée.`,
      detail:
        "L'application va redémarrer pour appliquer la mise à jour. " +
        "Tu peux aussi la reporter : elle sera proposée au prochain " +
        "lancement.",
    };

    // ⚠️ `showMessageBox` AVEC la fenetre en parent quand elle existe :
    // sans parent, la boite peut s'ouvrir DERRIERE l'application, et
    // l'utilisateur voit une application figee sans comprendre pourquoi.
    const { response } = parent && !parent.isDestroyed()
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options);

    if (response === 0) installer();
    else {
      journal("maj: reportee par l'utilisateur");
      avancer({ type: "reportee" });
    }
  }

  // ⚠️ PAS AU PREMIER INSTANT : au lancement, la fenetre charge
  // draftelyx.fr et le connecteur LCU demarre. Lancer en plus un
  // telechargement de 82 Mo ferait concurrence a l'affichage sur une
  // connexion modeste. Quelques secondes suffisent a eviter cela.
  setTimeout(verifier, 8000);
}

module.exports = { brancherMiseAJour };