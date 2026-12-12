# -*- coding: utf-8 -*-
"""
Essais du mod HORS DU JEU (Python 2.7, bibliotheque standard seulement).

⚠️ Ces essais prouvent la LOGIQUE du mod face a de FAUX modules du
client. Ils ne prouvent PAS que le vrai moteur affiche nos images, ni
que le vrai client se comporte comme ces faux : seul l'essai en jeu le
dira.

    C:\\dev\\outils\\python27\\python.exe -B -m unittest discover -s tests
"""

import hashlib
import os
import shutil
import struct
import sys
import tempfile
import unittest
import zipfile

sys.dont_write_bytecode = True
ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
sys.path.insert(0, os.path.join(RACINE, 'source'))
sys.path.insert(0, RACINE)

import mod_draftelyx_reticule as mod  # noqa: E402
import construire  # noqa: E402


# ------------------------------------------------------------
# Faux client
# ------------------------------------------------------------

class FauxMoteur(object):
    """Le module `GUI` du client, reduit a ce que le mod emploie."""

    def __init__(self, panne_apres=None):
        self.racines = []
        self.crees = []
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
                self.ecritures = 0
                moteur.crees.append(self)

            def __setattr__(self, nom, valeur):
                if nom != 'ecritures':
                    object.__setattr__(self, 'ecritures', getattr(self, 'ecritures', 0) + 1)
                object.__setattr__(self, nom, valeur)

        self.Simple = Simple

    def addRoot(self, composant):
        self.racines.append(composant)

    def delRoot(self, composant):
        self.racines.remove(composant)

    def visibles(self):
        """Nom court des images a l'ecran -> composant."""
        return dict((c.texture.split('/')[-1][:-4], c) for c in self.racines if c.visible)


class FauxEtat(object):
    """Un `ReloadingTimeSnapshot` : memes methodes, memes regles que le client."""

    def __init__(self, actuel=0.0, base=0.0, reste=None, bloque=False, attente=False):
        self.actuel, self.base, self.bloque, self.attente = actuel, base, bloque, attente
        self.reste = actuel if reste is None else reste

    def isReloadingBlocked(self):
        return self.bloque

    def isReloading(self):
        if self.bloque:
            return False
        return True if self.attente else self.actuel > 0

    def getActualValue(self):
        return self.actuel

    def getBaseValue(self):
        return self.base

    def getTimeLeft(self):
        return max(0.0, self.reste) if self.isReloading() else 0.0


class FauxReglages(object):
    def __init__(self, **autres):
        self.vehicleID = 42
        self.isDualGun = self.isTwinGun = self.isControllableReload = False
        self.isShellCalibration = self.isUnlimitedClip = self.isCassetteClip = False
        self.temperatureParams = None
        self.auto_recharge = self.auto_tir = self.tir_en_plus = False
        self.rafale = 1
        self.__dict__.update(autres)

    @property
    def burst(self):
        return type('Rafale', (object,), {'size': self.rafale})

    def hasAutoReload(self):
        return self.auto_recharge

    def hasAutoShoot(self):
        return self.auto_tir

    def hasExtraShot(self):
        return self.tir_en_plus


class FaussesMunitions(object):
    def __init__(self, etat=None, reglages=None, obus=(30, 0)):
        self.etat = etat or FauxEtat()
        self.reglages = reglages or FauxReglages()
        self.obus = obus
        self.abonnes = 0     # le mod ne s'abonne a rien : doit rester a 0

    def getGunSettings(self):
        return self.reglages

    def getGunReloadingState(self):
        return self.etat

    def getCurrentShells(self):
        return self.obus


class FauxViseur(object):
    """`CrosshairDataProxy`."""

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


class Objet(object):
    def __init__(self, **champs):
        self.__dict__.update(champs)


