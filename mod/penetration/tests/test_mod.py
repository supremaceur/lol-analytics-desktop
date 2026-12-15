# -*- coding: utf-8 -*-
"""
Essais du mod HORS DU JEU (Python 2.7, bibliotheque standard seulement).

⚠️ Ces essais prouvent la LOGIQUE du mod face a de FAUX modules du
client, ecrits d'apres le code publie. Ils ne prouvent PAS que le vrai
client se comporte comme ces faux, ni que le moteur affiche nos images :
seul l'essai en jeu le dira.

    C:\\dev\\outils\\python27\\python.exe -B -m unittest discover -s tests
"""

import os
import shutil
import struct
import sys
import tempfile
import types
import unittest
import zipfile
from collections import namedtuple

sys.dont_write_bytecode = True
ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
sys.path.insert(0, os.path.join(RACINE, 'source'))
sys.path.insert(0, RACINE)

import mod_draftelyx_penetration as mod  # noqa: E402
import construire  # noqa: E402


# ------------------------------------------------------------
# Faux client
# ------------------------------------------------------------

class Objet(object):
    def __init__(self, **champs):
        self.__dict__.update(champs)


class Point(object):
    """Un vecteur reduit a ce que le calcul emploie : la difference et sa longueur."""

    def __init__(self, x):
        self.x = x

    def __sub__(self, autre):
        return Objet(length=abs(self.x - autre.x))


def matiere(armure, blesse=False, angle=True, une_fois=False, genre=1):
    return Objet(armor=armure, kind=genre, useHitAngle=angle, vehicleDamageFactor=1.0 if blesse else 0.0,
                 collideOnceOnly=une_fois, mayRicochet=True)


def couche(armure, cosinus=1.0, blesse=False, nom='hull', **options):
    return Objet(compName=nom, dist=0.0, hitAngleCos=cosinus,
                 matInfo=None if armure == 'vide' else matiere(armure, blesse, **options))


Extra = namedtuple('shellExtraData', 'hasNormalization mayRicochet checkCaliberForRicochet hasPenetrationLoss')
Marqueur = namedtuple('GunMarkerState', 'gunInstallationIndex gunIndex position direction size collData')


def faux_calcul(resultat='GREAT', couches=None, ricochet_sous=0.0):
    """Un faux `gun_marker_ctrl` : (module, classe). Les formules sont volontairement SIMPLES --
    on verifie que le mod APPELLE le client, pas qu'il sait calculer."""
    appels = []

    class _CrosshairShotResults(object):
        # Dans la CLASSE, comme dans le client : l'avoir mise dans le module a cache la panne de la 0.1.0.
        _SHELL_EXTRA_DATA = {'AP': Extra(True, True, True, False), 'HEAT': Extra(False, True, False, True),
                             'HE': Extra(False, False, False, False)}
        resultat_du_jeu = resultat
        couches_du_jeu = couches

        @classmethod
        def getShotResult(cls, gunMarker, excludeTeam=0, piercingMultiplier=1):
            appels.append(('getShotResult', excludeTeam, piercingMultiplier))
            return cls.resultat_du_jeu

        @classmethod
        def _getAllCollisionDetails(cls, hitPoint, direction, entity):
            appels.append(('couches', entity))
            return cls.couches_du_jeu

        @classmethod
        def _shouldRicochet(cls, shell, hitAngleCos, matInfo):
            return hitAngleCos <= ricochet_sous

        @classmethod
        def _computePenetrationArmor(cls, shell, hitAngleCos, matInfo):
            return matInfo.armor / hitAngleCos

    def computePiercingPowerAtDist(ppDesc, dist, maxDist, piercingMultiplier):
        p100, p500 = ppDesc
        if dist <= 100.0:
            return p100 * piercingMultiplier
        if dist >= maxDist:
            return 0.0
        return (p100 + (p500 - p100) * (dist - 100.0) / 400.0) * piercingMultiplier

    module = Objet(
        _SHOT_RESULT=Objet(UNDEFINED='UNDEFINED'),
        computePiercingPowerAtDist=computePiercingPowerAtDist,
        constants=Objet(SHELL_TYPES=Objet(HIGH_EXPLOSIVE='HE')),
        _CrosshairShotResults=_CrosshairShotResults,
        appels=appels)
    return module, _CrosshairShotResults


