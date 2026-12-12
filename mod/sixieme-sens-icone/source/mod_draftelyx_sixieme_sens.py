# -*- coding: utf-8 -*-
"""
DRAFTELYX Icone du sixieme sens -- mod World of Tanks (Python 2.7).

CE QUE FAIT CE MOD
    Quand le jeu allume son ampoule du sixieme sens, il affiche NOTRE
    image (un radar) ; quand le jeu l'eteint, il la retire. Rien d'autre.

    Il ne decide JAMAIS lui-meme du moment : il se greffe sur les deux
    gestes du jeu (« montre l'ampoule », « cache l'ampoule »). L'image
    apparait donc exactement quand l'ampoule apparaitrait, pour la meme
    duree, avec les memes conditions (competence, type de detection).

CE QU'IL NE FAIT PAS, ET NE DOIT JAMAIS FAIRE
    - aucune information ajoutee : ni compte a rebours, ni direction,
      ni rien que le jeu ne montre deja ;
    - aucun reseau, aucun fichier ecrit, aucune publicite ;
    - rien sur les autres joueurs.

VERSION 0.2.0 -- MODE_ESSAI = False (demande du proprietaire, 12 dec. 2026)
    Notre image REMPLACE l'ampoule du jeu : elle se pose a sa place, et
    l'ampoule n'est plus allumee. Si notre image ne peut pas etre creee
    (erreur du moteur), l'ampoule du jeu est allumee comme avant.
    ⚠️ La version 0.1.x (image A COTE de l'ampoule) devait d'abord etre
    VUE en jeu ; elle ne l'a pas ete de facon certaine. Si le moteur cree
    l'image sans erreur mais ne la dessine pas, le joueur n'a plus de
    signal VISUEL du sixieme sens (le son du jeu, lui, ne depend pas de
    ce mod). Dans ce cas : retirer le mod, ou remettre MODE_ESSAI = True.

REGLE DE CONSTRUCTION
    Le mod ne doit JAMAIS gener le jeu : toute erreur est attrapee et
    notee dans le journal du client, et le geste d'origine du jeu est
    TOUJOURS execute, quoi qu'il arrive a notre image.

⚠️ NIVEAU DE PREUVE. Les noms viennent du code publie du client
2.4.2.5544 (classe `SixthSenseIndicator`, methodes `as_showS`,
`as_hideS`, `_dispose`). L'affichage d'une image par le moteur
(`GUI.Simple`) n'est atteste que par un mod de 2016. RIEN n'a ete
verifie en jeu : c'est l'objet de cette version. Voir, dans le depot du
site, docs/memoire/jeux/wargaming/ETUDE-MODS-POSSIBLES.md, § 5 bis.
"""

ID_MOD = 'fr.draftelyx.sixieme_sens_icone'
VERSION = '0.2.0'

# True : l'ampoule du jeu reste, notre image se pose a cote.
# False : notre image prend la place de l'ampoule.
MODE_ESSAI = False

# Chemin relatif a la racine des ressources du jeu (`res/` dans le paquet).
TEXTURE = 'gui/maps/icons/draftelyx/sixieme_sens.dds'

COTE_PX = 128
# L'ampoule du jeu est centree, au quart haut de l'ecran : en coordonnees
# d'ecran (-1 a 1), cela fait x = 0, y = +0,5.
POSITION_AMPOULE = (0.0, 0.5)
DECALAGE_ESSAI_X = 0.16
PROFONDEUR = 0.15

MODULE_DU_JEU = 'gui.Scaleform.daapi.view.battle.shared.indicators'
CLASSE_DU_JEU = 'SixthSenseIndicator'
GESTES = ('as_showS', 'as_hideS', '_dispose')


# ============================================================
# L'image
# ============================================================