REGLAGES_DU_JEU = {
    1: {'centerAlphaValue': 0.8, 'centerType': 3, 'gunTagAlpha': 1.0, 'gunTagType': 5, 'netAlphaValue': 0.5,
        'mixingAlpha': 0.9, 'isColorBlind': True, 'reloaderAlphaValue': 0.9, 'reloaderTimerAlphaValue': 1.0,
        'conditionAlphaValue': 0.7, 'cassetteAlphaValue': 0.6, 'zoomIndicatorAlphaValue': 0.5},
    2: {'centerAlphaValue': 1.0, 'centerType': 1, 'gunTagAlpha': 0.7, 'gunTagType': 2, 'netAlphaValue': 1.0,
        'mixingAlpha': 1.0, 'isColorBlind': True, 'reloaderAlphaValue': 1.0, 'reloaderTimerAlphaValue': 0.8,
        'conditionAlphaValue': 1.0, 'cassetteAlphaValue': 1.0, 'zoomIndicatorAlphaValue': 1.0},
    # Artillerie : le mod ne s'y affiche pas, rien n'y est masque.
    3: {'centerAlphaValue': 1.0, 'reloaderAlphaValue': 1.0, 'reloaderTimerAlphaValue': 1.0},
}


def faux_viseur_du_jeu(munitions=None, viseur=None):
    """Une classe `CrosshairPanelContainer` : `setSettings` est appele PENDANT `_populate`."""
    class Meta(object):
        def setSettings(self, reglages):
            self.recus.append(reglages)

        def active(self, etat):
            self.appels.append(('active', etat))

    class CrosshairPanelContainer(Meta):
        def __init__(self):
            self.recus, self.appels = [], []
            self.component = Objet(visible=True, position=Objet(z=0.6))
            self.sessionProvider = Objet(shared=Objet(crosshair=viseur, ammo=munitions))

        def _populate(self):
            self.appels.append('populate')
            self.setSettings(REGLAGES_DU_JEU)

        def _dispose(self):
            self.appels.append('dispose')

    return CrosshairPanelContainer


class FausseHorloge(object):
    """`BigWorld.callback` et `BigWorld.cancelCallback`."""

    def __init__(self):
        self.attente, self.suivant, self.annules = {}, 1, []

    def rappel(self, delai, fonction):
        identifiant, self.suivant = self.suivant, self.suivant + 1
        self.attente[identifiant] = fonction
        return identifiant

    def annuler(self, identifiant):
        self.annules.append(identifiant)
        del self.attente[identifiant]

    def battre(self, fois=1):
        for _ in range(fois):
            for identifiant, fonction in list(self.attente.items()):
                del self.attente[identifiant]
                fonction()


class Banc(object):
    """Un mod monte sur un faux client."""

    def __init__(self, masquer=False, panne_apres=None, munitions='defaut'):
        self.journal = []
        self.moteur = FauxMoteur(panne_apres)
        self.horloge = FausseHorloge()
        self.munitions = FaussesMunitions() if munitions == 'defaut' else munitions
        self.viseur = FauxViseur()
        self.classe = faux_viseur_du_jeu(self.munitions, self.viseur)
        self.reticule = mod.Reticule(mod.Calque(self.moteur, self.journal.append),
                                     self.horloge.rappel, self.horloge.annuler, self.journal.append)
        self.defaire = mod.greffer(self.classe, self.reticule, self.journal.append, masquer_le_repere=masquer)

    def entrer(self, charge=True):
        viseur_du_jeu = self.classe()
        viseur_du_jeu._populate()
        if charge:
            viseur_du_jeu.active(True)      # fin du chargement de la bataille
            self.horloge.battre()
        return viseur_du_jeu

    def vus(self):
        """Les images a l'ecran ; les arcs de l'anneau sont comptes, pas nommes."""
        noms = sorted(self.moteur.visibles())
        arcs = [nom for nom in noms if nom.startswith('arc_')]
        return [nom for nom in noms if not nom.startswith('arc_')] + (['arcs x%d' % len(arcs)] if arcs else [])


# ------------------------------------------------------------
# Lecture de la recharge
# ------------------------------------------------------------

