# DRAFTELYX Desktop — instructions du dépôt

Enveloppe Electron du site DRAFTELYX (`https://draftelyx.fr/`), plus un
connecteur au client League of Legends et, depuis décembre 2026, le
socle du compagnon World of Tanks. JavaScript sans TypeScript,
CommonJS, types en JSDoc.

## La mémoire est dans l'autre dépôt

Ce dépôt ne porte **aucun** état de chantier. Tout est dans le dépôt du
site, `D:\Dev\lol-analytics` :

| Sujet | Où lire |
| --- | --- |
| World of Tanks — état, phase en cours, décisions | `docs/memoire/jeux/wargaming/ETAT.md`, puis la seule phase active de `ROADMAP.md` |
| World of Tanks — modules de ce dépôt | `docs/memoire/jeux/wargaming/ARCHITECTURE.md`, section « Desktop » |
| Contrat du pont `window.rift` | `lib/desktop/rift-bridge.ts` |

Le chantier World of Tanks avance **une phase à la fois**, avec arrêt et
validation du propriétaire entre chacune.

## Règles de ce dépôt

- **Ne jamais lancer World of Tanks**, ni écrire dans son dossier
  d'installation : `wot/` ne fait que lire. **Une seule exception**,
  levée par le propriétaire le 11 décembre 2026 (« Oui, lance le lot 3 »,
  Phase 5) : `wot/installeur-mods.js` pose et retire **nos** paquets
  `fr.draftelyx.*.wotmod` dans `mods/<version>/`, jamais un autre
  fichier ni un autre dossier, et jamais pendant que le jeu tourne. Les
  tests, eux, ne touchent que de faux dossiers.
