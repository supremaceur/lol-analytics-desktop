# -*- coding: utf-8 -*-
"""
DRAFTELYX Garage Insight -- mod World of Tanks (Python 2.7, celui du client).

CE QUE FAIT CE MOD
    Au garage, quand le client a fini de synchroniser le compte, il lit
    les chars POSSEDES par le joueur (modules, equipements, consommables,
    obus, modifications de terrain, equipage) et ecrit UN fichier JSON,
    hors du dossier du jeu. Le compagnon DRAFTELYX lit ce fichier.

CE QU'IL NE FAIT PAS, ET NE DOIT JAMAIS FAIRE
    - rien pendant une bataille : aucune lecture, aucune ecriture ;
    - aucun affichage dans le jeu, aucun message, aucune publicite ;
    - aucun reseau, aucun port : seulement un fichier sur le disque ;
    - aucun fichier dans le dossier d'installation du jeu ;
    - aucune modification d'un char, d'un equipage ou d'un reglage ;
    - ni credits, ni or, ni experience, ni depot, ni amis, ni clan, ni
      pseudonyme, ni identifiant de compte, ni nom d'un membre d'equipage ;
    - rien d'un autre joueur.

REGLE DE CONSTRUCTION
    Le mod ne doit JAMAIS gener le jeu : toute erreur est attrapee et
    notee dans le journal du client, puis oubliee. Chaque lecture d'un
    objet du client est protegee : un champ absent donne None.

    La logique (lire un objet, reduire, attendre le calme, ecrire)
    n'importe RIEN du client : elle se teste hors du jeu. Seul le bas du
    fichier (« branchement au client ») touche aux modules du jeu.

⚠️ NIVEAU DE PREUVE. Les noms viennent des scripts publies du client
(2.4.2, depot communautaire) : seules des DECLARATIONS ont ete lues,
aucun objet reel n'a ete vu. Voir, dans le depot du site,
docs/memoire/jeux/wargaming/ETUDE-PHASE-10-GARAGE.md.
"""

import hashlib
import json
import os
import time

ID_MOD = 'fr.draftelyx.garage_insight'
VERSION = '0.1.1'
FORMAT = 1

# Sous le dossier des preferences du jeu (%APPDATA%\Wargaming.net\WorldOfTanks).
SOUS_DOSSIER = ('mods', 'draftelyx', 'garage')
NOM_DU_FICHIER = 'garage.json'

DELAI_CALME_S = 5.0      # sans nouvelle synchronisation avant de lire
CHARS_MAX = 2000
EMPLACEMENTS_MAX = 12    # equipements, consommables, obus : par char
EQUIPAGE_MAX = 10
COMPETENCES_MAX = 24
MODIFICATIONS_MAX = 64

NOMBRE_MAX = 10 ** 10
LONGUEUR_MAX_TEXTE = 64

MODULES = ('gun', 'turret', 'engine', 'chassis', 'radio')
VRAI_FAUX_DU_CHAR = ('isPremium', 'isElite', 'isRented', 'isFavorite', 'isCrewFull')


# ---------------------------------------------------------------------
# Logique pure -- aucun import du client
# ---------------------------------------------------------------------

def nombre(valeur):
    """Un entier fini et borne, sinon None. Un booleen n'est pas un nombre."""
    if isinstance(valeur, bool):
        return None
    if isinstance(valeur, (int, long)):
        return int(valeur) if -NOMBRE_MAX <= valeur <= NOMBRE_MAX else None
    return None


def vrai_faux(valeur):
    """Un booleen, sinon None : 0 et 1 ne sont pas des booleens."""
    return valeur if isinstance(valeur, bool) else None


def effectif_plein(valeur):
    """isCrewFull : le client 2.4.2.1 rend False, ou l'EFFECTIF de l'equipage (un entier).

    Vu a l'essai reel du 11 decembre 2026 : la version 0.1.0 attendait un
    booleen et rendait None pour tout equipage complet.
    """
    if isinstance(valeur, bool):
        return valeur
    if isinstance(valeur, (int, long)):
        return valeur > 0
    return None