class Recharge(unittest.TestCase):

    def test_en_recharge_donne_le_reste_et_la_part(self):
        lecture = mod.lire_recharge(FaussesMunitions(FauxEtat(actuel=4.3, base=8.6)))
        self.assertEqual(lecture[0], 'recharge')
        self.assertAlmostEqual(lecture[1], 4.3)
        self.assertAlmostEqual(lecture[2], 0.5)

    def test_correction_de_duree_la_part_suit_la_nouvelle_base(self):
        # Un module touche : le jeu renvoie une duree plus longue, deja entamee.
        lecture = mod.lire_recharge(FaussesMunitions(FauxEtat(actuel=6.0, base=12.0, reste=3.0)))
        self.assertAlmostEqual(lecture[1], 3.0)
        self.assertAlmostEqual(lecture[2], 0.75)

    def test_charge_donne_pret(self):
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(0.0, 8.6))), mod.PRET)

    def test_le_temps_ecoule_ne_suffit_pas_il_faut_que_le_jeu_dise_charge(self):
        lecture = mod.lire_recharge(FaussesMunitions(FauxEtat(actuel=8.6, base=8.6, reste=0.0)))
        self.assertEqual(lecture, ('recharge', 0.0, 1.0))

    def test_plus_d_obus_cache(self):
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(-1, 8.6))), mod.CACHE)
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(0.0, 8.6), obus=(0, 0))), mod.CACHE)
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(0.0, 8.6), obus=(-1, -1))), mod.CACHE)

    def test_recharge_bloquee_ou_en_attente_du_serveur_cache(self):
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(3.0, 8.6, bloque=True))), mod.CACHE)
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(0.0, 8.6, attente=True))), mod.CACHE)

    def test_base_nulle_ne_divise_pas(self):
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(2.0, 0.0))), ('recharge', 2.0, 0.0))

    def test_chargeur_classique_compte_les_obus_du_chargeur(self):
        chargeur = FauxReglages(isCassetteClip=True)
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(0.0, 2.0), chargeur, (20, 3))), mod.PRET)
        self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(0.0, 2.0), chargeur, (20, 0))), mod.CACHE)

    def test_canons_non_pris_en_charge_caches(self):
        for champ in ('auto_recharge', 'auto_tir', 'tir_en_plus', 'isDualGun', 'isTwinGun',
                      'isControllableReload', 'isShellCalibration', 'isUnlimitedClip'):
            reglages = FauxReglages(**{champ: True})
            self.assertTrue(mod.canon_exclu(reglages), champ)
            self.assertEqual(mod.lire_recharge(FaussesMunitions(FauxEtat(0.0, 8.6), reglages)), mod.CACHE, champ)
        self.assertTrue(mod.canon_exclu(FauxReglages(rafale=3)))
        self.assertTrue(mod.canon_exclu(FauxReglages(temperatureParams=object())))
        self.assertTrue(mod.canon_exclu(FauxReglages(vehicleID=0)))     # reglages pas encore recus
        self.assertTrue(mod.canon_exclu(object()))                      # lecture impossible
        self.assertFalse(mod.canon_exclu(FauxReglages()))

    def test_ecriture_du_compte(self):
        self.assertEqual(mod.signes_du_compte(4.2), ['chiffre_4', 'virgule', 'chiffre_2', 's'])
        self.assertEqual(mod.signes_du_compte(10.84), ['chiffre_1', 'chiffre_0', 'virgule', 'chiffre_8', 's'])
        self.assertEqual(mod.signes_du_compte(0.04), ['chiffre_0', 'virgule', 'chiffre_0', 's'])
        self.assertEqual(mod.signes_du_compte(250.0)[:2], ['chiffre_9', 'chiffre_9'])

    def test_les_signes_avancent_vers_la_droite_sans_se_chevaucher(self):
        poses = mod.poser_les_signes(mod.signes_du_compte(12.3))
        abscisses = [x for _, _, x in poses]
        self.assertEqual(abscisses, sorted(abscisses))
        self.assertEqual([rang for rang, _, _ in poses], [0, 1, None, 2, None])


# ------------------------------------------------------------
# Le mod sur un faux viseur
# ------------------------------------------------------------

