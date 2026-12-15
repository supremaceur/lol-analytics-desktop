# -*- coding: utf-8 -*-
"""
DRAFTELYX Penetration -- mod World of Tanks (Python 2.7).

CE QUE FAIT CE MOD
    A gauche du viseur, en vue arcade et en vue tireur, il affiche DEUX
    nombres, en millimetres, pour le point que le joueur vise deja :
      1. la penetration de l'obus charge, a la distance de ce point ;
      2. le blindage effectif a ce point (epaisseur, angle, regles de
         l'obus), quand le jeu sait le donner.
    Decision du proprietaire, 12 decembre 2026, apres l'etude
    docs/memoire/jeux/wargaming/ETUDE-PENETRATION-BLINDAGE.md (depot du
    site). C'est un mod A PART : le mod Reticules reste un habillage.

D'OU VIENNENT LES NOMBRES
    Du calcul que le jeu fait LUI-MEME pour colorer son marqueur de canon
    (`AvatarInputHandler.gun_marker_ctrl._CrosshairShotResults`). Le mod
    enveloppe `getShotResult` : le jeu calcule sa couleur comme avant, et
    le mod rappelle ensuite les memes fonctions du client
    (`computePiercingPowerAtDist`, `_getAllCollisionDetails`,
    `_shouldRicochet`, `_computePenetrationArmor`). Il ne refait AUCUNE formule : si une de
    ces fonctions manque ou change, il n'affiche rien.

GARDE-FOUS (a ne pas elargir sans une nouvelle decision du proprietaire)
    - Au point vise seulement, et seulement quand le jeu colore son
      marqueur (cible adverse, vivante, a portee). Resultat « indefini »
      du jeu = rien a l'ecran.
    - Jamais de carte des zones d'un char, jamais de point faible
      signale, jamais de deplacement ni de verrouillage de la visee.
    - Ne touche ni a la lampe de blindage du jeu, ni au marqueur de
      canon, ni a sa couleur : le resultat du jeu est rendu tel quel.
    - Deux nombres, pas une promesse : ni « tir garanti », ni chance de
      penetrer, ni couleur ajoutee.
    - Le blindage se CACHE au moindre doute : ricochet annonce par le
      jeu, obus explosif, charge creuse derriere un premier blindage,
      couche sans epaisseur connue, plus de 999 mm.
    - Aucun reseau, aucun fichier ecrit, aucune publicite. Rien n'est
      garde sur les autres joueurs.

VERSION 0.1.2 (15 decembre 2026)
    Les 0.1.0 et 0.1.1 n'affichaient RIEN : elles renoncaient au
    chargement. Elles etaient ecrites d'apres le client RUSSE (Lesta,
    1.47) ; le client europeen (2.4.2.1) a un autre calcul :
    `computePiercingPowerAtDist` est dans le module, `getShotResult`
    recoit UN marqueur (`GunMarkerState`), et `computeDistanceFactor`
    n'existe pas. Etabli par le `game.log` du proprietaire.
    ⚠️ Ne lire que la branche EU de IzeBerg/wot-src, a la version du jeu.

LE MARQUEUR DE CANON DU JOUEUR COMPTE
    Le jeu ne fait ce calcul que si le marqueur de canon choisi dans les
    reglages du viseur porte l'indicateur de penetration (`gunTagType`
    dans GUN_TAG_SHOT_RESULT_TYPES). Sinon `getShotResult` n'est jamais
    appele : rien a l'ecran, et une ligne au journal le dit.

REGLE DE CONSTRUCTION
    Le mod ne doit JAMAIS gener le jeu : toute erreur est attrapee et
    notee dans le journal du client ; les gestes d'origine du jeu sont
    TOUJOURS executes, et leur resultat rendu sans y toucher.

⚠️ NIVEAU DE PREUVE. Tous les noms viennent du code publie du client
europeen 2.4.2.1 #1011 (relu le 15 decembre 2026) ; l'ordre des couches
rendues par le moteur n'y est pas ecrit. L'affichage d'une image par le
moteur (`GUI.Simple`) n'a jamais ete vu de facon certaine. RIEN ici n'a
ete verifie en jeu. Wargaming n'a rien approuve.
"""

