# -*- coding: utf-8 -*-
"""
Essais du mod HORS DU JEU (Python 2.7, bibliotheque standard seulement).

⚠️ Ces essais prouvent la LOGIQUE du mod face a de FAUX modules du
client. Ils ne prouvent PAS que le vrai moteur affiche l'image : seul
l'essai en jeu le dira.

    C:\\dev\\outils\\python27\\python.exe -m unittest discover -s tests
"""

import os
import shutil
import struct
import sys
import tempfile
import types
import unittest
import zipfile

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
sys.path.insert(0, os.path.join(RACINE, 'source'))
sys.path.insert(0, RACINE)

import mod_draftelyx_sixieme_sens as mod  # noqa: E402
import construire  # noqa: E402


class FauxComposant(object):
    def __init__(self, texture):
        self.texture = texture
        self.visible = True


class FauxMoteur(object):
    """Le module `GUI` du client, reduit a ce que le mod emploie."""

    def __init__(self, refuse=None, panne=False):
        self.racines = []
        self.crees = []
        moteur = self

        class Simple(FauxComposant):
            class eSizeMode(object):
                PIXEL = 'PIXEL'

            def __init__(self, texture):
                if panne:
                    raise RuntimeError('texture illisible')
                FauxComposant.__init__(self, texture)
                moteur.crees.append(self)

            def __setattr__(self, nom, valeur):
                if nom == refuse:
                    raise AttributeError(nom)
                object.__setattr__(self, nom, valeur)

        self.Simple = Simple

    def addRoot(self, composant):
        self.racines.append(composant)

    def delRoot(self, composant):
        self.racines.remove(composant)


def fausse_classe():
    """`SixthSenseIndicator` : les gestes sont herites, comme dans le jeu."""
    class Meta(object):
        def __init__(self):
            self.appels = []

        def as_showS(self):
            self.appels.append('show')
            return 'montree'

        def as_hideS(self, force):
            self.appels.append(('hide', force))

    class SixthSenseIndicator(Meta):
        def _dispose(self):
            self.appels.append('dispose')

    return SixthSenseIndicator


class Greffe(unittest.TestCase):

    def setUp(self):
        self.notes = []
        self.moteur = FauxMoteur()
        self.image = mod.Image(self.moteur, self.notes.append)
        self.classe = fausse_classe()
        self.defaire = mod.greffer(self.classe, self.image, self.notes.append)
        self.indicateur = self.classe()
        # Ces essais-ci decrivent le mode « a cote » ; le mode publie est essaye plus bas.
        self.mode, mod.MODE_ESSAI = mod.MODE_ESSAI, True
        self.addCleanup(setattr, mod, 'MODE_ESSAI', self.mode)

    def test_l_image_suit_l_ampoule_et_l_ampoule_reste(self):
        self.assertEqual(self.moteur.crees, [])  # rien avant la premiere detection
        self.assertEqual(self.indicateur.as_showS(), 'montree')
        self.assertTrue(self.image.visible)
        self.assertEqual(len(self.moteur.racines), 1)
        composant = self.moteur.racines[0]
        self.assertEqual(composant.texture, 'gui/maps/icons/draftelyx/sixieme_sens.dds')
        self.assertTrue(composant.visible)
        self.assertEqual(composant.size, (128, 128))
        self.assertEqual(composant.widthMode, 'PIXEL')
        # Version d'essai : a cote de l'ampoule, pas dessus.
        self.assertGreater(composant.position[0], 0.1)
        self.assertEqual(composant.position[1], 0.5)

        self.indicateur.as_hideS(False)
        self.assertFalse(composant.visible)
        self.assertEqual(self.indicateur.appels, ['show', ('hide', False)])

        # Une seconde detection reemploie la meme image.
        self.indicateur.as_showS()
        self.assertEqual(len(self.moteur.crees), 1)
        self.assertTrue(composant.visible)

    def test_la_fin_de_bataille_retire_l_image(self):
        self.indicateur.as_showS()
        self.indicateur._dispose()
        self.assertEqual(self.moteur.racines, [])
        self.assertFalse(self.image.visible)
        self.assertEqual(self.indicateur.appels[-1], 'dispose')
        # La bataille suivante en recree une.
        self.classe().as_showS()
        self.assertEqual(len(self.moteur.crees), 2)

    def test_defaire_rend_la_classe_telle_qu_elle_etait(self):
        self.indicateur.as_showS()
        self.defaire()
        self.assertNotIn('as_showS', self.classe.__dict__)
        self.assertNotIn('as_hideS', self.classe.__dict__)
        self.assertEqual(self.moteur.racines, [])
        autre = self.classe()
        autre.as_showS()
        self.assertEqual(len(self.moteur.crees), 1)
        self.assertEqual(autre.appels, ['show'])