class EnBataille(unittest.TestCase):

    def test_entree_deja_en_recharge(self):
        banc = Banc()
        banc.munitions.etat = FauxEtat(actuel=4.2, base=8.6)
        banc.entrer()
        self.assertEqual(banc.vus(), ['anneau_rail', 'chiffre_2', 'chiffre_4', 'decor', 'plein_ambre', 'rail', 's',
                                      'virgule', 'arcs x12'])

    def test_evolution_puis_pret(self):
        banc = Banc()
        banc.munitions.etat = FauxEtat(actuel=8.6, base=8.6, reste=8.6)
        banc.entrer()
        self.assertNotIn('plein_ambre', banc.vus())          # jauge vide juste apres le tir
        banc.munitions.etat.reste = 4.3
        banc.horloge.battre()
        plein = banc.moteur.visibles()['plein_ambre']
        self.assertEqual(plein.size, (mod.JAUGE_LARGEUR, 28))
        self.assertEqual(banc.vus()[-1], 'arcs x12')
        # Les arcs allumes sont les premiers, dans le sens des aiguilles d'une montre depuis le haut.
        vus = banc.moteur.visibles()
        self.assertIn('arc_00', vus)
        self.assertIn('arc_11', vus)
        self.assertNotIn('arc_12', vus)
        self.assertGreater(vus['arc_00'].position[0], 0.0)      # juste a droite du haut
        self.assertGreater(vus['arc_00'].position[1], 0.0)
        self.assertLess(vus['arc_11'].position[1], 0.0)         # en bas a droite
        self.assertEqual(vus['arc_00'].size, (mod.ARC_COTE, mod.ARC_COTE))
        self.assertEqual(vus['anneau_rail'].size, (mod.COTE_ANNEAU, mod.COTE_ANNEAU))
        banc.munitions.etat = FauxEtat(0.0, 8.6)
        banc.horloge.battre()
        self.assertEqual(banc.vus(), ['anneau_pret', 'anneau_rail', 'decor', 'plein_cyan', 'pret', 'rail'])

    def test_la_jauge_monte_depuis_le_bas(self):
        banc = Banc()
        banc.munitions.etat = FauxEtat(actuel=8.0, base=8.0, reste=6.0)   # un quart
        banc.entrer()
        vus = banc.moteur.visibles()
        bas_du_rail = vus['rail'].position[1] - vus['rail'].size[1] / 1080.0
        bas_du_plein = vus['plein_ambre'].position[1] - vus['plein_ambre'].size[1] / 1080.0
        self.assertAlmostEqual(bas_du_rail, bas_du_plein)

    def test_canon_non_pris_en_charge_le_losange_reste_le_compteur_se_cache(self):
        banc = Banc()
        banc.munitions.reglages = FauxReglages(auto_recharge=True)
        banc.entrer()
        self.assertEqual(banc.vus(), ['decor'])

    def test_recharge_illisible_le_losange_reste(self):
        banc = Banc(munitions=object())
        banc.entrer()
        banc.horloge.battre(3)
        self.assertEqual(banc.vus(), ['decor'])
        self.assertEqual(len([l for l in banc.journal if 'illisible' in l]), 1)

    def test_pas_de_controleur_de_munitions(self):
        banc = Banc(munitions=None)
        banc.entrer()
        self.assertEqual(banc.vus(), ['decor'])

    def test_le_losange_suit_le_viseur_et_l_echelle(self):
        banc = Banc()
        banc.entrer()
        decor = banc.moteur.visibles()['decor']
        self.assertEqual(decor.position, (0.0, 0.0, 0.6))
        self.assertEqual(decor.size, (96, 96))
        banc.viseur.decalage, banc.viseur.echelle = (0.0, -0.25), 2.0
        banc.horloge.battre()
        self.assertEqual(decor.position, (0.0, -0.25, 0.6))
        self.assertEqual(decor.size, (192.0, 192.0))
        rail = banc.moteur.visibles()['rail']
        self.assertAlmostEqual(rail.position[0], 2.0 * mod.JAUGE_X * 2.0 / 1920)
        self.assertAlmostEqual(rail.position[1], -0.25)

    def test_rien_n_est_redit_au_moteur_quand_rien_ne_change(self):
        banc = Banc()
        banc.entrer()
        avant = sum(c.ecritures for c in banc.moteur.crees)
        banc.horloge.battre(5)
        self.assertEqual(sum(c.ecritures for c in banc.moteur.crees), avant)

    def test_interface_masquee_puis_remontree(self):
        banc = Banc()
        viseur_du_jeu = banc.entrer()
        viseur_du_jeu.component.visible = False
        banc.horloge.battre()
        self.assertEqual(banc.vus(), [])
        viseur_du_jeu.component.visible = True
        banc.horloge.battre()
        self.assertEqual(banc.vus(), ['anneau_pret', 'anneau_rail', 'decor', 'plein_cyan', 'pret', 'rail'])

    def test_artillerie_destruction_spectateur_rien(self):
        banc = Banc()
        banc.entrer()
        for vue in (0, 3, 4):
            banc.viseur.vue = vue
            banc.horloge.battre()
            self.assertEqual(banc.vus(), [], vue)
        banc.viseur.vue = 2
        banc.horloge.battre()
        self.assertIn('decor', banc.vus())

    def test_pendant_le_chargement_rien_puis_le_jeu_montre_son_viseur(self):
        banc = Banc()
        viseur_du_jeu = banc.entrer(charge=False)
        banc.horloge.battre(3)
        self.assertEqual(banc.vus(), [])
        viseur_du_jeu.active(True)
        banc.horloge.battre()
        self.assertIn('decor', banc.vus())
        viseur_du_jeu.active(False)              # reglage des couleurs, par exemple
        banc.horloge.battre()
        self.assertEqual(banc.vus(), [])

    def test_ecran_sans_taille_rien(self):
        banc = Banc()
        banc.viseur.ecran = (0, 0)
        banc.entrer()
        self.assertEqual(banc.vus(), [])