def faux_joueur(genre='AP', penetration=(200.0, 160.0), portee=720.0, position=0.0):
    tir = Objet(shell=Objet(kind=genre), piercingPower=penetration, maxDistance=portee)
    second = Objet(shell=Objet(kind='AP'), piercingPower=(90.0, 90.0), maxDistance=portee)
    canons = [Objet(isMainInstallation=lambda: True),
              Objet(isMainInstallation=lambda: False, gun=Objet(shots=[second]))]
    return Objet(getVehicleDescriptor=lambda: Objet(shot=tir, gunInstallations=canons),
                 getOwnVehiclePosition=lambda: Point(position))


CIBLE = Objet(entity='char adverse')


def marqueur(distance=50.0, collision=CIBLE, canon=0):
    return Marqueur(canon, None, Point(distance), 'direction', 0.0, collision)


class FauxMoteur(object):
    """Le module `GUI` du client, reduit a ce que le mod emploie."""

    def __init__(self, panne_apres=None):
        self.racines, self.crees = [], []
        moteur = self

        class Simple(object):
            class eSizeMode(object):
                PIXEL = 'PIXEL'

            class eMaterialFX(object):
                BLEND = 'BLEND'

            class eFilterType(object):
                LINEAR = 'LINEAR'

            def __init__(self, texture):
                if panne_apres is not None and len(moteur.crees) >= panne_apres:
                    raise RuntimeError('texture illisible')
                self.texture = texture
                self.visible = True
                moteur.crees.append(self)

        self.Simple = Simple

    def addRoot(self, composant):
        self.racines.append(composant)

    def delRoot(self, composant):
        self.racines.remove(composant)

    def a_l_ecran(self):
        """Ce qui se lit a l'ecran, ligne par ligne : {'obus': '212', 'plaque': '185'}."""
        lignes = {}
        for cle, piece in self.calque._pieces.items():
            if not piece.composant.visible:
                continue
            if isinstance(cle, tuple):
                lignes.setdefault(cle[0], {})[cle[1]] = str(cle[2])
            else:
                lignes.setdefault(cle, {})
        return dict((ligne, ''.join(signes[rang] for rang in sorted(signes))) for ligne, signes in lignes.items())


class FauxViseur(object):
    def __init__(self):
        self.vue, self.decalage, self.ecran, self.echelle = 1, (0.0, 0.0), (1920, 1080), 1.0

    def getViewID(self):
        return self.vue

    def getOffset(self):
        return self.decalage

    def getSize(self):
        return self.ecran

    def getScaleFactor(self):
        return self.echelle


class FausseHorloge(object):
    """`BigWorld.time`, `BigWorld.callback` et `BigWorld.cancelCallback`."""

    def __init__(self):
        self.maintenant, self.attente, self.suivant = 100.0, {}, 1

    def heure(self):
        return self.maintenant

    def rappel(self, delai, fonction):
        identifiant, self.suivant = self.suivant, self.suivant + 1
        self.attente[identifiant] = fonction
        return identifiant

    def annuler(self, identifiant):
        del self.attente[identifiant]

    def battre(self, fois=1, pas=0.1):
        for _ in range(fois):
            self.maintenant += pas
            for identifiant, fonction in list(self.attente.items()):
                del self.attente[identifiant]
                fonction()


def faux_viseur_du_jeu(viseur):
    class CrosshairPanelContainer(object):
        def __init__(self):
            self.appels = []
            self.component = Objet(visible=True, position=Objet(z=0.6))
            self.sessionProvider = Objet(shared=Objet(crosshair=viseur))

        def _populate(self):
            self.appels.append('populate')

        def _dispose(self):
            self.appels.append('dispose')

        def active(self, etat):
            self.appels.append(('active', etat))

    return CrosshairPanelContainer