ID_MOD = 'fr.draftelyx.penetration'
VERSION = '0.1.2'

DOSSIER_DES_TEXTURES = 'gui/maps/icons/draftelyx/penetration/'

# --- Mise en page, en pixels a l'echelle 1 de l'interface. -----------------
# x vers la droite, y vers le HAUT, a partir du centre du viseur. A GAUCHE :
# la droite est prise par le compteur de recharge du mod Reticules.
# ⚠️ Valeurs de depart, jamais vues en jeu.
PICTO_X = -152
PICTO_COTE = 28
CHIFFRE_X = -128          # centre du premier chiffre
PAS_CHIFFRE = 18
CASE = 32
LIGNE_PENETRATION_Y = 15
LIGNE_BLINDAGE_Y = -15
CHIFFRES_PAR_LIGNE = 3
PLAFOND = 999             # au-dela, on n'affiche pas

VUES = (1, 2)             # arcade, tireur
PERIODE = 0.1             # secondes entre deux battements
FRAICHEUR = 0.4           # un releve plus vieux n'est plus montre
ERREURS_AVANT_ARRET = 20
ERREURS_NOTEES = 3
BATTEMENTS_SANS_CALCUL = 300   # trente secondes de viseur a l'ecran sans un seul calcul du jeu

MODULE_DU_VISEUR = 'gui.Scaleform.daapi.view.battle.shared.crosshair.container'
CLASSE_DU_VISEUR = 'CrosshairPanelContainer'
GESTES_DU_VISEUR = ('_populate', '_dispose', 'active')
MARQUE_ACTIF = '_draftelyx_penetration_viseur_actif'

MODULE_DU_CALCUL = 'AvatarInputHandler.gun_marker_ctrl'
CLASSE_DU_CALCUL = '_CrosshairShotResults'
GESTE_DU_CALCUL = 'getShotResult'
FONCTIONS_DU_CALCUL = ('_getAllCollisionDetails', '_shouldRicochet', '_computePenetrationArmor')
NOMS_DE_LA_CLASSE = ('_SHELL_EXTRA_DATA',)
NOMS_DU_MODULE = ('_SHOT_RESULT', 'computePiercingPowerAtDist', 'constants')
COMPOSANT_DESTRUCTIBLE = '_CrosshairShotResults__isDestructibleComponent'

# Arguments de `getShotResult`, dans l'ordre, avec leurs valeurs par defaut.
ARGUMENTS = (('gunMarker', None), ('excludeTeam', 0), ('piercingMultiplier', 1))


# ============================================================
# Lecture -- ne fait qu'appeler les fonctions du client
# ============================================================

def lire_le_blindage(module, classe, obus, point, direction, entite):
    """Blindage effectif au point vise, en mm, ou None si on ne sait pas le dire.

    Suit les couches dans l'ordre ou le jeu les donne, jusqu'a la premiere
    qui blesse le char (`vehicleDamageFactor`), comme le fait le jeu.
    """
    donnees = classe._SHELL_EXTRA_DATA[obus.kind]
    if obus.kind == module.constants.SHELL_TYPES.HIGH_EXPLOSIVE:
        return None                              # autre mecanique : pas de nombre honnete
    couches = classe._getAllCollisionDetails(point, direction, entite)
    if not couches:
        return None
    destructible = getattr(classe, COMPOSANT_DESTRUCTIBLE, None)
    total, traversees, vues = 0.0, 0, set()
    for couche in couches:
        if destructible is not None and not destructible(entite, couche.compName):
            return None
        matiere = couche.matInfo
        if matiere is None:
            return None
        if (couche.compName, matiere.kind) in vues:
            continue
        if matiere.armor is None:
            return None
        cosinus = couche.hitAngleCos if matiere.useHitAngle else 1.0
        if classe._shouldRicochet(obus, cosinus, matiere):
            return None                          # le jeu annonce un ricochet
        if traversees and donnees.hasPenetrationLoss:
            return None                          # charge creuse apres un premier blindage
        total += classe._computePenetrationArmor(obus, cosinus, matiere)
        traversees += 1
        if matiere.vehicleDamageFactor:
            return total
        if matiere.collideOnceOnly:
            vues.add((couche.compName, matiere.kind))
    return None