def texte_sur(valeur):
    """Un nom technique court (char, equipement, competence), sinon None."""
    if not isinstance(valeur, basestring):
        return None
    if isinstance(valeur, str):
        try:
            valeur = valeur.decode('utf-8')
        except UnicodeError:
            return None
    valeur = valeur.strip()
    if not valeur or len(valeur) > LONGUEUR_MAX_TEXTE:
        return None
    for lettre in valeur:
        if not (lettre.isalnum() or lettre in u'_-:. '):
            return None
    return valeur


def lire(objet, nom):
    """Un attribut d'un objet du client, sans jamais laisser passer une erreur."""
    if objet is None:
        return None
    try:
        return getattr(objet, nom, None)
    except Exception:
        return None


def appeler(objet, nom, *arguments):
    """Une methode d'un objet du client, sans jamais laisser passer une erreur."""
    methode = lire(objet, nom)
    if methode is None:
        return None
    try:
        return methode(*arguments)
    except Exception:
        return None


def en_liste(valeur, maximum):
    """Une liste bornee, ou None si ce n'est pas iterable."""
    if valeur is None or isinstance(valeur, (basestring, dict)):
        return None
    try:
        elements = []
        for element in valeur:
            if len(elements) >= maximum:
                break
            elements.append(element)
        return elements
    except Exception:
        return None


def liste_de_nombres(valeur, maximum):
    """Une liste courte d'entiers, sinon None."""
    elements = en_liste(valeur, maximum)
    if elements is None:
        return None
    nombres = [nombre(element) for element in elements]
    return None if any(element is None for element in nombres) else nombres


def reduire_objet(objet, avec_nombre=False):
    """Un module, un equipement, un consommable ou un obus : identifiant et nom technique.

    Un emplacement vide (None) reste None.
    """
    if objet is None:
        return None
    identifiant = nombre(lire(objet, 'intCD'))
    if identifiant is None or identifiant <= 0:
        return None
    reduit = {'id': identifiant, 'nom': texte_sur(lire(objet, 'name'))}
    if avec_nombre:
        reduit['nombre'] = nombre(lire(objet, 'count'))
    return reduit


def reduire_emplacements(collecteur, avec_nombre=False):
    """Ce qui est monte, emplacement par emplacement ; None si illisible."""
    montes = en_liste(lire(collecteur, 'installed'), EMPLACEMENTS_MAX)
    if montes is None:
        return None
    return [reduire_objet(objet, avec_nombre) for objet in montes]


def reduire_membre(membre):
    """Un membre d'equipage : role, niveau, competences. JAMAIS son nom."""
    if membre is None:
        return None
    competences = en_liste(lire(membre, 'skills'), COMPETENCES_MAX)
    return {
        'role': texte_sur(lire(membre, 'role')),
        'niveau': nombre(lire(membre, 'roleLevel')),
        'competences': None if competences is None else [
            {'nom': texte_sur(lire(competence, 'name')), 'niveau': nombre(lire(competence, 'level'))}
            for competence in competences
        ],
    }


def reduire_equipage(equipage):
    """Les emplacements d'equipage, dans l'ordre du client ; None pour un emplacement vide."""
    emplacements = en_liste(equipage, EQUIPAGE_MAX)
    if emplacements is None:
        return None
    membres = []
    for emplacement in emplacements:
        # Le client rend des couples (rang, membre ou None).
        if isinstance(emplacement, (tuple, list)) and len(emplacement) == 2:
            membres.append(reduire_membre(emplacement[1]))
        else:
            return None
    return membres


def reduire_modifications(char):
    """Les modifications de terrain : avancement et choix actifs ; None si illisible."""
    progression = lire(char, 'postProgression')
    if progression is None:
        return None
    avancement = appeler(progression, 'getCompletion')
    avancement = lire(avancement, 'value') if avancement is not None else None
    return {
        'avancement': texte_sur(avancement) if isinstance(avancement, basestring) else nombre(avancement),
        'actives': liste_de_nombres(appeler(progression, 'getActiveModifications', char), MODIFICATIONS_MAX),
    }