class Banc(object):
    """Le mod monte sur un faux client."""

    def __init__(self, panne_apres=None, joueur=None, **calcul):
        self.journal = []
        self.moteur = FauxMoteur(panne_apres)
        self.horloge = FausseHorloge()
        self.viseur = FauxViseur()
        self.module, self.calcul = faux_calcul(**calcul)
        self.origine = self.calcul.__dict__['getShotResult']
        self.joueur = joueur or faux_joueur()
        self.classe = faux_viseur_du_jeu(self.viseur)
        self.releve = mod.Releve(self.horloge.heure)
        self.moteur.calque = mod.Calque(self.moteur, self.journal.append)
        self.afficheur = mod.Afficheur(self.moteur.calque, self.releve, self.horloge.rappel, self.horloge.annuler,
                                       self.journal.append)
        self.defaire_le_calcul = mod.greffer_le_calcul(self.module, self.calcul, self.releve, lambda: self.joueur,
                                                       self.journal.append)
        self.defaire_le_viseur = mod.greffer_le_viseur(self.classe, self.afficheur, self.journal.append)

    def entrer(self):
        viseur_du_jeu = self.classe()
        viseur_du_jeu._populate()
        viseur_du_jeu.active(True)
        return viseur_du_jeu

    def viser(self, distance=50.0, **options):
        """Le jeu recalcule la couleur de son marqueur ; rend ce qu'IL a decide."""
        rendu = self.calcul.getShotResult(marqueur(distance), **options)
        self.horloge.battre()
        return rendu

    def vu(self):
        return self.moteur.a_l_ecran()


UNE_PLAQUE = [couche(120.0, cosinus=0.8, blesse=True)]


# ------------------------------------------------------------
# Lecture
# ------------------------------------------------------------