- **World of Warships : même règle, même exception**, à la demande du
  propriétaire le 16 décembre 2026. `wows/mods.js` pose et retire notre réticule
  (`wows/mod/reglette.unbound`) et son entrée dans `crosshairs.xml`, dans
  `bin/<build>/res_mods/gui/` ; `wows/mod-resultats.js` pose et retire le mod
  des parties quittées dans `res_mods/PnFMods/DraftelyxResultats/`, avec
  `PnFModsLoader.py` vide s'il manque ; `wows/mod-bataille.js` pose et retire les
  barres d'équipes et les panneaux latéraux (`gui/unbound2/draftelyx/`,
  `PnFMods/DraftelyxNavires/`) et leurs entrées dans `gui/battle_elements.xml`,
  à partir de la liste officielle de la même version. Il pose aussi les stats de
  session (`PnFMods/DraftelyxSession/`, une ligne dans
  `gui/unbound2/pc/carousel.unbound`) et les PR des joueurs
  (`PnFMods/DraftelyxPR/`), affichés au-dessus des navires, et la pastille de marche :
  tous deux par des lignes dans `gui/unbound2/pc/battle/markers/ship_marker.unbound`.
  **Tout fichier `.py` en ASCII** : Python 2.7 refuse le reste, et le mod ne démarre
  pas (PR de la 1.2.37). Pas d'`import` des modules du jeu (`events`, `ui`…, ils sont
  fournis), ni d'`IOError`, `ValueError`, `IndexError` : refusés (relevé du 16 déc. 2026).
  Tester par `wows/tests/faux-jeu.js`, qui impose les mêmes interdits. `wows/tous-mods.js`, à la
  demande du propriétaire (16 déc. 2026), retire **tous** les mods, ceux des autres
  compris : il renomme `res_mods` en `res_mods-draftelyx-<date>` à côté, et le
  remet. `wows/matchmaking.js` (20 déc. 2026) lit `replays/tempArenaInfo.json` et rend les joueurs
  de la bataille à la page Matchmaking, qu'il ouvre : réglage éteint par défaut, lecture
  seule, **seuls pseudonymes de tiers rendus à la page**, jamais au journal.
  Garage HD (`garage-hd`, 20 déc. 2026, jamais vu en jeu) : cartes du port, pose comme la session
  mais change aussi six textes de `carousel.unbound` (carte, hauteur, grande vue imposee, une ou deux rangees : 0.1.2). Panneaux 0.2.2 : taille 120 par defaut, drapeau `taille-choisie` ; `garage-images.js` télécharge les images
  des navires chez `wows-gloss-icons.wgcdn.co` **seulement**, sans cookie.
  **Jamais d'effacement des fichiers d'un autre.** Rien ailleurs, jeu fermé.
  Récap des dégâts (`recap-degats`, 20 déc. 2026, jamais vu en jeu) : `PnFMods/DraftelyxDegats/` additionne
  `events.onReceiveDamagesOnShip` (secours : `onReceiveShellInfo`) pour le navire du joueur seul ; la forme
  exacte de ces annonces n'est PAS documentée, le programme accepte dictionnaire, objet ou couple et recopie
  les trois premières dans `python.log` : les lire avant de corriger.
  Résultat des deux équipes (23 déc. 2026) : `resultats.js` `lireEquipes`, appel `rift:wows-equipes` (`pont.js`, lecture des
  batailles allumée seulement), réglage `detailEnFin` qui ouvre `wows/batailles?equipes=<id>` à la fin d une bataille.
  Ouverture en fin de bataille (24 déc. 2026) : jamais pendant une autre bataille (`tempArenaInfo.json` présent), jamais sans résultats ;
  le journal dit pourquoi (« detail des equipes pas ouvert (…) »). Pas vue s ouvrir en 1.2.51 : l interrupteur (éteint par défaut) n était pas allumé.
  ⚠️ Pseudonymes de tiers : rendus à la page pour être affichés, jamais au journal ni gardés.
  ⚠️ ABANDONNÉ, ne pas reposer : le mod ci-dessous bloquait l écran des résultats (formules non compilées) ; le site ne le propose plus.
  Dégâts des équipes (`degats-equipes`, 23 déc. 2026, jamais vu en jeu) : `degats-equipes.js` lit le DERNIER replay
  terminé (tous les joueurs, `resultats.js`) et écrit `PnFMods/DraftelyxEquipes/degats-bataille.txt` — seule écriture
  jeu ouvert avec `pr-bataille.txt` ; numéros de compte et nombres de tiers, jamais au journal ni envoyés.
  `tableau-resultats.js` : ⚠️ le jeu NE LIT PAS `res_mods/gui/unbound/markup.xml` (constaté en jeu le 23 déc., 1.2.49 :
  aucune colonne). Depuis : un fichier à nous, `gui/unbound/mods/draftelyx_equipes.xml` (cinq blocs du tableau repris du
  fichier officiel de la version + nos colonnes), inscrit dans la section `<mods>` de `gui/uss_settings.xml` (fichier partagé).
  L'ancien `markup.xml` posé par la 1.2.49 est rendu au jeu à la pose comme au retrait. Les positions des colonnes par version du jeu sont dans le `.py` (`TABLES`).
  **Mods mis à jour sans installeur** (`mods-distants.js`, 1.2.47, demande du 20 déc. 2026) : l'application
  lit `wows/mod/manifeste.json` sur la branche `main` de CE dépôt et télécharge un mod plus récent que le sien
  (une adresse, empreinte SHA-256, `appMin`). ⚠️ Donc : après tout changement dans `wows/mod/`, monter la
  version du mod puis `node outils/manifeste-mods.js` (un essai échoue sinon) ; **pousser `main` publie les
  mods** à toutes les applications en 30 min, c'est une publication : accord du propriétaire. Relever `appMin`
  à la main si le mod a besoin d'un changement de code de l'application.
  Une seule écriture jeu ouvert : le texte `PnFMods/DraftelyxPR/pr-bataille.txt`, à nous
  (le jeu ne voit aucun fichier hors de son dossier). **Ne jamais y lire la cible
  ni calculer une avance** : ce serait une aide à la visée. Seule exception, décidée par
  le propriétaire le 16 déc. 2026 (équivalent d'un mod connu d'Aslain) : la pastille
  avance / arrêté / recule des navires visibles, sans vitesse chiffrée. Étude :
  `docs/memoire/jeux/wargaming/ETUDE-RETICULE-WOWS.md` du dépôt du site.
