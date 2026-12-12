# -*- coding: utf-8 -*-
"""
DRAFTELYX Reticule « losange cyan » -- mod World of Tanks (Python 2.7).

CE QUE FAIT CE MOD
    1. Il pose NOTRE dessin (un losange cyan ouvert) au centre du viseur,
       la ou le jeu met son repere central, en vue arcade et en vue tireur.
    2. Il montre la recharge du canon DU JOUEUR : un grand anneau autour
       du losange, qui se remplit en ambre puis passe au cyan ; a droite,
       une jauge, le temps restant avec une decimale, puis « PRET » quand
       le jeu dit que le canon est charge.
    3. Il MASQUE ce qu'il remplace dans le viseur du jeu (version 0.2.0,
       demande du proprietaire du 12 decembre 2026) : le repere central
       toujours, l'anneau et le compte a rebours de recharge du jeu
       seulement tant que les notres sont a l'ecran. Par l'opacite, dans
       ce que le jeu envoie a son viseur : rien n'est enregistre dans les
       reglages du joueur.

CE QU'IL NE TOUCHE PAS
    Le marqueur de canon, sa couleur (l'indication de penetration du jeu),
    le cercle de dispersion, la grille, l'etat du char, le chargeur, la
    distance, le zoom, les reglages du joueur, les commandes de tir :
    tout cela reste celui du jeu, a sa place a lui.
    Le mod ne calcule RIEN : ni penetration, ni point faible, ni
    precision. Il ne lit rien sur les autres joueurs. Aucun reseau, aucun
    fichier ecrit, aucune publicite.

D'OU VIENT LA RECHARGE
    Du controleur de munitions du client, relu a chaque battement :
    `getGunReloadingState()` -- l'etat meme que le viseur du jeu affiche,
    corrections de duree comprises (changement d'obus, module touche,
    equipage). Jamais d'un clic, d'un delai fixe ni d'une statistique.

    Canons NON pris en charge -- le compteur se CACHE et le jeu garde son
    affichage : rechargement automatique, tir automatique, canons doubles
    ou jumeles, rechargement pilote, tir supplementaire, calibrage d'obus,
    chargeur illimite, rafales. Un doute = on cache, plutot qu'annoncer
    un canon pret qui ne l'est pas. « PRET » veut dire « charge », pas
    « le tir est possible dans tous les cas ».

VERSION 0.2.0 -- MODE_ESSAI = False
    ⚠️ La version 0.1.x devait d'abord etre VUE en jeu avant de masquer
    quoi que ce soit ; elle ne l'a pas ete de facon certaine. Si le moteur
    cree nos images sans erreur mais ne les dessine pas, le joueur n'a
    plus ni repere central ni anneau de recharge : retirer le mod, ou
    remettre MODE_ESSAI = True (le jeu garde alors tout son viseur).
    Les noms des opacites (`centerAlphaValue`, `reloaderAlphaValue`,
    `reloaderTimerAlphaValue`) sont relus dans `crosshair/plugins.py`
    publie ; ce que chacune masque exactement n'a JAMAIS ete vu.

REGLE DE CONSTRUCTION
    Le mod ne doit JAMAIS gener le jeu : toute erreur est attrapee et
    notee dans le journal du client ; les gestes d'origine du jeu sont
    TOUJOURS executes. Apres trop d'erreurs de suite, le mod s'eteint.

⚠️ NIVEAU DE PREUVE. Les noms viennent du code publie du client
2.4.2 (`CrosshairPanelContainer` : `_populate`, `_dispose`,
`setSettings`, `active`, `component` ; `CrosshairDataProxy` : `getViewID`,
`getOffset`, `getSize`, `getScaleFactor` ; `AmmoController` :
`getGunSettings`, `getGunReloadingState`, `getCurrentShells`).
L'affichage d'une image par le moteur (`GUI.Simple`) n'a JAMAIS ete vu
en jeu sur cette version. RIEN ici n'a ete verifie en jeu. Voir, dans le
depot du site, docs/memoire/jeux/wargaming/ETUDE-MODS-POSSIBLES.md, § 6 ter.
"""

ID_MOD = 'fr.draftelyx.reticules'
VERSION = '0.2.0'

# True : le viseur du jeu reste entier sous nos images (voir plus haut).
MODE_ESSAI = False

DOSSIER_DES_TEXTURES = 'gui/maps/icons/draftelyx/reticule/'