class Menage(unittest.TestCase):

    def test_sortie_de_bataille_plus_d_image_plus_de_minuterie(self):
        banc = Banc()
        viseur_du_jeu = banc.entrer()
        self.assertEqual(len(banc.horloge.attente), 1)
        self.assertEqual(len(banc.moteur.racines), 63)
        viseur_du_jeu._dispose()
        self.assertEqual(viseur_du_jeu.appels, ['populate', ('active', True), 'dispose'])
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(banc.horloge.attente, {})
        self.assertFalse(banc.reticule.actif)
        self.assertEqual(banc.munitions.abonnes, 0)

    def test_dix_batailles_de_suite_aucune_fuite(self):
        banc = Banc()
        for _ in range(10):
            viseur_du_jeu = banc.entrer()
            banc.horloge.battre(4)
            self.assertEqual(len(banc.horloge.attente), 1)
            self.assertEqual(len(banc.moteur.racines), 63)
            viseur_du_jeu._dispose()
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(banc.horloge.attente, {})

    def test_un_second_viseur_remplace_le_premier_sans_doubler(self):
        banc = Banc()
        premier = banc.entrer()
        second = banc.entrer()
        self.assertEqual(len(banc.horloge.attente), 1)
        self.assertEqual(len(banc.moteur.racines), 63)
        premier._dispose()                       # l'ancien s'en va : le notre reste
        self.assertTrue(banc.reticule.actif)
        second._dispose()
        self.assertEqual(banc.moteur.racines, [])

    def test_image_illisible_tout_est_retire_et_le_jeu_continue(self):
        banc = Banc(panne_apres=5)
        viseur_du_jeu = banc.entrer()
        self.assertEqual(viseur_du_jeu.appels, ['populate', ('active', True)])
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(banc.horloge.attente, {})
        viseur_du_jeu._dispose()
        self.assertEqual(viseur_du_jeu.appels, ['populate', ('active', True), 'dispose'])

    def test_erreurs_a_repetition_le_mod_s_eteint(self):
        banc = Banc()
        viseur_du_jeu = banc.entrer()
        viseur_du_jeu.sessionProvider = None     # le client ne repond plus comme prevu
        banc.horloge.battre(mod.ERREURS_AVANT_ARRET + 5)
        self.assertFalse(banc.reticule.actif)
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(banc.horloge.attente, {})
        self.assertLessEqual(len([l for l in banc.journal if l.startswith('battement')]), 3)

    def test_defaire_rend_la_classe_du_jeu_intacte(self):
        banc = Banc()
        banc.entrer()
        banc.defaire()
        self.assertEqual(banc.moteur.racines, [])
        self.assertEqual(banc.horloge.attente, {})
        self.assertNotIn('setSettings', banc.classe.__dict__)      # il etait herite
        neuf = banc.classe()
        neuf._populate()
        self.assertEqual(banc.moteur.racines, [])