class Lecture(unittest.TestCase):

    def lire(self, distance=50.0, joueur=None, resultat='GREAT', couches=UNE_PLAQUE, multiplicateur=1, **calcul):
        module, classe = faux_calcul(resultat=resultat, couches=couches, **calcul)
        return mod.lire_le_tir(module, classe, joueur or faux_joueur(), marqueur(distance), multiplicateur, resultat)

    def test_la_penetration_suit_la_distance_telle_que_le_jeu_la_calcule(self):
        self.assertEqual(self.lire(50.0)[0], 200.0)
        self.assertEqual(self.lire(100.0)[0], 200.0)
        self.assertEqual(self.lire(300.0)[0], 180.0)
        self.assertEqual(self.lire(500.0)[0], 160.0)

    def test_le_multiplicateur_du_jeu_est_repris(self):
        self.assertEqual(self.lire(50.0, multiplicateur=1.1)[0], 200.0 * 1.1)

    def test_le_second_canon_lit_son_propre_obus(self):
        module, classe = faux_calcul(couches=UNE_PLAQUE)
        self.assertEqual(mod.lire_le_tir(module, classe, faux_joueur(), marqueur(canon=1), 1, 'GREAT')[0], 90.0)

    def test_au_dela_de_la_portee_rien(self):
        self.assertIsNone(self.lire(800.0))

    def test_resultat_indefini_du_jeu_rien(self):
        # Pas de cible, allie, epave : le jeu ne colore pas son marqueur, nous n'affichons rien.
        self.assertIsNone(self.lire(resultat='UNDEFINED'))

    def test_pas_de_joueur_ou_pas_de_collision_rien(self):
        module, classe = faux_calcul(couches=UNE_PLAQUE)
        self.assertIsNone(mod.lire_le_tir(module, classe, None, marqueur(), 1, 'GREAT'))
        self.assertIsNone(mod.lire_le_tir(module, classe, faux_joueur(), marqueur(collision=None), 1, 'GREAT'))

    def test_blindage_effectif_au_point_vise(self):
        self.assertEqual(self.lire()[1], 150.0)                    # 120 mm sous un angle de cosinus 0,8

    def test_blindage_espace_les_couches_s_ajoutent_jusqu_a_celle_qui_blesse(self):
        couches = [couche(20.0, nom='ecran'), couche(100.0, blesse=True), couche(999.0, blesse=True)]
        self.assertEqual(self.lire(couches=couches)[1], 120.0)

    def test_une_matiere_a_ne_compter_qu_une_fois(self):
        couches = [couche(30.0, nom='chenille', une_fois=True), couche(30.0, nom='chenille', une_fois=True),
                   couche(80.0, blesse=True)]
        self.assertEqual(self.lire(couches=couches)[1], 110.0)

    def test_ricochet_annonce_par_le_jeu_le_blindage_se_cache(self):
        self.assertEqual(self.lire(couches=[couche(120.0, cosinus=0.3, blesse=True)], ricochet_sous=0.34),
                         (200.0, None))

    def test_blindage_cache_dans_le_doute(self):
        for couches in ([], None, [couche('vide')], [couche(None, blesse=True)], [couche(40.0)]):
            self.assertEqual(self.lire(couches=couches), (200.0, None))

    def test_obus_explosif_pas_de_blindage(self):
        self.assertEqual(self.lire(joueur=faux_joueur('HE')), (200.0, None))

    def test_charge_creuse_une_seule_couche_oui_apres_un_ecran_non(self):
        heat = faux_joueur('HEAT')
        self.assertEqual(self.lire(joueur=heat)[1], 150.0)
        self.assertIsNone(self.lire(joueur=heat, couches=[couche(20.0), couche(100.0, blesse=True)])[1])

    def test_obus_inconnu_du_client_le_blindage_se_cache_la_penetration_reste(self):
        notes = []
        module, classe = faux_calcul(couches=UNE_PLAQUE)
        lu = mod.lire_le_tir(module, classe, faux_joueur('NOUVEAU'), marqueur(), 1, 'GREAT', notes.append)
        self.assertEqual(lu, (200.0, None))
        self.assertEqual(len(notes), 1)

    def test_composant_non_destructible_le_blindage_se_cache(self):
        module, classe = faux_calcul(couches=UNE_PLAQUE)
        setattr(classe, mod.COMPOSANT_DESTRUCTIBLE, classmethod(lambda cls, entite, nom: False))
        self.assertEqual(mod.lire_le_tir(module, classe, faux_joueur(), marqueur(), 1, 'GREAT'),
                         (200.0, None))

    def test_ecriture_des_nombres(self):
        self.assertEqual(mod.chiffres_de(211.6), [2, 1, 2])
        self.assertEqual(mod.chiffres_de(0.2), [0])
        self.assertEqual(mod.chiffres_de(999.4), [9, 9, 9])
        for valeur in (None, 999.5, 4000.0, -3.0):
            self.assertIsNone(mod.chiffres_de(valeur))


# ------------------------------------------------------------
# En bataille
# ------------------------------------------------------------