class Pannes(unittest.TestCase):

    def test_une_image_impossible_ne_prive_pas_le_joueur_de_l_ampoule(self):
        notes = []
        classe = fausse_classe()
        mod.greffer(classe, mod.Image(FauxMoteur(panne=True), notes.append), notes.append)
        indicateur = classe()
        self.assertEqual(indicateur.as_showS(), 'montree')
        indicateur.as_hideS(True)
        indicateur._dispose()
        self.assertEqual(indicateur.appels, ['show', ('hide', True), 'dispose'])
        self.assertTrue(any('texture illisible' in note for note in notes))

    def test_meme_en_mode_masque_l_ampoule_revient_si_l_image_echoue(self):
        notes = []
        classe = fausse_classe()
        mod.greffer(classe, mod.Image(FauxMoteur(panne=True), notes.append), notes.append, masquer_l_ampoule=True)
        self.assertEqual(classe().as_showS(), 'montree')
        # Image reussie : l'ampoule du jeu n'est plus appelee.
        classe = fausse_classe()
        mod.greffer(classe, mod.Image(FauxMoteur(), notes.append), notes.append, masquer_l_ampoule=True)
        indicateur = classe()
        self.assertIsNone(indicateur.as_showS())
        self.assertEqual(indicateur.appels, [])

    def test_un_reglage_refuse_n_empeche_pas_l_image(self):
        notes = []
        moteur = FauxMoteur(refuse='horizontalAnchor')
        image = mod.Image(moteur, notes.append)
        image.montrer()
        self.assertEqual(len(moteur.racines), 1)
        self.assertTrue(moteur.racines[0].visible)
        self.assertTrue(any('horizontalAnchor' in note for note in notes))


class Branchement(unittest.TestCase):

    def setUp(self):
        self.avant = dict(sys.modules)
        mod._etat['defaire'] = None

    def tearDown(self):
        mod.fini()
        for nom in list(sys.modules):
            if nom not in self.avant:
                del sys.modules[nom]

    def _installer(self, classe):
        sys.modules['GUI'] = FauxMoteur()
        chemin = mod.MODULE_DU_JEU.split('.')
        for i in range(1, len(chemin) + 1):
            nom = '.'.join(chemin[:i])
            module = types.ModuleType(nom)
            module.__path__ = []
            sys.modules[nom] = module
            if i > 1:
                setattr(sys.modules['.'.join(chemin[:i - 1])], chemin[i - 1], module)
        setattr(sys.modules[mod.MODULE_DU_JEU], mod.CLASSE_DU_JEU, classe)

    def test_init_greffe_une_seule_fois_et_fini_defait(self):
        classe = fausse_classe()
        self._installer(classe)
        mod.init()
        premiere = classe.__dict__['as_showS']
        mod.init()
        self.assertIs(classe.__dict__['as_showS'], premiere)
        indicateur = classe()
        indicateur.as_showS()
        self.assertEqual(len(sys.modules['GUI'].racines), 1)
        mod.fini()
        self.assertNotIn('as_showS', classe.__dict__)
        self.assertEqual(sys.modules['GUI'].racines, [])

    def test_sans_les_modules_du_jeu_init_ne_leve_rien(self):
        sys.modules.pop('GUI', None)
        mod.init()
        self.assertIsNone(mod._etat['defaire'])

    def test_un_geste_disparu_du_jeu_laisse_la_classe_intacte(self):
        class SansGeste(object):
            def as_showS(self):
                pass
        self._installer(SansGeste)
        mod.init()
        self.assertIsNone(mod._etat['defaire'])
        self.assertEqual([n for n in SansGeste.__dict__ if n.startswith('as_')], ['as_showS'])

    def test_la_version_publiee_remplace_l_ampoule(self):
        # Demande du proprietaire, 12 decembre 2026.
        self.assertFalse(mod.MODE_ESSAI)
        classe = fausse_classe()
        self._installer(classe)
        mod.init()
        indicateur = classe()
        self.assertIsNone(indicateur.as_showS())
        self.assertEqual(indicateur.appels, [], 'l ampoule du jeu n est pas allumee')
        composant = sys.modules['GUI'].racines[0]
        self.assertTrue(composant.visible)
        self.assertEqual(composant.position[:2], (0.0, 0.5), 'a la place de l ampoule')
        indicateur.as_hideS(False)
        self.assertFalse(composant.visible)
        self.assertEqual(indicateur.appels, [('hide', False)])

    def test_la_version_publiee_rend_l_ampoule_si_l_image_echoue(self):
        classe = fausse_classe()
        self._installer(classe)
        sys.modules['GUI'] = FauxMoteur(panne=True)
        mod.init()
        indicateur = classe()
        self.assertEqual(indicateur.as_showS(), 'montree')
        self.assertEqual(indicateur.appels, ['show'])