# --- Mise en page, en pixels a l'echelle 1 de l'interface. -----------------
# x vers la droite, y vers le HAUT, a partir du centre du viseur.
# ⚠️ Valeurs de depart, jamais vues en jeu : a regler apres l'essai.
COTE_DECOR = 96
JAUGE_X = 76
JAUGE_LARGEUR = 6
JAUGE_HAUTEUR = 56
TEXTE_X = 96            # centre du premier signe
CASE = 32               # les signes sont des images de 32 x 32
PAS_CHIFFRE = 18
PAS_VIRGULE = 11
PRET_X = 132            # centre du mot, image de 128 x 32
PRET_TAILLE = (128, 32)
# L'anneau de recharge (`source/anneau.js`) : images de 256 points pour un
# cercle de 100 points de rayon, affichees sur COTE_ANNEAU pixels -- soit
# un rayon de 62,5 pixels, entre le losange et la jauge.
COTE_ANNEAU = 160
ARCS = 24
ARC_COTE = 40           # image de 64 points, a la meme echelle que l'anneau
ARC_RAYON = 62.5

# Ce que le mod masque dans le viseur du jeu, par niveau.
MASQUE_AUCUN, MASQUE_REPERE, MASQUE_RECHARGE = 0, 1, 2
OPACITES_MASQUEES = {
    MASQUE_AUCUN: (),
    MASQUE_REPERE: ('centerAlphaValue',),
    MASQUE_RECHARGE: ('centerAlphaValue', 'reloaderAlphaValue', 'reloaderTimerAlphaValue'),
}
MARQUE_REGLAGES = '_draftelyx_reglages_du_jeu'

# Vues du viseur (`CROSSHAIR_VIEW_ID`) ou le mod s'affiche : arcade, tireur.
# Artillerie (3), apres la destruction et en spectateur (4) : rien.
VUES = (1, 2)

PERIODE = 0.05          # secondes entre deux battements
ERREURS_AVANT_ARRET = 20

MODULE_DU_JEU = 'gui.Scaleform.daapi.view.battle.shared.crosshair.container'
CLASSE_DU_JEU = 'CrosshairPanelContainer'
GESTES = ('_populate', '_dispose', 'setSettings', 'active')

# Pose sur le viseur du jeu par notre enveloppe de `active` : vrai tant que
# le jeu garde son viseur a l'ecran.
MARQUE_ACTIF = '_draftelyx_viseur_actif'

CACHE = ('cache',)
PRET = ('pret',)


# ============================================================
# Lecture de la recharge -- fonctions pures, sans le jeu
# ============================================================

def canon_exclu(reglages):
    """Vrai si ce canon a une mecanique que notre compteur ne sait pas lire.

    Toute lecture qui echoue vaut exclusion : dans le doute, on se cache.
    """
    try:
        if not reglages.vehicleID:
            return True                      # reglages pas encore recus
        if reglages.hasAutoReload() or reglages.hasAutoShoot() or reglages.hasExtraShot():
            return True
        if reglages.isDualGun or reglages.isTwinGun or reglages.isControllableReload:
            return True
        if reglages.isShellCalibration or reglages.isUnlimitedClip:
            return True
        if reglages.temperatureParams is not None:
            return True
        return reglages.burst.size > 1
    except Exception:
        return True


def lire_recharge(munitions):
    """Ce que le compteur doit montrer : CACHE, PRET ou ('recharge', reste, part).

    `reste` est en secondes, `part` va de 0 (vient de tirer) a 1 (charge).
    """
    reglages = munitions.getGunSettings()
    if canon_exclu(reglages):
        return CACHE
    etat = munitions.getGunReloadingState()
    if etat.isReloadingBlocked():
        return CACHE
    actuel = etat.getActualValue()
    if actuel < 0:
        return CACHE                         # plus d'obus : le jeu le dit lui-meme
    if etat.isReloading():
        if actuel <= 0:
            return CACHE                     # le client attend la duree du serveur
        base = etat.getBaseValue()
        reste = max(0.0, float(etat.getTimeLeft()))
        if base <= 0:
            return ('recharge', reste, 0.0)
        return ('recharge', reste, min(1.0, max(0.0, 1.0 - reste / float(base))))
    quantite, dans_le_chargeur = munitions.getCurrentShells()
    disponibles = dans_le_chargeur if reglages.isCassetteClip else quantite
    if disponibles <= 0:
        return CACHE
    return PRET


def arcs_allumes(part):
    """Combien des ARCS arcs montrer pour une recharge avancee de `part` (0 a 1)."""
    return min(ARCS, max(0, int(ARCS * part + 0.5)))


def lieu_de_l_arc(rang):
    """Centre de l'arc `rang`, en pixels : sens des aiguilles d'une montre, depuis le haut."""
    import math
    angle = math.radians((rang + 0.5) * 360.0 / ARCS)
    return (ARC_RAYON * math.sin(angle), ARC_RAYON * math.cos(angle))


