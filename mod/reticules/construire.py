# -*- coding: utf-8 -*-
"""
Construit le paquet du mod DRAFTELYX Reticule « losange cyan ».

    C:\\dev\\outils\\python27\\python.exe construire.py [dossier de sortie]

Exige Python 2.7 : c'est celui que le client du jeu embarque, et un
client normal ne charge que du code compile par lui.

Le paquet est un ZIP SANS compression :

    meta.xml
    res/scripts/client/gui/mods/mod_draftelyx_reticule.pyc
    res/gui/maps/icons/draftelyx/reticule/<image>.dds   (43 images)

Les images viennent de `source/textures/*.png` (rendu des traces de
`source/textures.js`). Leur conversion en DDS et l'ecriture des entrees
du ZIP sont celles du mod de l'icone du sixieme sens, reprises telles
quelles depuis son `construire.py`.

⚠️ Ce script ne copie RIEN dans le dossier du jeu.
"""

import imp
import os
import py_compile
import shutil
import sys
import tempfile
import zipfile

ICI = os.path.dirname(os.path.abspath(__file__))
NOM_DU_MODULE = 'mod_draftelyx_reticule'
SOURCE = os.path.join(ICI, 'source', NOM_DU_MODULE + '.py')
DOSSIER_DES_PNG = os.path.join(ICI, 'source', 'textures')
DOSSIER_DU_CODE = 'res/scripts/client/gui/mods'
DOSSIER_DES_IMAGES = 'res/gui/maps/icons/draftelyx/reticule'

# Nom de l'image -> (largeur, hauteur) attendues. Une image d'une autre
# taille arrete la construction : le mod compte sur ces cotes.
IMAGES = dict([('decor', (128, 128)), ('pret', (128, 32)), ('virgule', (32, 32)), ('s', (32, 32)),
               ('rail', (8, 8)), ('plein_ambre', (8, 8)), ('plein_cyan', (8, 8))]
              + [('chiffre_%d' % n, (32, 32)) for n in range(10)]
              + [('anneau_rail', (256, 256)), ('anneau_pret', (256, 256))]
              + [('arc_%02d' % n, (64, 64)) for n in range(24)])

META = u"""<root>
    <id>%(id)s</id>
    <version>%(version)s</version>
    <name>DRAFTELYX Reticle</name>
    <description>Draws an original cyan diamond at the centre of the reticle with a reload ring and timer for the player's own gun, as reported by the client, in place of the game's central marker and reload ring. The gun marker, its colour and the dispersion circle stay those of the game. No calculation, no network, no advertising.</description>
</root>
"""

DATE_FIXE = (2026, 1, 1, 0, 0, 0)

sys.dont_write_bytecode = True   # ne rien ecrire a cote du script de l'autre mod
_icone = imp.load_source('dfx_construire_icone', os.path.join(ICI, '..', 'sixieme-sens-icone', 'construire.py'))
lire_png, en_dds, _entree = _icone.lire_png, _icone.en_dds, _icone._entree


def _lire_constantes():
    """ID_MOD et VERSION, lus dans la source sans l'executer dans ce processus."""
    valeurs = {}
    with open(SOURCE, 'rb') as fichier:
        for ligne in fichier:
            for nom in ('ID_MOD', 'VERSION'):
                if ligne.startswith(nom + ' = '):
                    valeurs[nom] = ligne.split('=', 1)[1].strip().strip("'\"")
    if sorted(valeurs) != ['ID_MOD', 'VERSION']:
        raise RuntimeError('ID_MOD ou VERSION introuvable dans la source')
    return valeurs['ID_MOD'], valeurs['VERSION']


def lire_images():
    """Rend [(nom, DDS)], dans l'ordre des noms. Verifie les cotes."""
    images = []
    for nom in sorted(IMAGES):
        with open(os.path.join(DOSSIER_DES_PNG, nom + '.png'), 'rb') as fichier:
            largeur, hauteur, pixels = lire_png(fichier.read())
        if (largeur, hauteur) != IMAGES[nom]:
            raise ValueError('%s.png : %dx%d, attendu %dx%d' % ((nom, largeur, hauteur) + IMAGES[nom]))
        images.append((nom, en_dds(largeur, hauteur, pixels)))
    return images


def construire(sortie=None):
    """Compile la source, convertit les images et ecrit le paquet. Rend son chemin."""
    if sys.version_info[:2] != (2, 7):
        raise RuntimeError('Python 2.7 exige (celui du client du jeu), pas %d.%d' % sys.version_info[:2])
    id_mod, version = _lire_constantes()
    sortie = sortie or os.path.join(ICI, 'dist')
    if not os.path.isdir(sortie):
        os.makedirs(sortie)
    images = lire_images()

    travail = tempfile.mkdtemp(prefix='dfx-construire-')
    try:
        compile_ = os.path.join(travail, NOM_DU_MODULE + '.pyc')
        py_compile.compile(SOURCE, cfile=compile_, dfile=NOM_DU_MODULE + '.py', doraise=True)
        with open(compile_, 'rb') as fichier:
            octets = bytearray(fichier.read())
        octets[4:8] = b'\x00\x00\x00\x00'   # date de la source : paquet reproductible

        contenus = [(DOSSIER_DU_CODE, NOM_DU_MODULE + '.pyc', bytes(octets))]
        contenus += [(DOSSIER_DES_IMAGES, nom + '.dds', dds) for nom, dds in images]

        chemin = os.path.join(sortie, '%s_%s.wotmod' % (id_mod, version))
        dossiers = set()
        with zipfile.ZipFile(chemin, 'w', zipfile.ZIP_STORED) as archive:
            archive.writestr(_entree('meta.xml'), (META % {'id': id_mod, 'version': version}).encode('utf-8'))
            for dossier, nom, contenu in contenus:
                morceaux = dossier.split('/')
                for i in range(1, len(morceaux) + 1):
                    parent = '/'.join(morceaux[:i]) + '/'
                    if parent not in dossiers:
                        dossiers.add(parent)
                        archive.writestr(_entree(parent, dossier=True), b'')
                archive.writestr(_entree('%s/%s' % (dossier, nom)), contenu)
        return chemin
    finally:
        shutil.rmtree(travail, True)


if __name__ == '__main__':
    print construire(sys.argv[1] if len(sys.argv) > 1 else None)