def reduire_char(char):
    """Un char possede, reduit a la liste fermee. None s'il n'a pas d'identifiant."""
    identifiant = nombre(lire(char, 'intCD'))
    if identifiant is None or identifiant <= 0:
        return None
    fiche = {
        'id': identifiant,
        'nom': texte_sur(lire(char, 'name')),
        'niveau': nombre(lire(char, 'level')),
        'classe': texte_sur(lire(char, 'type')),
        'modules': dict((nom, reduire_objet(lire(char, nom))) for nom in MODULES),
        'equipements': reduire_emplacements(lire(char, 'optDevices')),
        'consommables': reduire_emplacements(lire(char, 'consumables')),
        'directives': reduire_emplacements(lire(char, 'battleBoosters')),
        'obus': reduire_emplacements(lire(char, 'shells'), avec_nombre=True),
        'modifications': reduire_modifications(char),
        'equipage': reduire_equipage(lire(char, 'crew')),
    }
    for nom in VRAI_FAUX_DU_CHAR:
        fiche[nom] = (effectif_plein if nom == 'isCrewFull' else vrai_faux)(lire(char, nom))
    return fiche


def construire_fiche(chars, maintenant=None):
    """La fiche ecrite sur le disque. None si la liste des chars est illisible."""
    liste = en_liste(chars, CHARS_MAX + 1)
    if liste is None:
        return None
    reduits = [fiche for fiche in (reduire_char(char) for char in liste[:CHARS_MAX]) if fiche is not None]
    reduits.sort(key=lambda fiche: fiche['id'])
    return {
        'format': FORMAT,
        'mod': ID_MOD,
        'version': VERSION,
        'ecritLe': int(maintenant if maintenant is not None else time.time()),
        'tronque': len(liste) > CHARS_MAX,
        'chars': reduits,
    }


def empreinte(fiche):
    """L'empreinte du contenu, sans la date : sert a ne pas reecrire un garage inchange."""
    contenu = dict(fiche)
    contenu.pop('ecritLe', None)
    return hashlib.sha1(json.dumps(contenu, sort_keys=True)).hexdigest()


class Releveur(object):
    """Attend le calme apres une synchronisation, puis lit et ecrit le garage.

    Plusieurs synchronisations se suivent a l'ouverture du garage : une
    seule lecture, apres DELAI_CALME_S sans nouvelle synchronisation.
    """

    def __init__(self, lire_chars, planifier, ecrire, est_au_garage, journal, horloge=time.time):
        self._lire_chars = lire_chars
        self._planifier = planifier
        self._ecrire = ecrire
        self._est_au_garage = est_au_garage
        self._journal = journal
        self._horloge = horloge
        self._tour = 0           # numero de la derniere synchronisation notee
        self._derniere = None    # empreinte du dernier contenu ecrit
        self._ecritures = 0

    # -- etat, pour les essais ----------------------------------------
    def ecritures(self):
        return self._ecritures

    # -- entrees -------------------------------------------------------
    def noter(self, *_):
        """Le client vient de synchroniser le compte : une lecture est a prevoir."""
        try:
            self._tour += 1
            tour = self._tour
            self._planifier(DELAI_CALME_S, lambda: self._relever(tour))
        except Exception:
            self._journal('noter : erreur ignoree')

    # -- suites --------------------------------------------------------
    def _relever(self, tour):
        try:
            if tour != self._tour:
                return               # une synchronisation plus recente attend son tour
            if not self._est_au_garage():
                return               # en bataille : rien ; le retour au garage resynchronise
            fiche = construire_fiche(self._lire_chars(), self._horloge())
            if fiche is None:
                return               # compte pas encore pret : la synchronisation suivante relira
            marque = empreinte(fiche)
            if marque == self._derniere:
                return
            if self._ecrire(NOM_DU_FICHIER, json.dumps(fiche, sort_keys=True)):
                self._derniere = marque
                self._ecritures += 1
        except Exception:
            self._journal('releve : erreur ignoree')


# ---------------------------------------------------------------------
# Ecriture sur le disque -- sans le client non plus
# ---------------------------------------------------------------------

def est_dans(dossier, parent):
    """Vrai si `dossier` est `parent` ou se trouve dessous."""
    dossier = os.path.normcase(os.path.abspath(dossier))
    parent = os.path.normcase(os.path.abspath(parent))
    return dossier == parent or dossier.startswith(parent.rstrip(os.sep) + os.sep)