class ReglagesDuViseur(unittest.TestCase):

    def test_version_d_essai_les_reglages_du_jeu_passent_tels_quels(self):
        banc = Banc(masquer=False)
        viseur_du_jeu = banc.entrer()
        self.assertIs(viseur_du_jeu.recus[0], REGLAGES_DU_JEU)

    def test_rien_n_est_masque_avant_que_nos_images_soient_dessinees(self):
        banc = Banc(masquer=True)
        viseur_du_jeu = banc.entrer(charge=False)
        self.assertEqual(len(viseur_du_jeu.recus), 1)
        self.assertIs(viseur_du_jeu.recus[0], REGLAGES_DU_JEU)

    def test_masquage_le_repere_l_anneau_et_le_compte_du_jeu_rien_d_autre(self):
        banc = Banc(masquer=True)
        viseur_du_jeu = banc.entrer()
        recus = viseur_du_jeu.recus[-1]
        for vue in (1, 2):
            attendu = dict(REGLAGES_DU_JEU[vue], centerAlphaValue=0.0, reloaderAlphaValue=0.0,
                           reloaderTimerAlphaValue=0.0)
            # Marqueur de canon, grille, etat du char, chargeur, zoom, daltonisme : intacts.
            self.assertEqual(recus[vue], attendu)
        self.assertEqual(recus[3], REGLAGES_DU_JEU[3])                  # artillerie : rien
        self.assertEqual(REGLAGES_DU_JEU[1]['centerAlphaValue'], 0.8)   # l'original n'est pas modifie
        # Rien n'est redit au jeu tant que rien ne change.
        nombre = len(viseur_du_jeu.recus)
        banc.horloge.battre(5)
        self.assertEqual(len(viseur_du_jeu.recus), nombre)

    def test_canon_non_pris_en_charge_le_jeu_garde_son_anneau(self):
        banc = Banc(masquer=True)
        banc.munitions.reglages = FauxReglages(auto_recharge=True)
        viseur_du_jeu = banc.entrer()
        recus = viseur_du_jeu.recus[-1]
        self.assertEqual(recus[1], dict(REGLAGES_DU_JEU[1], centerAlphaValue=0.0))
        self.assertEqual(recus[1]['reloaderAlphaValue'], 0.9)

    def test_les_reglages_changes_par_le_joueur_restent_masques(self):
        banc = Banc(masquer=True)
        viseur_du_jeu = banc.entrer()
        nouveaux = {1: dict(REGLAGES_DU_JEU[1], netAlphaValue=0.1), 2: dict(REGLAGES_DU_JEU[2])}
        viseur_du_jeu.setSettings(nouveaux)
        self.assertEqual(viseur_du_jeu.recus[-1][1]['netAlphaValue'], 0.1)
        self.assertEqual(viseur_du_jeu.recus[-1][1]['reloaderAlphaValue'], 0.0)
        self.assertEqual(nouveaux[1]['reloaderAlphaValue'], 0.9)

    def test_le_jeu_retrouve_son_viseur_quand_nos_images_partent(self):
        banc = Banc(masquer=True)
        viseur_du_jeu = banc.entrer()
        # Interface masquee, artillerie... : nos images se cachent, le jeu reprend tout.
        banc.viseur.vue = 3
        banc.horloge.battre()
        self.assertEqual(banc.vus(), [])
        self.assertEqual(viseur_du_jeu.recus[-1], REGLAGES_DU_JEU)
        banc.viseur.vue = 1
        banc.horloge.battre()
        self.assertEqual(viseur_du_jeu.recus[-1][1]['centerAlphaValue'], 0.0)
        # Fin de bataille, ou mod qui s'eteint : pareil.
        viseur_du_jeu._dispose()
        self.assertEqual(viseur_du_jeu.recus[-1], REGLAGES_DU_JEU)

    def test_masquage_refuse_si_nos_images_n_existent_pas(self):
        banc = Banc(masquer=True, panne_apres=0)
        viseur_du_jeu = banc.entrer()
        self.assertIs(viseur_du_jeu.recus[0], REGLAGES_DU_JEU)

    def test_la_version_livree_remplace_le_viseur_du_jeu(self):
        # Demande du proprietaire, 12 decembre 2026.
        self.assertFalse(mod.MODE_ESSAI)
        self.assertEqual(mod.arcs_allumes(0.0), 0)
        self.assertEqual(mod.arcs_allumes(1.0), mod.ARCS)
        self.assertEqual(mod.arcs_allumes(7.0), mod.ARCS)


