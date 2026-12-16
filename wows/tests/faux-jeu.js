// Lance un programme de mod WoWS comme le jeu 15.11 (releve du 16 decembre 2026) :
// les modules du jeu sont DONNES (events, ui…), les importer est refuse, et seuls
// les mots de sa liste existent — ni IOError, ni ValueError, ni IndexError.
// Source des mots : wgmods/Mods-API-Documentation, « Available builtins ».

/** Python 2.7 : `module(nom, **valeurs)` prepare un module, `charger()` lance `sys.argv[1]`. */
const CHARGEUR = `
import __builtin__, json, os, sys
class Module(object):
    def __init__(self, **k): self.__dict__.update(k)
modules_du_jeu = {}
def module(nom, **k): modules_du_jeu[nom] = Module(**k)
MOTS = '''True False None abs all any basestring bin bytearray callable classmethod cmp complex delattr dir
enumerate filter format frozenset getattr hasattr hash hex id isinstance issubclass iter long map next oct reduce
repr reversed setattr slice staticmethod super tuple type unichr unicode vars list dict int float bool str set len
zip range xrange max min round sum divmod ord chr pow sorted object property Exception'''.split()
journal_du_jeu = []
def ouvrir(chemin, *a):
    # Fichier absent OU hors du dossier du mod : le jeu l'ecrit dans son journal et ne rend RIEN.
    dedans = os.path.abspath(chemin).startswith(os.path.abspath(modules_du_jeu['utils'].getModDir()) + os.sep)
    if not dedans or (not (a and a[0][0] in 'wa') and not os.path.exists(chemin)):
        journal_du_jeu.append(chemin)
        return None
    return open(chemin, *a)
PERMIS = 'xml copy struct Keys Math datetime re math time array SpatialUI xml.dom'.split()
def importer(nom, *a, **k):
    if nom not in PERMIS: raise ImportError("Module '%s' was not found in standard library" % nom)
    return __import__(nom, *a, **k)
def charger():
    texte = open(sys.argv[1]).read()
    texte.decode('ascii')
    mots = dict((n, getattr(__builtin__, n)) for n in MOTS)
    mots.update(open=ouvrir, __import__=importer)
    monde = dict(modules_du_jeu, __builtins__=mots, __name__='Main')
    exec compile(texte, sys.argv[1], 'exec') in monde
`;

module.exports = { CHARGEUR };