def tir_du_marqueur(descripteur, marqueur):
    """Le tir du canon que ce marqueur suit, choisi comme le fait `getShotResult` (chars a deux canons)."""
    emplacement = descripteur.gunInstallations[marqueur.gunInstallationIndex]
    return descripteur.shot if emplacement.isMainInstallation() else emplacement.gun.shots[0]


def lire_le_tir(module, classe, joueur, marqueur, multiplicateur, resultat, journal=None):
    """Rend (penetration, blindage ou None), en mm, ou None si rien n'est a montrer.

    `resultat` est ce que le jeu vient de decider pour son marqueur :
    « indefini » (pas de cible, allie, epave) = rien.
    """
    if resultat == module._SHOT_RESULT.UNDEFINED or marqueur is None or marqueur.collData is None or joueur is None:
        return None
    tir = tir_du_marqueur(joueur.getVehicleDescriptor(), marqueur)
    distance = (marqueur.position - joueur.getOwnVehiclePosition()).length
    penetration = module.computePiercingPowerAtDist(tir.piercingPower, distance, tir.maxDistance, multiplicateur)
    if not penetration or penetration <= 0.0:
        return None                              # le client rend 0 au-dela de la portee de l'obus
    blindage = None
    try:
        blindage = lire_le_blindage(module, classe, tir.shell, marqueur.position, marqueur.direction,
                                    marqueur.collData.entity)
    except Exception as erreur:
        if journal is not None:
            journal('blindage illisible : %r' % (erreur,))
    return (penetration, blindage)


def chiffres_de(valeur):
    """« 212 » -> [2, 1, 2]. None si le nombre ne s'affiche pas (inconnu, negatif, > PLAFOND)."""
    if valeur is None:
        return None
    entier = int(valeur + 0.5)
    if entier < 0 or entier > PLAFOND:
        return None
    return [int(signe) for signe in str(entier)]


class Releve(object):
    """Le dernier tir lu, avec son heure : un releve trop vieux ne se montre plus."""

    def __init__(self, heure):
        self._heure = heure
        self._lecture = None
        self._quand = None
        self.recus = 0           # calculs du jeu recus pendant cette bataille

    def noter(self, lecture):
        self.recus += 1
        self._lecture = lecture
        self._quand = self._heure()

    def courant(self):
        if self._lecture is None or self._quand is None:
            return None
        if self._heure() - self._quand > FRAICHEUR:
            return None
        return self._lecture

    def oublier(self):
        self._lecture = None
        self._quand = None


# ============================================================
# Les images
# ============================================================

class Piece(object):
    """Une image du moteur. Ne redit au moteur que ce qui change."""

    def __init__(self, moteur, nom, journal):
        self._moteur = moteur
        self._journal = journal
        self._dit = {}
        composant = moteur.Simple(DOSSIER_DES_TEXTURES + nom + '.dds')
        self.composant = composant
        self._regler('materialFX', lambda: moteur.Simple.eMaterialFX.BLEND)
        self._regler('filterType', lambda: moteur.Simple.eFilterType.LINEAR)
        self._regler('widthMode', lambda: moteur.Simple.eSizeMode.PIXEL)
        self._regler('heightMode', lambda: moteur.Simple.eSizeMode.PIXEL)
        self._regler('visible', False)
        self._dit['visible'] = False
        moteur.addRoot(composant)

    def _regler(self, nom, valeur):
        try:
            setattr(self.composant, nom, valeur() if callable(valeur) else valeur)
        except Exception as erreur:
            self._journal('reglage %s refuse : %r' % (nom, erreur))

    def _dire(self, nom, valeur):
        if self._dit.get(nom) != valeur:
            self._dit[nom] = valeur
            setattr(self.composant, nom, valeur)

    def montrer(self, position, taille):
        self._dire('size', taille)
        self._dire('position', position)
        self._dire('visible', True)

    def cacher(self):
        self._dire('visible', False)

    def retirer(self):
        try:
            self.composant.visible = False
        finally:
            self._moteur.delRoot(self.composant)