- **F1 Manager 2024 : même règle, même exception**, à la demande du
  propriétaire le 26 décembre 2026 (« même système que WoWs/WoT pour
  l'installation »). `f1m/mods.js` pose et retire **nos** fichiers
  `zz_draftelyx_<id>_P.pak|.ucas|.utoc` dans `F1Manager24\Content\Paks\`
  de l'installation Steam, jamais un autre fichier ni un autre dossier,
  et jamais pendant que le jeu tourne (il monte les paks au démarrage).
  Un mod = 1 à 3 fichiers (le HUD n'a qu'un .pak) ; retirer = supprimer,
  le jeu revient à l'identique. Détection par les bibliothèques Steam
  (`f1m/installation.js`, appid 2591280), contrôle `tasklist` direct
  comme WoWS. Paquets embarqués dans `f1m/paquets/` : après tout
  changement, monter la version du mod dans `manifeste.json` puis
  `node outils/manifeste-f1m.js` (il échoue sinon). Les mods sont
  fabriqués dans le dépôt `C:\dev\mod` (MODS.md y décrit chaque mod et
  le pipeline retoc) ; état et décisions côté jeu : ce dépôt-là.
  Tests sur faux dossiers seulement (`f1m/tests/`).
- **Ni changement de version, ni installeur, ni publication** sans
  autorisation explicite : `npm run release` publie sur GitHub et
  déclenche la mise à jour de tous les postes installés.
- **À chaque version publiée, mettre à jour le bouton de l'accueil du site**
  (demande du propriétaire, 16 décembre 2026 : il servait la 1.2.12 alors que
  la 1.2.32 était sortie) : `VERSION` dans
  `components/home/telechargement-desktop.tsx` du dépôt `lol-analytics`,
  poussé **après** la publication, sinon le lien est mort.
- **Le pont `window.rift` ne se modifie que par ajout optionnel.** Les
  versions déjà installées chargent le même site : un champ retiré ou
  renommé les casse.
- **Aucune dépendance ajoutée** pour les tests : ils tournent avec
  l'outil intégré à Node.
- Tout ce qui arrive du rendu (le site distant) est une entrée
  externe : la valider contre une liste fermée, et vérifier l'émetteur.

## Vérifier

```bash
npm test
```

Les tests de `wot/tests/` n'ont besoin ni d'Electron, ni de Windows, ni
du jeu : ils fabriquent de faux dossiers d'installation dans le dossier
temporaire. Le reste du dépôt (`main.js`, `lcu.js`, `maj.js`) n'a
**aucun** test.

## Organisation

| Fichier | Rôle |
| --- | --- |
| `main.js` | Fenêtre, navigation automatique, pont League of Legends |
| `preload.js` | Ce que le site voit : `window.rift` |
| `lcu.js` | Connecteur au client League of Legends |
| `maj.js`, `maj-etat.js` | Mise à jour : télécharge, puis demande avant d'installer. Depuis le 12 déc. 2026 la page affiche la version, le bouton de recherche et la proposition (`window.rift.maj`) ; `maj-etat.js` calcule l'état sans Electron (essais dans `tests/`) ; la boîte Windows ne reste qu'en repli quand aucune page n'écoute. **Tout nouveau fichier doit être ajouté à `build.files` de `package.json`**, sinon l'application installée ne démarre pas |
| `wot/` | World of Tanks : réglages locaux, reconnaissance de l'installation et du processus, suivi de session, bilans de bataille lus dans les replays (`replay.js`, `bilans.js`) et complétés par les fiches du mod Battle Report (`complement.js` : marques et détail du combat du mod 0.2.x, économie gardée brute et jamais calculée ; mod 0.2.1 embarqué depuis l'application 1.2.22, vu en jeu le 12 déc. 2026 ; `complement.tirs` : détail des tirs, et lignes par char visé du mod 0.2.2 — **0.2.2 embarqué dans l'application 1.2.25, jamais vu en jeu ; 0.3.0 embarqué dans l'application 1.2.26 (obus par type, comptés en bataille sur décision du propriétaire du 12 déc. 2026 — seule lecture permise pendant le combat), jamais vu en jeu** ; `fiches-mod.js`, lues hors du dossier du jeu), garage écrit par le mod Garage Insight (`garage.js`, lecture seule, rendu sous `garage` dans l'instantané) |
| `wows/` | World of Warships (W5, 16 déc. 2026) : trouve le jeu par le Game Center et lit les replays, application ouverte seulement ; éteint par défaut. `equipement.js` y lit les améliorations, signaux et compétences **du navire du joueur** ; `archive.js` garde une copie des replays hors du dossier du jeu ; `agent.js` et `lancement.js`, le guetteur qui ouvre l'application avec le jeu (trois ajouts pour la 1.2.33, pas essayés sur le vrai jeu). `resultats.js` déchiffre la fin du replay pour en sortir les résultats **du joueur du poste seul**, en nombres (décision du propriétaire du 16 déc. 2026, malgré le CLUF ; depuis la 1.2.32), avec sa **place** dans l'équipe pour chaque valeur (`rangs`, depuis la 1.2.33). **Lecture seule**, ni chemin, ni pseudonyme, ni numéro de compte rendus. Réutilise `wot/installation.js` et `wot/replay.js`. **Embarqué depuis l'application 1.2.31 ; lecture juste sur un vrai replay, jamais vu tourner sur le PC de jeu (16 déc. 2026).** État : `docs/memoire/jeux/wargaming/ETAT-WOWS.md` du dépôt du site Mod des parties quittées (`mod-resultats.js`), barres d'équipes et panneaux latéraux (`mod-bataille.js`) depuis la 1.2.35, jamais vus en jeu. Stats de session et PR des joueurs (`mod-bataille.js`, `pr-joueurs.js`, `site.js`) depuis la 1.2.37, corrigés en 1.2.38 (PR au-dessus des navires, pastille `marche-navires`, taille des panneaux) puis 1.2.39 (programmes refusés par le jeu, bouton de taille muet) et 1.2.40 (PR déposés dans le dossier du mod), à vérifier en jeu ; 1.2.41 : page Matchmaking ; 1.2.42 : mod Garage HD ; 1.2.43 : Garage HD en grande vue ; 1.2.44 : Garage HD sur deux rangees, panneaux a 120 % ; 1.2.45 et 1.2.46 : ressources du Garage HD recalees ; 1.2.47 : mods mis a jour sans installeur ; 1.2.48 : mod Recap des degats ; 1.2.49 : mod Degats des equipes ; 1.2.50 : ses colonnes par uss_settings.xml ; 1.2.51 : resultat des deux equipes (`rift:wows-equipes`) ; 1.2.52 : pas d ouverture pendant une autre bataille ; `site.js` appelle le site avec la session de la fenêtre, et envoie les pseudos de la bataille en cours, rien d'autre. Retrait de tous les mods (`tous-mods.js`) depuis la 1.2.36, jamais essayé sur un vrai pack. Réticule à réglette (`mods.js`, `mod/`) depuis la 1.2.34, s'affiche en jeu (propriétaire, 16 déc. 2026). |
| `wot/mods.js` | Phase 5, lot 2 : relève, en LECTURE SEULE, les paquets `fr.draftelyx.*.wotmod` présents dans le dossier `mods/` du jeu. N'écrit rien, n'ouvre aucun paquet. |
| `wot/installeur-mods.js`, `wot/paquets/` | Phase 5, lot 3 : pose, retire, sauvegarde et restaure nos paquets de mods (voir la règle ci-dessus). `wot/paquets/` porte les paquets embarqués et leur manifeste, régénérés par `node mod/embarquer.js` après chaque reconstruction d'un mod. |
| `f1m/` | F1 Manager 2024 (26 déc. 2026) : `installation.js` trouve le jeu par les bibliothèques Steam (lecture seule) ; `mods.js` pose et retire nos paks (voir la règle ci-dessus) ; `pont.js` expose `rift:f1m-obtenir` et `rift:f1m-mods` ; `f1m/paquets/` porte les 6 mods embarqués (hud, tyres, confidence, overtake, drs, dirtyair) et leur manifeste, régénéré par `node outils/manifeste-f1m.js`. **Jamais vu en jeu depuis l'application** (posé à la main jusqu'ici). |
| `d4/` | Diablo 4 (Phase 1, 27 déc. 2026) : `saison.js` valide le jeu de données de référence par saison (classes, compétences, affixes, builds, tiers S/A/B/C), JSON sous `d4/donnees/` — source éditoriale validée par le propriétaire, **aucune API Blizzard n'existe**. Contrainte durable (dépôt du site, `docs/memoire/decisions/diablo4-voie-ocr.md`) : OCR de capture d'écran seul, **jamais** de lecture mémoire, d'injection ni de modification de l'UI du jeu ; ne jamais lancer le jeu (il vit sur le poste de jeu du propriétaire). État et phases : `docs/memoire/jeux/diablo4/ETAT.md` du dépôt du site. Phase 2 (27 déc. 2026) : `catalogue.js` sert la saison courante, `build-actif.js` mémorise le build suivi du poste (liste fermée), `pont.js` expose `rift:d4-obtenir` et `rift:d4-build-actif` ; branché dans `main.js` et `preload.js` (`rift.d4`, ajout optionnel), `d4/*.js` et `d4/donnees/*` dans `build.files`. Phase 3 (27 déc. 2026) : overlay en jeu — `overlay.js` (fenêtre premier plan, avertissement DD7 avant toute donnée, raccourcis `Ctrl+Alt+O`/`Ctrl+Alt+L`, canaux `rift:d4-overlay-*` servis au seul rendu de la fenêtre), `overlay-reglages.js` (`d4-overlay.json`, liste fermée), page locale `d4/overlay/` (dans `build.files`) ; `rift.d4.overlay` exposé au site. **Jamais vu en vrai ; texte DD7 à valider.** |
| `mod/garage-insight/` | Mod World of Tanks (Phase 10, sous-phase 10.1), **Python 2.7**. Au garage seulement, écrit la configuration des chars du joueur (modules, équipements, équipage sans nom) dans un fichier JSON hors du dossier du jeu. Essais hors du jeu : `C:\dev\outils\python27\python.exe -B -m unittest discover -s tests`, depuis ce dossier. **Version 0.1.1 embarquée dans l'application 1.2.22 (12 déc. 2026), jamais vue en jeu.** Avant : **Version 0.1.0 : embarquée dans l'application 1.2.21 et vue en jeu le 11 déc. 2026 ; les sources sont en 0.1.1 (lecture de `isCrewFull`), non construite ni embarquée** — ne pas reconstruire son `dist/` sans accord de publication — `mod/embarquer.js` embarque tout `mod/*/dist` |
| `mod/battle-report/` | Mod World of Tanks (Phase 7), **Python 2.7** — celui du client du jeu. Écrit le résultat des batailles du joueur dans un fichier JSON hors du dossier du jeu. Essais hors du jeu : `C:\dev\outils\python27\python.exe -B -m unittest discover -s tests`, depuis ce dossier ; paquet : `construire.py` → `dist/`. **Jamais vérifié en jeu, jamais installé, jamais distribué** sans autorisation ; absent de l'installeur |
| `mod/penetration/` | Mod World of Tanks, **Python 2.7**. En bataille, à gauche du viseur : pénétration de l'obus du joueur à la distance du point visé et blindage effectif à ce point, en rappelant le calcul que le client fait pour colorer son marqueur (décision du propriétaire, 12 déc. 2026 ; étude dans le dépôt du site, `docs/memoire/jeux/wargaming/ETUDE-PENETRATION-BLINDAGE.md`). **Jamais de carte des zones, de point faible signalé ni d'aide à la visée ; ne pas élargir sans nouvelle décision.** Images : `node mod/penetration/source/dessins.js`. Essais : `C:\dev\outils\python27\python.exe -B -m unittest discover -s tests`, depuis ce dossier. **Version 0.1.0 embarquée dans l'application 1.2.28 : n'affiche rien en jeu (essai du 15 déc. 2026). Version 0.1.1 (1.2.29) : rien non plus, elle suivait le client russe. Version 0.1.2 (1.2.30), d'après le client européen 2.4.2.1 : jamais vue en jeu. Source du client : `IzeBerg/wot-src`, branche `EU`, seulement.** |