def creer_ecrivain(dossier, dossier_du_jeu=None, journal=None):
    """Rend la fonction `ecrire(nom, texte)`, ou None si le dossier est refuse.

    ⚠️ Jamais dans le dossier d'installation du jeu. Un seul nom accepte.
    """
    if not dossier or (dossier_du_jeu and est_dans(dossier, dossier_du_jeu)):
        return None

    def ecrire(nom, texte):
        try:
            if nom != NOM_DU_FICHIER:
                return False
            if not os.path.isdir(dossier):
                os.makedirs(dossier)
            cible = os.path.join(dossier, nom)
            provisoire = cible + '.tmp'
            with open(provisoire, 'wb') as fichier:
                fichier.write(texte if isinstance(texte, str) else texte.encode('utf-8'))
            if os.path.exists(cible):
                os.remove(cible)
            os.rename(provisoire, cible)
            return True
        except Exception:
            if journal:
                journal('ecriture impossible')
            return False

    return ecrire


# ---------------------------------------------------------------------
# Branchement au client -- tout ce qui suit n'est JAMAIS verifie hors du jeu
# ---------------------------------------------------------------------

_etat = {'releveur': None, 'branche': False, 'signale': False}


def _journal(message):
    """Une ligne dans le journal du client. Jamais de donnee de joueur."""
    try:
        print '[%s %s] %s' % (ID_MOD, VERSION, message)
    except Exception:
        pass


def _dossier_de_sortie():
    import BigWorld
    lire_chemin = getattr(BigWorld, 'wg_getPreferencesFilePath', None) or getattr(BigWorld, 'getPreferencesFilePath', None)
    if lire_chemin is None:
        return None
    chemin = lire_chemin()
    if isinstance(chemin, str):
        try:
            chemin = chemin.decode('utf-8')
        except UnicodeError:
            chemin = chemin.decode('mbcs', 'replace')
    return os.path.join(os.path.dirname(chemin), *SOUS_DOSSIER)


def _est_au_garage():
    """Vrai tant que le joueur est un compte (garage), faux en bataille."""
    import BigWorld
    joueur = BigWorld.player()
    return joueur is not None and hasattr(joueur, 'battleResultsCache')


def _planifier(delai, fonction):
    import BigWorld
    BigWorld.callback(delai, fonction)


def _cache_des_objets():
    """Le service des objets du compte (gui/shared/items_cache.py, client 2.4.2)."""
    from helpers import dependency
    from skeletons.gui.shared import IItemsCache
    return dependency.instance(IItemsCache)


def _lire_chars():
    """Les chars a l'inventaire du joueur, ou None tant que le compte n'est pas synchronise."""
    from gui.shared.utils.requesters import REQ_CRITERIA
    cache = _cache_des_objets()
    if not cache.isSynced():
        return None
    return cache.items.getVehicles(REQ_CRITERIA.INVENTORY).values()


def _sur_synchronisation(*_):
    try:
        if _etat['releveur'] is not None:
            _etat['releveur'].noter()
    except Exception:
        _journal('synchronisation : erreur ignoree')


def _brancher():
    """S'abonne aux synchronisations du compte. Retente au garage si le client n'etait pas pret."""
    if _etat['branche']:
        return
    try:
        evenement = _cache_des_objets().onSyncCompleted
        evenement += _sur_synchronisation
        _etat['branche'] = True
    except Exception:
        if not _etat['signale']:
            _etat['signale'] = True
            _journal('service des objets indisponible : nouvel essai au garage')


def _sur_garage(*_):
    try:
        _brancher()
        _sur_synchronisation()
    except Exception:
        _journal('garage : erreur ignoree')


def init():
    """Appelee par le client au chargement du mod."""
    try:
        ecrire = creer_ecrivain(_dossier_de_sortie(), os.getcwd(), _journal)
        if ecrire is None:
            _journal('dossier de sortie refuse, mod inactif')
            return
        _etat['releveur'] = Releveur(_lire_chars, _planifier, ecrire, _est_au_garage, _journal)
        from PlayerEvents import g_playerEvents
        g_playerEvents.onAccountShowGUI += _sur_garage
        _brancher()
        _journal('pret')
    except Exception:
        _etat['releveur'] = None
        _journal('chargement impossible, mod inactif')


def fini():
    """Appelee par le client a la fermeture."""
    try:
        from PlayerEvents import g_playerEvents
        g_playerEvents.onAccountShowGUI -= _sur_garage
        if _etat['branche']:
            evenement = _cache_des_objets().onSyncCompleted
            evenement -= _sur_synchronisation
            _etat['branche'] = False
    except Exception:
        pass
    _etat['signale'] = False
    _etat['releveur'] = None