class Calque(object):
    """Toutes nos images. `moteur` est le module `GUI` du client."""

    LIGNES = (('obus', LIGNE_PENETRATION_Y), ('plaque', LIGNE_BLINDAGE_Y))

    def __init__(self, moteur, journal=None):
        self._moteur = moteur
        self._journal = journal or (lambda message: None)
        self._pieces = {}
        self.pret = False

    def preparer(self):
        """Cree les images, cachees. Tout ou rien : sinon, on retire tout."""
        if self.pret:
            return True
        try:
            for picto, _ in self.LIGNES:
                self._pieces[picto] = Piece(self._moteur, picto, self._journal)
                for rang in range(CHIFFRES_PAR_LIGNE):
                    for chiffre in range(10):
                        self._pieces[(picto, rang, chiffre)] = Piece(self._moteur, 'chiffre_%d' % chiffre,
                                                                     self._journal)
            self.pret = True
            self._journal('images creees (%d)' % len(self._pieces))
        except Exception as erreur:
            self._journal('images non creees : %r' % (erreur,))
            self.retirer()
        return self.pret

    def cacher(self):
        for piece in self._pieces.values():
            piece.cacher()

    def retirer(self):
        pieces, self._pieces = self._pieces, {}
        self.pret = False
        for piece in pieces.values():
            try:
                piece.retirer()
            except Exception as erreur:
                self._journal('retrait : %r' % (erreur,))

    def dessiner(self, centre, ecran, echelle, profondeur, lecture):
        """`lecture` : (penetration, blindage ou None) en mm, ou None pour tout cacher."""
        largeur, hauteur = float(ecran[0]), float(ecran[1])
        if lecture is None or largeur <= 0 or hauteur <= 0:
            self.cacher()
            return
        visibles = set()

        def montrer(cle, x, y, cote):
            self._pieces[cle].montrer((centre[0] + 2.0 * x * echelle / largeur,
                                       centre[1] + 2.0 * y * echelle / hauteur, profondeur),
                                      (cote * echelle, cote * echelle))
            visibles.add(cle)

        for (picto, y), valeur in zip(self.LIGNES, lecture):
            chiffres = chiffres_de(valeur)
            if chiffres is None:
                continue
            montrer(picto, PICTO_X, y, PICTO_COTE)
            for rang, chiffre in enumerate(chiffres):
                montrer((picto, rang, chiffre), CHIFFRE_X + rang * PAS_CHIFFRE, y, CASE)
        for cle, piece in self._pieces.items():
            if cle not in visibles:
                piece.cacher()


# ============================================================
# Le battement : redessine le dernier releve
# ============================================================

