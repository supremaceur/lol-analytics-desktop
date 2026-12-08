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

const { app, dialog } = require("electron");

/**
 * Branche la verification de mise a jour.
 *
 * @param {(message: string) => void} journal  Journalisation de l'app.
 * @param {() => Electron.BrowserWindow | null} fenetre  La fenetre
 *   principale, lue au moment de l'affichage et non capturee : elle
 *   peut etre recreee entre le branchement et la fin du telechargement.
 */
function brancherMiseAJour(journal, fenetre) {
  // ⚠️ EN DEVELOPPEMENT, ON NE VERIFIE RIEN.
  //
  // `app.isPackaged` est faux quand on lance `npm start` : la version
  // courante est alors celle de `package.json`, et `electron-updater`
  // refuse de toute facon de fonctionner hors paquet. Appeler quand
  // meme produirait une erreur a chaque lancement de developpement.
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
  const { autoUpdater } = require("electron-updater");

  // On telecharge tout seul, mais on n'installe RIEN sans accord.
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;

  // ⚠️ `autoUpdater` emet sur un `EventEmitter` : une erreur sans
  // ecouteur `error` ferait tomber le processus principal. Celui-ci
  // n'est donc pas optionnel.
  autoUpdater.on("error", (err) => {
    // Une panne reseau, un depot injoignable ou un `latest.yml` absent
    // passent par ici. Ce n'est PAS une raison d'alerter l'utilisateur :
    // l'application fonctionne, elle est seulement peut-etre perimee.
    journal(`maj: echec de la verification : ${err?.message || err}`);
  });

  autoUpdater.on("checking-for-update", () => {
    journal(`maj: verification (version courante ${app.getVersion()})`);
  });

  autoUpdater.on("update-not-available", (info) => {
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
  });

  autoUpdater.on("download-progress", (p) => {
    // Journalise par paliers de 25 % : une ligne par paquet TCP
    // remplirait le fichier pour rien.
    const pct = Math.floor(p.percent);
    if (pct % 25 === 0) journal(`maj: telechargement ${pct} %`);
  });

  autoUpdater.on("update-downloaded", async (info) => {
    const version = info?.version || "?";
    journal(`maj: version ${version} telechargee, attente de l'utilisateur`);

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
    const { response } = parent
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options);

    if (response === 0) {
      journal("maj: redemarrage demande par l'utilisateur");
      // `isSilent: true` evite un second assistant d'installation ;
      // `isForceRunAfter: true` relance l'application apres coup.
      autoUpdater.quitAndInstall(true, true);
    } else {
      journal("maj: reportee par l'utilisateur");
    }
  });

  // ⚠️ PAS AU PREMIER INSTANT : au lancement, la fenetre charge
  // draftelyx.fr et le connecteur LCU demarre. Lancer en plus un
  // telechargement de 82 Mo ferait concurrence a l'affichage sur une
  // connexion modeste. Quelques secondes suffisent a eviter cela.
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err) => {
      journal(`maj: verification impossible : ${err?.message || err}`);
    });
  }, 8000);
}

module.exports = { brancherMiseAJour };