class Paquet(unittest.TestCase):

    def setUp(self):
        self.dossier = tempfile.mkdtemp(prefix='dfx-icone-')

    def tearDown(self):
        shutil.rmtree(self.dossier, True)

    def test_le_paquet_contient_le_code_compile_et_l_image_sans_compression(self):
        chemin = construire.construire(self.dossier)
        self.assertEqual(os.path.basename(chemin), 'fr.draftelyx.sixieme_sens_icone_%s.wotmod' % mod.VERSION)
        with zipfile.ZipFile(chemin) as archive:
            self.assertIsNone(archive.testzip())
            noms = [i.filename for i in archive.infolist() if not i.filename.endswith('/')]
            self.assertEqual(noms, [
                'meta.xml',
                'res/scripts/client/gui/mods/mod_draftelyx_sixieme_sens.pyc',
                'res/gui/maps/icons/draftelyx/sixieme_sens.dds',
            ])
            self.assertTrue(all(i.compress_type == zipfile.ZIP_STORED for i in archive.infolist()))
            self.assertIn(mod.ID_MOD, archive.read('meta.xml'))
            image = archive.read('res/' + mod.TEXTURE)
        with open(chemin, 'rb') as fichier:
            premier = fichier.read()
        with open(construire.construire(self.dossier), 'rb') as fichier:
            self.assertEqual(fichier.read(), premier)  # meme source, meme paquet

        # L'image : un DDS 256 x 256, 32 bits, avec de la transparence et de l'ambre.
        self.assertEqual(image[:4], b'DDS ')
        hauteur, largeur = struct.unpack('<II', image[12:20])
        self.assertEqual((largeur, hauteur), (256, 256))
        self.assertEqual(len(image), 128 + 256 * 256 * 4)
        pixels = bytearray(image[128:])
        self.assertEqual(pixels[3], 0)  # le coin est transparent
        opaques = [i for i in range(0, len(pixels), 4) if pixels[i + 3] == 255]
        self.assertGreater(len(opaques), 2000)
        # Ambre #ffb020, range en bleu-vert-rouge-alpha.
        self.assertTrue(any(tuple(pixels[i:i + 3]) == (0x20, 0xb0, 0xff) for i in opaques))

    def test_le_decodeur_d_image_relit_un_png_connu(self):
        import zlib

        def morceau(nom, contenu):
            return struct.pack('>I', len(contenu)) + nom + contenu + struct.pack('>I', zlib.crc32(nom + contenu) & 0xffffffff)

        # 2 x 2, filtres « aucun » puis « haut ».
        lignes = b'\x00' + b'\x01\x02\x03\x04\x05\x06\x07\x08' + b'\x02' + b'\x01\x01\x01\x01\x00\x00\x00\x00'
        png = (b'\x89PNG\r\n\x1a\n' + morceau(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 6, 0, 0, 0))
               + morceau(b'IDAT', zlib.compress(lignes)) + morceau(b'IEND', b''))
        largeur, hauteur, pixels = construire.lire_png(png)
        self.assertEqual((largeur, hauteur), (2, 2))
        self.assertEqual(list(pixels), [1, 2, 3, 4, 5, 6, 7, 8, 2, 3, 4, 5, 5, 6, 7, 8])
        self.assertEqual(list(bytearray(construire.en_dds(2, 2, pixels)[128:132])), [3, 2, 1, 4])


if __name__ == '__main__':
    unittest.main()