class Image(object):
    """Notre image a l'ecran. `moteur` est le module `GUI` du client."""

    def __init__(self, moteur, journal=None):
        self._moteur = moteur
        self._journal = journal or (lambda message: None)
        self._composant = None
        self.visible = False

    def _regler(self, nom, valeur):
        # Un reglage que cette version du moteur n'aurait pas ne doit pas
        # empecher les autres.
        try:
            setattr(self._composant, nom, valeur() if callable(valeur) else valeur)
        except Exception as erreur:
            self._journal('reglage %s refuse : %r' % (nom, erreur))

    def _creer(self):
        moteur = self._moteur
        composant = moteur.Simple(TEXTURE)
        self._composant = composant
        x = POSITION_AMPOULE[0] + (DECALAGE_ESSAI_X if MODE_ESSAI else 0.0)
        self._regler('materialFX', 'BLEND')
        self._regler('widthMode', lambda: moteur.Simple.eSizeMode.PIXEL)
        self._regler('heightMode', lambda: moteur.Simple.eSizeMode.PIXEL)
        self._regler('size', (COTE_PX, COTE_PX))
        self._regler('horizontalAnchor', 'CENTER')
        self._regler('verticalAnchor', 'CENTER')
        self._regler('position', (x, POSITION_AMPOULE[1], PROFONDEUR))
        self._regler('visible', False)
        moteur.addRoot(composant)
        self._journal('image creee (%s, %d px, x=%.2f y=%.2f)' % (TEXTURE, COTE_PX, x, POSITION_AMPOULE[1]))

    def montrer(self):
        if self._composant is None:
            self._creer()
        self._composant.visible = True
        self.visible = True

    def cacher(self):
        self.visible = False
        if self._composant is not None:
            self._composant.visible = False

    def retirer(self):
        """Fin de bataille : l'image quitte l'ecran et la memoire."""
        composant, self._composant = self._composant, None
        self.visible = False
        if composant is not None:
            composant.visible = False
            self._moteur.delRoot(composant)


# ============================================================
# La greffe sur les gestes du jeu
# ============================================================

def greffer(classe, image, journal, masquer_l_ampoule=False):
    """Enveloppe `as_showS`, `as_hideS` et `_dispose` de `classe`.

    Rend la fonction qui defait la greffe. Le geste d'origine est appele
    dans tous les cas -- sauf `as_showS` quand `masquer_l_ampoule` est vrai
    ET que notre image a bien ete montree.
    """
    origines = dict((nom, classe.__dict__.get(nom)) for nom in GESTES)
    herites = dict((nom, getattr(classe, nom)) for nom in GESTES)

    def prudemment(action, nom):
        try:
            action()
            return True
        except Exception as erreur:
            journal('%s : %r' % (nom, erreur))
            return False

    def as_showS(self, *arguments, **options):
        montree = prudemment(image.montrer, 'montrer')
        if masquer_l_ampoule and montree:
            return None
        return herites['as_showS'](self, *arguments, **options)

    def as_hideS(self, *arguments, **options):
        prudemment(image.cacher, 'cacher')
        return herites['as_hideS'](self, *arguments, **options)

    def _dispose(self, *arguments, **options):
        prudemment(image.retirer, 'retirer')
        return herites['_dispose'](self, *arguments, **options)

    for nom, enveloppe in (('as_showS', as_showS), ('as_hideS', as_hideS), ('_dispose', _dispose)):
        setattr(classe, nom, enveloppe)

    def defaire():
        for nom in GESTES:
            if origines[nom] is None:
                # Le geste etait herite : on retire notre enveloppe.
                try:
                    delattr(classe, nom)
                except AttributeError:
                    pass
            else:
                setattr(classe, nom, origines[nom])
        prudemment(image.retirer, 'retirer')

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
        import GUI
        module = __import__(MODULE_DU_JEU, fromlist=[CLASSE_DU_JEU])
        classe = getattr(module, CLASSE_DU_JEU)
        for nom in GESTES:
            if not callable(getattr(classe, nom, None)):
                _journal('geste %s introuvable : le mod ne fait rien' % nom)
                return
        _etat['defaire'] = greffer(classe, Image(GUI, _journal), _journal, masquer_l_ampoule=not MODE_ESSAI)
        _journal('pret (essai : %s)' % MODE_ESSAI)
    except Exception as erreur:
        _journal('chargement abandonne, le jeu garde son ampoule : %r' % (erreur,))


def fini():
    """Appele par le client a la fermeture."""
    defaire, _etat['defaire'] = _etat['defaire'], None
    if defaire is not None:
        try:
            defaire()
        except Exception as erreur:
            _journal('fermeture : %r' % (erreur,))