# ------------------------------------------------------------
# Le paquet
# ------------------------------------------------------------

class Paquet(unittest.TestCase):

    def setUp(self):
        self.dossier = tempfile.mkdtemp(prefix='dfx-essai-')
        self.addCleanup(shutil.rmtree, self.dossier, True)

    def test_contenu_chemins_et_images(self):
        chemin = construire.construire(self.dossier)
        self.assertEqual(os.path.basename(chemin), 'fr.draftelyx.reticules_%s.wotmod' % mod.VERSION)
        with zipfile.ZipFile(chemin) as archive:
            self.assertTrue(all(i.compress_type == zipfile.ZIP_STORED for i in archive.infolist()))
            fichiers = [n for n in archive.namelist() if not n.endswith('/')]
            images = ['res/' + mod.DOSSIER_DES_TEXTURES + nom + '.dds' for nom in sorted(construire.IMAGES)]
            self.assertEqual(sorted(fichiers), sorted(
                ['meta.xml', 'res/scripts/client/gui/mods/mod_draftelyx_reticule.pyc'] + images))
            self.assertIn('<id>fr.draftelyx.reticules</id>', archive.read('meta.xml'))
            for nom, (largeur, hauteur) in construire.IMAGES.items():
                dds = archive.read('res/' + mod.DOSSIER_DES_TEXTURES + nom + '.dds')
                self.assertEqual(dds[:4], b'DDS ')
                self.assertEqual(struct.unpack('<II', dds[12:20]), (hauteur, largeur))
                self.assertEqual(len(dds), 128 + largeur * hauteur * 4)

    def test_toutes_les_images_du_mod_sont_dans_le_paquet(self):
        noms = set(mod.Calque.NOMS_FIXES) | set('chiffre_%d' % n for n in range(10))
        self.assertEqual(noms, set(construire.IMAGES))

    def test_le_decor_est_transparent_au_centre_et_dans_les_coins(self):
        with open(os.path.join(construire.DOSSIER_DES_PNG, 'decor.png'), 'rb') as fichier:
            largeur, hauteur, pixels = construire.lire_png(fichier.read())
        for x, y in ((64, 64), (60, 68), (0, 0), (127, 127)):
            self.assertEqual(pixels[(y * largeur + x) * 4 + 3], 0, (x, y))

    def test_deux_constructions_donnent_le_meme_paquet(self):
        autre = tempfile.mkdtemp(prefix='dfx-essai-')
        self.addCleanup(shutil.rmtree, autre, True)
        empreintes = []
        for dossier in (self.dossier, autre):
            with open(construire.construire(dossier), 'rb') as fichier:
                empreintes.append(hashlib.sha256(fichier.read()).hexdigest())
        self.assertEqual(empreintes[0], empreintes[1])


if __name__ == '__main__':
    unittest.main()