class EnBataille(unittest.TestCase):

    def test_deux_nombres_a_gauche_du_viseur(self):
        banc = Banc(couches=UNE_PLAQUE)
        banc.entrer()
        banc.viser(300.0)
        self.assertEqual(banc.vu(), {'obus': '180', 'plaque': '150'})
        pieces = banc.moteur.calque._pieces
        for cle in ('obus', 'plaque', ('obus', 0, 1), ('plaque', 2, 0)):
            self.assertLess(pieces[cle].composant.position[0], 0.0)          # a gauche du centre
        self.assertGreater(pieces['obus'].composant.position[1], pieces['plaque'].composant.position[1])
        self.assertEqual(pieces['obus'].composant.size, (mod.PICTO_COTE, mod.PICTO_COTE))

    def test_le_resultat_du_jeu_est_rendu_tel_quel(self):
        banc = Banc(couches=UNE_PLAQUE, resultat='LITTLE')
        banc.entrer()
        self.assertEqual(banc.viser(excludeTeam=2, piercingMultiplier=1.5), 'LITTLE')
        self.assertEqual(banc.module.appels[0], ('getShotResult', 2, 1.5))
        self.assertEqual(banc.vu()['obus'], '300')

    def test_arguments_passes_par_position(self):
        banc = Banc(couches=UNE_PLAQUE)
        banc.entrer()
        self.assertEqual(banc.calcul.getShotResult(marqueur(), 2, 2), 'GREAT')
        banc.horloge.battre()
        self.assertEqual(banc.vu()['obus'], '400')

    def test_plus_de_cible_tout_se_cache(self):
        banc = Banc(couches=UNE_PLAQUE)
        banc.entrer()
        banc.viser()
        banc.calcul.resultat_du_jeu = 'UNDEFINED'
        self.assertEqual(banc.viser(), 'UNDEFINED')
        self.assertEqual(banc.vu(), {})

    def test_un_releve_trop_vieux_ne_se_montre_plus(self):
        banc = Banc(couches=UNE_PLAQUE)
        banc.entrer()
        banc.viser()
        self.assertTrue(banc.vu())
        banc.horloge.battre(6)                  # le jeu ne recalcule plus
        self.assertEqual(banc.vu(), {})

    def test_blindage_inconnu_seule_la_penetration_s_affiche(self):
        banc = Banc(couches=[couche(120.0, cosinus=0.3, blesse=True)], ricochet_sous=0.34)
        banc.entrer()
        banc.viser()
        self.assertEqual(banc.vu(), {'obus': '200'})

    def test_blindage_au_dessus_du_plafond_cache(self):
        banc = Banc(couches=[couche(120.0, cosinus=0.1, blesse=True)])
        banc.entrer()
        banc.viser()
        self.assertEqual(banc.vu(), {'obus': '200'})

    def test_artillerie_interface_masquee_chargement_rien(self):
        banc = Banc(couches=UNE_PLAQUE)
        viseur_du_jeu = banc.entrer()
        banc.viseur.vue = 3
        banc.viser()
        self.assertEqual(banc.vu(), {})
        banc.viseur.vue = 2
        banc.viser()
        self.assertTrue(banc.vu())
        viseur_du_jeu.component.visible = False
        banc.viser()
        self.assertEqual(banc.vu(), {})
        viseur_du_jeu.component.visible = True
        viseur_du_jeu.active(False)
        banc.viser()
        self.assertEqual(banc.vu(), {})

    def test_le_calcul_du_jeu_casse_le_jeu_garde_sa_couleur_et_rien_ne_s_affiche(self):
        banc = Banc(couches=UNE_PLAQUE)
        banc.entrer()
        banc.module.computePiercingPowerAtDist = lambda *a: 1 / 0
        for _ in range(10):
            self.assertEqual(banc.viser(), 'GREAT')
        self.assertEqual(banc.vu(), {})
        self.assertEqual(len([ligne for ligne in banc.journal if ligne.startswith('lecture')]), mod.ERREURS_NOTEES)

    def test_avant_la_bataille_le_calcul_ne_gene_pas(self):
        banc = Banc(couches=UNE_PLAQUE)
        self.assertEqual(banc.calcul.getShotResult(marqueur()), 'GREAT')
        self.assertEqual(banc.moteur.racines, [])


# ------------------------------------------------------------
# Menage
# ------------------------------------------------------------