class Afficheur(object):
    """Fait vivre le calque tant qu'un viseur du jeu existe.

    `rappel(delai, fonction)` et `annuler(identifiant)` : `BigWorld.callback`
    et `BigWorld.cancelCallback`.
    """

    def __init__(self, calque, releve, rappel, annuler, journal=None):
        self._calque = calque
        self._releve = releve
        self._rappel = rappel
        self._annuler = annuler
        self._journal = journal or (lambda message: None)
        self._viseur_du_jeu = None
        self._minuterie = None
        self._erreurs = 0
        self._battements = 0
        self._montre = False

    def demarrer(self, viseur_du_jeu):
        self._lacher()
        if not self._calque.preparer():
            return
        self._viseur_du_jeu = viseur_du_jeu
        self._erreurs = 0
        self._battements = 0
        self._montre = False
        self._releve.recus = 0
        self._battre()

    def _lacher(self):
        self._viseur_du_jeu = None
        self._releve.oublier()
        minuterie, self._minuterie = self._minuterie, None
        if minuterie is not None:
            try:
                self._annuler(minuterie)
            except Exception as erreur:
                self._journal('minuterie : %r' % (erreur,))

    def arreter(self, viseur_du_jeu=None):
        """Sans argument : arrete tout. Avec : seulement si c'est le notre."""
        if viseur_du_jeu is not None and viseur_du_jeu is not self._viseur_du_jeu:
            return
        self._lacher()
        self._calque.retirer()

    def _battre(self):
        self._minuterie = None
        if self._viseur_du_jeu is None:
            return
        try:
            self._dessiner()
            self._erreurs = 0
        except Exception as erreur:
            self._erreurs += 1
            if self._erreurs <= ERREURS_NOTEES:
                self._journal('battement : %r' % (erreur,))
            try:
                self._calque.cacher()
            except Exception:
                pass
            if self._erreurs >= ERREURS_AVANT_ARRET:
                self._journal('trop d\'erreurs : le mod s\'eteint jusqu\'a la prochaine bataille')
                self.arreter()
                return
        if self._viseur_du_jeu is not None:
            self._minuterie = self._rappel(PERIODE, self._battre)

    def _dessiner(self):
        viseur_du_jeu = self._viseur_du_jeu
        composant = viseur_du_jeu.component
        viseur = viseur_du_jeu.sessionProvider.shared.crosshair
        affiche = getattr(viseur_du_jeu, MARQUE_ACTIF, False)
        if (composant is None or viseur is None or not affiche or not composant.visible
                or viseur.getViewID() not in VUES):
            self._calque.cacher()
            return
        lecture = self._releve.courant()
        self._calque.dessiner(viseur.getOffset(), viseur.getSize(), viseur.getScaleFactor(),
                              composant.position.z, lecture)
        self._temoigner(lecture)

    def _temoigner(self, lecture):
        """Deux lignes au plus par bataille : de quoi savoir, apres coup, ou cela s'arrete."""
        if lecture is not None and not self._montre:
            self._montre = True
            self._journal('premiers nombres poses a l\'ecran')
        self._battements += 1
        if self._battements == BATTEMENTS_SANS_CALCUL and not self._releve.recus:
            self._journal('aucun calcul recu du jeu : marqueur de canon sans indicateur de penetration ?')


# ============================================================
# Les greffes
# ============================================================

def greffer_le_viseur(classe, afficheur, journal):
    """Enveloppe `_populate`, `_dispose` et `active` du viseur du jeu. Rend de quoi defaire."""
    origines = dict((nom, classe.__dict__.get(nom)) for nom in GESTES_DU_VISEUR)
    herites = dict((nom, getattr(classe, nom)) for nom in GESTES_DU_VISEUR)

    def prudemment(action, nom):
        try:
            return action()
        except Exception as erreur:
            journal('%s : %r' % (nom, erreur))
            return None

    def _populate(self, *arguments, **options):
        resultat = herites['_populate'](self, *arguments, **options)
        prudemment(lambda: afficheur.demarrer(self), 'demarrer')
        return resultat

    def _dispose(self, *arguments, **options):
        prudemment(lambda: afficheur.arreter(self), 'arreter')
        return herites['_dispose'](self, *arguments, **options)

    def active(self, etat, *arguments, **options):
        resultat = herites['active'](self, etat, *arguments, **options)
        prudemment(lambda: setattr(self, MARQUE_ACTIF, bool(etat)), 'active')
        return resultat

    for nom, enveloppe in (('_populate', _populate), ('_dispose', _dispose), ('active', active)):
        setattr(classe, nom, enveloppe)

    def defaire():
        for nom in GESTES_DU_VISEUR:
            if origines[nom] is None:
                try:
                    delattr(classe, nom)
                except AttributeError:
                    pass
            else:
                setattr(classe, nom, origines[nom])
        prudemment(afficheur.arreter, 'arreter')

    return defaire