def signes_du_compte(reste):
    """« 4,2 s » -> ['chiffre_4', 'virgule', 'chiffre_2', 's']. Plafonne a 99,9."""
    dixiemes = min(999, max(0, int(reste * 10.0 + 0.5)))
    unites, dixieme = divmod(dixiemes, 10)
    signes = []
    if unites >= 10:
        signes.append('chiffre_%d' % (unites // 10))
    signes.append('chiffre_%d' % (unites % 10))
    signes.append('virgule')
    signes.append('chiffre_%d' % dixieme)
    signes.append('s')
    return signes


def poser_les_signes(signes):
    """Rend [(rang du chiffre ou None, nom, x du centre en pixels)]."""
    poses, x, rang = [], TEXTE_X, 0
    for nom in signes:
        if nom == 'virgule':
            poses.append((None, nom, x - (PAS_CHIFFRE - PAS_VIRGULE) / 2.0))
            x += PAS_VIRGULE
        elif nom == 's':
            poses.append((None, nom, x))
            x += PAS_CHIFFRE
        else:
            poses.append((rang, nom, x))
            rang += 1
            x += PAS_CHIFFRE
    return poses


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
        # Memes reglages que la seule image que le jeu pose lui-meme ainsi
        # (AvatarInputHandler/AimingSystems/ShadowEffect.py). Les ancrages
        # restent ceux du moteur : au centre.
        self._regler('materialFX', lambda: moteur.Simple.eMaterialFX.BLEND)
        self._regler('filterType', lambda: moteur.Simple.eFilterType.LINEAR)
        self._regler('widthMode', lambda: moteur.Simple.eSizeMode.PIXEL)
        self._regler('heightMode', lambda: moteur.Simple.eSizeMode.PIXEL)
        self._regler('visible', False)
        self._dit['visible'] = False
        moteur.addRoot(composant)

    def _regler(self, nom, valeur):
        # Un reglage que cette version du moteur n'aurait pas ne doit pas
        # empecher les autres.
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

    NOMS_FIXES = ('decor', 'rail', 'plein_ambre', 'plein_cyan', 'virgule', 's', 'pret',
                  'anneau_rail', 'anneau_pret') + tuple('arc_%02d' % rang for rang in range(ARCS))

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
            for nom in self.NOMS_FIXES:
                self._pieces[nom] = Piece(self._moteur, nom, self._journal)
            for rang in range(3):
                for chiffre in range(10):
                    nom = 'chiffre_%d' % chiffre
                    self._pieces[(rang, nom)] = Piece(self._moteur, nom, self._journal)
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
        """Pose le losange au centre du viseur, et le compteur selon `lecture`.

        `centre` : decalage du viseur, de -1 a 1, y vers le haut (celui du jeu).
        `ecran`  : largeur et hauteur en pixels.
        """
        largeur, hauteur = float(ecran[0]), float(ecran[1])
        if largeur <= 0 or hauteur <= 0:
            self.cacher()
            return

        def lieu(x, y):
            return (centre[0] + 2.0 * x * echelle / largeur,
                    centre[1] + 2.0 * y * echelle / hauteur,
                    profondeur)

        def taille(l, h):
            return (l * echelle, h * echelle)

        visibles = set()

        def montrer(cle, x, y, l, h):
            self._pieces[cle].montrer(lieu(x, y), taille(l, h))
            visibles.add(cle)

        montrer('decor', 0, 0, COTE_DECOR, COTE_DECOR)
        if lecture[0] != 'cache':
            montrer('rail', JAUGE_X, 0, JAUGE_LARGEUR, JAUGE_HAUTEUR)
            montrer('anneau_rail', 0, 0, COTE_ANNEAU, COTE_ANNEAU)
            if lecture[0] == 'pret':
                montrer('anneau_pret', 0, 0, COTE_ANNEAU, COTE_ANNEAU)
                montrer('plein_cyan', JAUGE_X, 0, JAUGE_LARGEUR, JAUGE_HAUTEUR)
                montrer('pret', PRET_X, 0, PRET_TAILLE[0], PRET_TAILLE[1])
            else:
                _, reste, part = lecture
                for rang in range(arcs_allumes(part)):
                    x, y = lieu_de_l_arc(rang)
                    montrer('arc_%02d' % rang, x, y, ARC_COTE, ARC_COTE)
                plein = int(JAUGE_HAUTEUR * part + 0.5)
                if plein > 0:
                    # Ancree au centre : on la descend pour qu'elle monte du bas.
                    montrer('plein_ambre', JAUGE_X, (plein - JAUGE_HAUTEUR) / 2.0, JAUGE_LARGEUR, plein)
                for rang, nom, x in poser_les_signes(signes_du_compte(reste)):
                    montrer(nom if rang is None else (rang, nom), x, 0, CASE, CASE)
        for cle, piece in self._pieces.items():
            if cle not in visibles:
                piece.cacher()


# ============================================================
# Le battement : relit le jeu, redessine
# ============================================================

class Reticule(object):
    """Fait vivre le calque tant qu'un viseur du jeu existe.

    `rappel(delai, fonction)` rend un identifiant, `annuler(identifiant)`
    l'annule : ce sont `BigWorld.callback` et `BigWorld.cancelCallback`.
    """

    def __init__(self, calque, rappel, annuler, journal=None):
        self._calque = calque
        self._rappel = rappel
        self._annuler = annuler
        self._journal = journal or (lambda message: None)
        self._viseur_du_jeu = None
        self._minuterie = None
        self._erreurs = 0
        self._recharge_signalee = False
        # Ce que le jeu doit masquer de son viseur, et ce qu'on lui a dit.
        # `renvoyer(viseur_du_jeu, niveau)` est pose par `greffer`.
        self.masque = MASQUE_AUCUN
        self.renvoyer = None

    @property
    def actif(self):
        return self._viseur_du_jeu is not None

    def preparer(self):
        return self._calque.preparer()

    @property
    def pret(self):
        return self._calque.pret

    def demarrer(self, viseur_du_jeu):
        """`viseur_du_jeu` : l'instance de `CrosshairPanelContainer` qui vient de naitre."""
        self._lacher()
        if not self._calque.preparer():
            return
        self._viseur_du_jeu = viseur_du_jeu
        self._erreurs = 0
        self._recharge_signalee = False
        self._battre()

    def _lacher(self):
        self._viseur_du_jeu = None
        self.masque = MASQUE_AUCUN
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
        self._masquer(MASQUE_AUCUN)      # le jeu retrouve son viseur entier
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
            if self._erreurs <= 3:
                self._journal('battement : %r' % (erreur,))
            try:
                self._calque.cacher()
            except Exception:
                pass
            self._masquer(MASQUE_AUCUN)
            if self._erreurs >= ERREURS_AVANT_ARRET:
                self._journal('trop d\'erreurs : le mod s\'eteint jusqu\'a la prochaine bataille')
                self.arreter()
                return
        if self._viseur_du_jeu is not None:
            self._minuterie = self._rappel(PERIODE, self._battre)

    def _dessiner(self):
        viseur_du_jeu = self._viseur_du_jeu
        composant = viseur_du_jeu.component
        partage = viseur_du_jeu.sessionProvider.shared
        viseur = partage.crosshair
        # Interface masquee, menu plein ecran : le viseur du jeu se cache,
        # nous aussi -- au battement suivant.
        # Pendant le chargement de la bataille, le jeu n'a pas encore mis
        # son viseur a l'ecran (`active(True)`) : nous non plus.
        affiche = getattr(viseur_du_jeu, MARQUE_ACTIF, False)
        if (composant is None or viseur is None or not affiche or not composant.visible
                or viseur.getViewID() not in VUES):
            self._calque.cacher()
            self._masquer(MASQUE_AUCUN)
            return
        munitions = partage.ammo
        lecture = CACHE
        if munitions is not None:
            try:
                lecture = lire_recharge(munitions)
            except Exception as erreur:
                # Le losange reste ; seul le compteur se cache.
                if not self._recharge_signalee:
                    self._recharge_signalee = True
                    self._journal('recharge illisible, compteur cache : %r' % (erreur,))
        self._calque.dessiner(viseur.getOffset(), viseur.getSize(), viseur.getScaleFactor(),
                              composant.position.z, lecture)
        # Seulement APRES avoir dessine : on ne retire au joueur que ce que
        # nos images viennent de remplacer. Compteur cache (canon non pris
        # en charge, recharge illisible) : le jeu garde son anneau.
        self._masquer(MASQUE_REPERE if lecture[0] == 'cache' else MASQUE_RECHARGE)

    def _masquer(self, niveau):
        if niveau == self.masque or self.renvoyer is None or self._viseur_du_jeu is None:
            return
        self.masque = niveau
        try:
            self.renvoyer(self._viseur_du_jeu, niveau)
        except Exception as erreur:
            self._journal('masquage : %r' % (erreur,))


# ============================================================
# La greffe sur le viseur du jeu
# ============================================================

def reglages_masques(reglages, niveau):
    """Copie des reglages du viseur ou SEULES les opacites du niveau valent 0.

    Seulement dans les vues ou le mod s'affiche : ailleurs, rien ne change.
    """
    champs = OPACITES_MASQUEES[niveau]
    copie = {}
    for vue, valeurs in reglages.items():
        if vue in VUES and isinstance(valeurs, dict):
            valeurs = dict(valeurs)
            for champ in champs:
                if champ in valeurs:
                    valeurs[champ] = 0.0
        copie[vue] = valeurs
    return copie


def sans_repere_central(reglages):
    """Copie des reglages du viseur ou SEULE l'opacite du repere central vaut 0."""
    return reglages_masques(reglages, MASQUE_REPERE)


def greffer(classe, reticule, journal, masquer_le_repere=False):
    """Enveloppe `_populate`, `_dispose` et `setSettings` de `classe`.

    Rend la fonction qui defait la greffe. Les gestes d'origine sont
    appeles dans tous les cas, avec leurs arguments.

    `masquer_le_repere` : met a zero, dans ce que le jeu envoie a son
    viseur, l'opacite de ce que nos images remplacent (voir `Reticule.
    _masquer`) -- rien n'est enregistre dans les reglages du joueur -- et
    seulement si nos images ont ete creees ET dessinees.
    """
    origines = dict((nom, classe.__dict__.get(nom)) for nom in GESTES)
    herites = dict((nom, getattr(classe, nom)) for nom in GESTES)

    def prudemment(action, nom):
        try:
            return action()
        except Exception as erreur:
            journal('%s : %r' % (nom, erreur))
            return None

    def _populate(self, *arguments, **options):
        # Avant : nos images doivent exister quand le jeu envoie ses reglages.
        prudemment(reticule.preparer, 'preparer')
        resultat = herites['_populate'](self, *arguments, **options)
        prudemment(lambda: reticule.demarrer(self), 'demarrer')
        return resultat

    def _dispose(self, *arguments, **options):
        prudemment(lambda: reticule.arreter(self), 'arreter')
        return herites['_dispose'](self, *arguments, **options)

    def setSettings(self, reglages, *arguments, **options):
        if masquer_le_repere:
            # Les reglages du JEU sont gardes : ils servent a tout rendre.
            prudemment(lambda: setattr(self, MARQUE_REGLAGES, reglages), 'reglages')
            masques = prudemment(
                lambda: reglages_masques(reglages, reticule.masque) if reticule.masque and reticule.pret else None,
                'reglages')
            if masques is not None:
                reglages = masques
        return herites['setSettings'](self, reglages, *arguments, **options)

    def renvoyer(viseur_du_jeu, niveau):
        """Redit au viseur du jeu ses propres reglages, masques au niveau voulu."""
        reglages = getattr(viseur_du_jeu, MARQUE_REGLAGES, None)
        if isinstance(reglages, dict):
            herites['setSettings'](viseur_du_jeu, reglages_masques(reglages, niveau))

    if masquer_le_repere:
        reticule.renvoyer = renvoyer

    def active(self, etat, *arguments, **options):
        resultat = herites['active'](self, etat, *arguments, **options)

        def noter():
            if getattr(self, MARQUE_ACTIF, None) != bool(etat):
                setattr(self, MARQUE_ACTIF, bool(etat))
                journal('viseur du jeu a l\'ecran : %s' % bool(etat))
        prudemment(noter, 'active')
        return resultat

    for nom, enveloppe in (('_populate', _populate), ('_dispose', _dispose), ('setSettings', setSettings),
                           ('active', active)):
        setattr(classe, nom, enveloppe)

    def defaire():
        for nom in GESTES:
            if origines[nom] is None:
                try:
                    delattr(classe, nom)
                except AttributeError:
                    pass
            else:
                setattr(classe, nom, origines[nom])
        reticule.renvoyer = None
        prudemment(reticule.arreter, 'arreter')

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
        module = __import__(MODULE_DU_JEU, fromlist=[CLASSE_DU_JEU])
        classe = getattr(module, CLASSE_DU_JEU)
        for nom in GESTES:
            if not callable(getattr(classe, nom, None)):
                _journal('geste %s introuvable : le mod ne fait rien' % nom)
                return
        reticule = Reticule(Calque(GUI, _journal), BigWorld.callback, BigWorld.cancelCallback, _journal)
        _etat['defaire'] = greffer(classe, reticule, _journal, masquer_le_repere=not MODE_ESSAI)
        _journal('pret (essai : %s)' % MODE_ESSAI)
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