class Menage(unittest.TestCase):

    def test_sortie_de_bataille_plus_d_image_plus_de_minuterie(self):
        banc = Banc(couches=UNE_PLAQUE)
        viseur_du_jeu = banc.entrer()
        banc.viser()
        self.assertEqual(len(banc.moteur.racines), 62)
        viseur_du_jeu._dispose()
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(banc.horloge.attente, {})
        self.assertEqual(viseur_du_jeu.appels[-1], 'dispose')
        self.assertIsNone(banc.releve.courant())

    def test_dix_batailles_de_suite_aucune_fuite(self):
        banc = Banc(couches=UNE_PLAQUE)
        for _ in range(10):
            viseur_du_jeu = banc.entrer()
            banc.viser()
            self.assertEqual(len(banc.moteur.racines), 62)
            self.assertEqual(len(banc.horloge.attente), 1)
            viseur_du_jeu._dispose()
        self.assertEqual(banc.moteur.racines, [])

    def test_image_illisible_tout_est_retire_et_le_jeu_continue(self):
        banc = Banc(panne_apres=5, couches=UNE_PLAQUE)
        viseur_du_jeu = banc.entrer()
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(viseur_du_jeu.appels, ['populate', ('active', True)])
        self.assertEqual(banc.viser(), 'GREAT')

    def test_erreurs_a_repetition_le_mod_s_eteint(self):
        banc = Banc(couches=UNE_PLAQUE)
        banc.entrer()
        banc.viseur.getSize = lambda: 1 / 0
        banc.horloge.battre(mod.ERREURS_AVANT_ARRET + 2)
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(banc.horloge.attente, {})

    def test_defaire_rend_les_classes_du_jeu_intactes(self):
        banc = Banc(couches=UNE_PLAQUE)
        banc.entrer()
        banc.viser()
        banc.defaire_le_calcul()
        banc.defaire_le_viseur()
        self.assertIs(banc.calcul.__dict__['getShotResult'], banc.origine)
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(banc.horloge.attente, {})
        for nom in mod.GESTES_DU_VISEUR:
            self.assertNotIn('enveloppe', repr(banc.classe.__dict__[nom]))
        neuf = banc.classe()
        neuf._populate()
        self.assertEqual(banc.moteur.racines, [])

    def test_geste_du_calcul_qui_n_est_pas_une_methode_de_classe_refuse(self):
        module, classe = faux_calcul()
        classe.getShotResult = staticmethod(lambda *a: 'GREAT')
        with self.assertRaises(AttributeError):
            mod.greffer_le_calcul(module, classe, mod.Releve(lambda: 0.0), lambda: None, lambda message: None)


# ------------------------------------------------------------
# Le chargement par le client : `init`
# ------------------------------------------------------------

class Chargement(unittest.TestCase):
    """Les 0.1.0 et 0.1.1 renoncaient ici, en jeu."""

    def setUp(self):
        self.module, self.calcul = faux_calcul(couches=UNE_PLAQUE)
        self.horloge, self.moteur, self.viseur = FausseHorloge(), FauxMoteur(), FauxViseur()
        self.classe = faux_viseur_du_jeu(self.viseur)
        self.journal = []
        faux = {
            'BigWorld': Objet(time=self.horloge.heure, callback=self.horloge.rappel,
                              cancelCallback=self.horloge.annuler, player=lambda: faux_joueur()),
            'GUI': self.moteur,
            mod.MODULE_DU_CALCUL: self.module,
            mod.MODULE_DU_VISEUR: Objet(CrosshairPanelContainer=self.classe),
        }
        for nom in (mod.MODULE_DU_CALCUL, mod.MODULE_DU_VISEUR):
            morceaux = nom.split('.')
            for i in range(1, len(morceaux)):
                paquet = types.ModuleType('.'.join(morceaux[:i]))
                paquet.__path__ = []
                faux.setdefault('.'.join(morceaux[:i]), paquet)
        avant = dict((nom, sys.modules.get(nom)) for nom in faux)
        ancien_journal = mod._journal

        def rendre():
            mod.fini()
            mod._journal = ancien_journal
            for nom, module in avant.items():
                if module is None:
                    sys.modules.pop(nom, None)
                else:
                    sys.modules[nom] = module
        self.addCleanup(rendre)
        sys.modules.update(faux)
        mod._journal = self.journal.append

    def test_le_mod_se_charge_et_pose_ses_nombres(self):
        mod.init()
        self.assertEqual(self.journal, ['pret'])
        viseur_du_jeu = self.classe()
        viseur_du_jeu._populate()
        viseur_du_jeu.active(True)
        self.calcul.getShotResult(marqueur(300.0))
        self.horloge.battre(3)
        visibles = [image for image in self.moteur.racines if image.visible]
        self.assertEqual(len(visibles), 8)                    # deux pictogrammes, deux fois trois chiffres
        self.assertEqual(self.journal.count("premiers nombres poses a l'ecran"), 1)

    def test_un_nom_absent_est_dit_et_rien_n_est_greffe(self):
        del self.calcul._SHELL_EXTRA_DATA
        avant = self.calcul.__dict__['getShotResult']
        mod.init()
        self.assertEqual(self.journal, ['geste _SHELL_EXTRA_DATA introuvable : le mod ne fait rien'])
        self.assertIs(self.calcul.__dict__['getShotResult'], avant)

    def test_marqueur_sans_indicateur_une_ligne_au_journal(self):
        mod.init()
        viseur_du_jeu = self.classe()
        viseur_du_jeu._populate()
        viseur_du_jeu.active(True)
        self.horloge.battre(mod.BATTEMENTS_SANS_CALCUL * 2)
        self.assertEqual(len([ligne for ligne in self.journal if ligne.startswith('aucun calcul recu')]), 1)


