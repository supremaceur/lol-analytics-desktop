# -*- coding: utf-8 -*-
"""
Construit le paquet du mod DRAFTELYX Garage Insight.

    C:\\dev\\outils\\python27\\python.exe construire.py [dossier de sortie]

Exige Python 2.7 : c'est celui que le client du jeu embarque, et un
client normal ne charge que du code compile par lui.

Le paquet est un ZIP SANS compression contenant `meta.xml` et le code
compile sous `res/scripts/client/gui/mods/`. Sortie par defaut :
`dist/` a cote de ce fichier (ignore par Git).

⚠️ Ce script ne copie RIEN dans le dossier du jeu. Installer le mod est
un geste du proprietaire, sur son poste de jeu.
"""

import os
import py_compile
import shutil
import sys
import tempfile
import zipfile

ICI = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(ICI, 'source', 'mod_draftelyx_garage_insight.py')
NOM_DU_MODULE = 'mod_draftelyx_garage_insight'
DOSSIER_DANS_LE_PAQUET = 'res/scripts/client/gui/mods'

META = u"""<root>
    <id>%(id)s</id>
    <version>%(version)s</version>
    <name>DRAFTELYX Garage Insight</name>
    <description>Writes the setup of your own vehicles (modules, equipment, crew skills) to a local file for the DRAFTELYX companion, in the garage only. Nothing during combat, no network, no advertising.</description>
</root>
"""

# Date fixe des entrees : deux constructions du meme code donnent le meme paquet.
DATE_FIXE = (2026, 1, 1, 0, 0, 0)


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


def _entree(nom, dossier=False):
    info = zipfile.ZipInfo(nom, DATE_FIXE)
    info.compress_type = zipfile.ZIP_STORED
    info.external_attr = 0o40755 << 16 if dossier else 0o644 << 16
    if dossier:
        info.external_attr |= 0x10
    return info


def construire(sortie=None):
    """Compile la source et ecrit le paquet. Rend le chemin du paquet."""
    if sys.version_info[:2] != (2, 7):
        raise RuntimeError('Python 2.7 exige (celui du client du jeu), pas %d.%d' % sys.version_info[:2])
    id_mod, version = _lire_constantes()
    sortie = sortie or os.path.join(ICI, 'dist')
    if not os.path.isdir(sortie):
        os.makedirs(sortie)

    travail = tempfile.mkdtemp(prefix='dfx-construire-')
    try:
        compile_ = os.path.join(travail, NOM_DU_MODULE + '.pyc')
        # `dfile` : le nom grave dans le code compile, a la place du chemin du poste.
        py_compile.compile(SOURCE, cfile=compile_, dfile=NOM_DU_MODULE + '.py', doraise=True)
        with open(compile_, 'rb') as fichier:
            octets = bytearray(fichier.read())
        # Octets 4 a 7 : date de la source. Mise a zero pour un paquet reproductible.
        octets[4:8] = b'\x00\x00\x00\x00'

        chemin = os.path.join(sortie, '%s_%s.wotmod' % (id_mod, version))
        with zipfile.ZipFile(chemin, 'w', zipfile.ZIP_STORED) as archive:
            archive.writestr(_entree('meta.xml'), (META % {'id': id_mod, 'version': version}).encode('utf-8'))
            morceaux = DOSSIER_DANS_LE_PAQUET.split('/')
            for i in range(1, len(morceaux) + 1):
                archive.writestr(_entree('/'.join(morceaux[:i]) + '/', dossier=True), b'')
            archive.writestr(_entree('%s/%s.pyc' % (DOSSIER_DANS_LE_PAQUET, NOM_DU_MODULE)), bytes(octets))
        return chemin
    finally:
        shutil.rmtree(travail, True)


if __name__ == '__main__':
    print construire(sys.argv[1] if len(sys.argv) > 1 else None)
