# -*- coding: utf-8 -*-
"""
Construit le paquet du mod DRAFTELYX Icone du sixieme sens.

    C:\\dev\\outils\\python27\\python.exe construire.py [dossier de sortie]

Exige Python 2.7 : c'est celui que le client du jeu embarque, et un
client normal ne charge que du code compile par lui.

Le paquet est un ZIP SANS compression :

    meta.xml
    res/scripts/client/gui/mods/mod_draftelyx_sixieme_sens.pyc
    res/gui/maps/icons/draftelyx/sixieme_sens.dds

L'image vient de `source/sixieme-sens.png` (le dessin « radar », ambre,
produit par `source/dessins.js`). Elle est convertie ici en DDS sans
compression (32 bits, avec transparence) : c'est le format des textures
du jeu, le seul atteste pour une image affichee par le moteur.

⚠️ Ce script ne copie RIEN dans le dossier du jeu.
"""

import os
import py_compile
import shutil
import struct
import sys
import tempfile
import zipfile
import zlib

ICI = os.path.dirname(os.path.abspath(__file__))
NOM_DU_MODULE = 'mod_draftelyx_sixieme_sens'
SOURCE = os.path.join(ICI, 'source', NOM_DU_MODULE + '.py')
IMAGE = os.path.join(ICI, 'source', 'sixieme-sens.png')
DOSSIER_DU_CODE = 'res/scripts/client/gui/mods'
DOSSIER_DE_L_IMAGE = 'res/gui/maps/icons/draftelyx'
NOM_DE_L_IMAGE = 'sixieme_sens.dds'

META = u"""<root>
    <id>%(id)s</id>
    <version>%(version)s</version>
    <name>DRAFTELYX Sixth Sense Icon</name>
    <description>Shows an original icon when the game shows its Sixth Sense bulb, for the same duration. No added information, no timer, no network, no advertising.</description>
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


def lire_png(octets):
    """Decode un PNG 8 bits non entrelace, RVBA ou RVB (image sans transparence).

    Rend (largeur, hauteur, pixels RVBA).
    """
    if octets[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('ce fichier n\'est pas un PNG')
    position, comprime, entete = 8, [], None
    while position < len(octets):
        longueur, nom = struct.unpack('>I4s', octets[position:position + 8])
        contenu = octets[position + 8:position + 8 + longueur]
        if nom == b'IHDR':
            entete = struct.unpack('>IIBBBBB', contenu)
        elif nom == b'IDAT':
            comprime.append(contenu)
        position += 12 + longueur
    largeur, hauteur, profondeur, couleur, _, _, entrelace = entete
    if (profondeur, entrelace) != (8, 0) or couleur not in (2, 6):
        raise ValueError('PNG attendu : 8 bits, RVBA ou RVB, non entrelace')
    canaux = 4 if couleur == 6 else 3
    brut = bytearray(zlib.decompress(b''.join(comprime)))
    pas = largeur * canaux
    pixels = bytearray(pas * hauteur)
    precedente = bytearray(pas)
    lu = 0
    for y in range(hauteur):
        filtre = brut[lu]
        ligne = brut[lu + 1:lu + 1 + pas]
        lu += 1 + pas
        for x in range(pas):
            gauche = ligne[x - canaux] if x >= canaux else 0
            haut = precedente[x]
            coin = precedente[x - canaux] if x >= canaux else 0
            if filtre == 1:
                ajout = gauche
            elif filtre == 2:
                ajout = haut
            elif filtre == 3:
                ajout = (gauche + haut) // 2
            elif filtre == 4:
                estime = gauche + haut - coin
                ecarts = (abs(estime - gauche), abs(estime - haut), abs(estime - coin))
                ajout = (gauche, haut, coin)[ecarts.index(min(ecarts))]
            else:
                ajout = 0
            ligne[x] = (ligne[x] + ajout) & 0xFF
        pixels[y * pas:(y + 1) * pas] = ligne
        precedente = ligne
    if canaux == 3:
        opaques = bytearray(b'\xff' * (largeur * hauteur * 4))
        for canal in range(3):
            opaques[canal::4] = pixels[canal::3]
        pixels = opaques
    return largeur, hauteur, pixels


def en_dds(largeur, hauteur, rvba):
    """Un DDS 32 bits sans compression (A8R8G8B8), sans niveaux reduits."""
    bvra = bytearray(rvba)
    bvra[0::4], bvra[2::4] = rvba[2::4], rvba[0::4]
    entete = struct.pack(
        '<4s7I44x8I5I',
        b'DDS ', 124,
        0x1 | 0x2 | 0x4 | 0x8 | 0x1000,      # CAPS, HEIGHT, WIDTH, PITCH, PIXELFORMAT
        hauteur, largeur, largeur * 4, 0, 0,
        32, 0x41, 0, 32,                      # format : RVB + transparence, 32 bits
        0x00FF0000, 0x0000FF00, 0x000000FF, 0xFF000000,
        0x1000, 0, 0, 0, 0)                   # TEXTURE
    return entete + bytes(bvra)


def _entree(nom, dossier=False):
    info = zipfile.ZipInfo(nom, DATE_FIXE)
    info.compress_type = zipfile.ZIP_STORED
    info.external_attr = 0o40755 << 16 if dossier else 0o644 << 16
    if dossier:
        info.external_attr |= 0x10
    return info


def construire(sortie=None):
    """Compile la source, convertit l'image et ecrit le paquet. Rend son chemin."""
    if sys.version_info[:2] != (2, 7):
        raise RuntimeError('Python 2.7 exige (celui du client du jeu), pas %d.%d' % sys.version_info[:2])
    id_mod, version = _lire_constantes()
    sortie = sortie or os.path.join(ICI, 'dist')
    if not os.path.isdir(sortie):
        os.makedirs(sortie)

    with open(IMAGE, 'rb') as fichier:
        image = en_dds(*lire_png(fichier.read()))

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
        dossiers = set()
        with zipfile.ZipFile(chemin, 'w', zipfile.ZIP_STORED) as archive:
            archive.writestr(_entree('meta.xml'), (META % {'id': id_mod, 'version': version}).encode('utf-8'))
            for dossier, nom, contenu in (
                    (DOSSIER_DU_CODE, NOM_DU_MODULE + '.pyc', bytes(octets)),
                    (DOSSIER_DE_L_IMAGE, NOM_DE_L_IMAGE, image)):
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