def greffer_le_calcul(module, classe, releve, joueur_de, journal):
    """Enveloppe `getShotResult` : le jeu calcule, nous relisons. Rend de quoi defaire.

    Le resultat du jeu est rendu TEL QUEL, que notre lecture reussisse ou non.
    """
    origine = classe.__dict__.get(GESTE_DU_CALCUL)
    fonction = getattr(origine, '__func__', None) if isinstance(origine, classmethod) else None
    if fonction is None:
        raise AttributeError('%s n\'est pas une methode de classe de %s' % (GESTE_DU_CALCUL, classe.__name__))
    compte = {'erreurs': 0}

    def noter_l_erreur(message):
        compte['erreurs'] += 1
        if compte['erreurs'] <= ERREURS_NOTEES:
            journal(message)

    def getShotResult(cls, *arguments, **options):
        resultat = fonction(cls, *arguments, **options)
        try:
            recus = dict(ARGUMENTS)
            recus.update(zip([nom for nom, _ in ARGUMENTS], arguments))
            recus.update(options)
            releve.noter(lire_le_tir(module, cls, joueur_de(), recus['gunMarker'], recus['piercingMultiplier'],
                                     resultat, noter_l_erreur))
        except Exception as erreur:
            noter_l_erreur('lecture : %r' % (erreur,))
            try:
                releve.noter(None)
            except Exception:
                pass
        return resultat

    setattr(classe, GESTE_DU_CALCUL, classmethod(getShotResult))

    def defaire():
        setattr(classe, GESTE_DU_CALCUL, origine)
        releve.oublier()

    return defaire


# ============================================================
# Branchement au client -- seul endroit qui touche aux modules du jeu
# ============================================================

_etat = {'defaire': None}


def _journal(message):
    try:
        print '[%s %s] %s' % (ID_MOD, VERSION, message)
    except Exception:
        pass


def init():
    """Appele par le client au chargement du mod."""
    if _etat['defaire'] is not None:
        return
    try:
        import BigWorld
        import GUI
        viseur = getattr(__import__(MODULE_DU_VISEUR, fromlist=[CLASSE_DU_VISEUR]), CLASSE_DU_VISEUR)
        module = __import__(MODULE_DU_CALCUL, fromlist=[CLASSE_DU_CALCUL])
        calcul = getattr(module, CLASSE_DU_CALCUL)
        manquants = ([nom for nom in GESTES_DU_VISEUR if not callable(getattr(viseur, nom, None))]
                     + [nom for nom in FONCTIONS_DU_CALCUL + (GESTE_DU_CALCUL,) if not callable(getattr(calcul, nom, None))]
                     + [nom for nom in NOMS_DE_LA_CLASSE if not hasattr(calcul, nom)]
                     + [nom for nom in NOMS_DU_MODULE if not hasattr(module, nom)])
        if manquants:
            _journal('geste %s introuvable : le mod ne fait rien' % ', '.join(manquants))
            return
        releve = Releve(BigWorld.time)
        afficheur = Afficheur(Calque(GUI, _journal), releve, BigWorld.callback, BigWorld.cancelCallback, _journal)
        defaire_le_calcul = greffer_le_calcul(module, calcul, releve, BigWorld.player, _journal)
        defaire_le_viseur = greffer_le_viseur(viseur, afficheur, _journal)

        def defaire():
            defaire_le_calcul()
            defaire_le_viseur()
        _etat['defaire'] = defaire
        _journal('pret')
    except Exception as erreur:
        _journal('chargement abandonne, le jeu garde son viseur : %r' % (erreur,))


def fini():
    """Appele par le client a la fermeture."""
    defaire, _etat['defaire'] = _etat['defaire'], None
    if defaire is not None:
        try:
            defaire()
        except Exception as erreur:
            _journal('fermeture : %r' % (erreur,))