# ------------------------------------------------------------
# Garde-fous
# ------------------------------------------------------------

class GardeFous(unittest.TestCase):

    def test_le_mod_ne_touche_qu_au_calcul_et_au_viseur(self):
        with open(os.path.join(RACINE, 'source', 'mod_draftelyx_penetration.py'), 'rb') as fichier:
            source = fichier.read()
        for interdit in ('import socket', 'urllib', 'open(', 'setGunMarkerColor', 'ArmorFlashlight', 'autoAim',
                         'setAimingMode', 'handleKeyEvent'):
            self.assertNotIn(interdit, source)

    def test_deux_lignes_seulement(self):
        self.assertEqual([nom for nom, _ in mod.Calque.LIGNES], ['obus', 'plaque'])


# ------------------------------------------------------------
# Le paquet
# ------------------------------------------------------------

class Paquet(unittest.TestCase):

    def setUp(self):
        self.dossier = tempfile.mkdtemp(prefix='dfx-essai-')
        self.addCleanup(shutil.rmtree, self.dossier, True)

    def test_contenu_chemins_et_images(self):
        chemin = construire.construire(self.dossier)
        self.assertEqual(os.path.basename(chemin), 'fr.draftelyx.penetration_%s.wotmod' % mod.VERSION)
        with zipfile.ZipFile(chemin) as archive:
            self.assertTrue(all(i.compress_type == zipfile.ZIP_STORED for i in archive.infolist()))
            fichiers = [n for n in archive.namelist() if not n.endswith('/')]
            images = ['res/' + mod.DOSSIER_DES_TEXTURES + nom + '.dds' for nom in sorted(construire.IMAGES)]
            self.assertEqual(sorted(fichiers), sorted(
                ['meta.xml', 'res/scripts/client/gui/mods/mod_draftelyx_penetration.pyc'] + images))
            self.assertIn('<id>fr.draftelyx.penetration</id>', archive.read('meta.xml'))
            for nom, (largeur, hauteur) in construire.IMAGES.items():
                dds = archive.read('res/' + mod.DOSSIER_DES_TEXTURES + nom + '.dds')
                self.assertEqual(dds[:4], b'DDS ')
                self.assertEqual(struct.unpack('<II', dds[12:20]), (hauteur, largeur))

    def test_toutes_les_images_du_mod_sont_dans_le_paquet(self):
        noms = set(nom for nom, _ in mod.Calque.LIGNES) | set('chiffre_%d' % n for n in range(10))
        self.assertEqual(noms, set(construire.IMAGES))

    def test_deux_constructions_donnent_le_meme_paquet(self):
        autre = tempfile.mkdtemp(prefix='dfx-essai-')
        self.addCleanup(shutil.rmtree, autre, True)
        with open(construire.construire(self.dossier), 'rb') as un, open(construire.construire(autre), 'rb') as deux:
            self.assertEqual(un.read(), deux.read())


if __name__ == '__main__':
    unittest.main()
