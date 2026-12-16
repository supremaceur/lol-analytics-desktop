# DRAFTELYX - World of Warships : PR des joueurs de la bataille.
# Version 0.1.0
#
# Complete pr-joueurs.unbound. L'application Draftelyx lit la liste des
# joueurs que le jeu ecrit au debut de la bataille, demande leurs statistiques
# PUBLIQUES au site, puis ecrit le resultat dans FICHIER. Ce mod le relit et
# le donne a l'affichage : ni position, ni etat, ni conseil de tir.
#
# Rien n'est ecrit ni envoye d'ici. Interface officielle des mods
# (wgmods/Mods-API-Documentation), Python 2.7.

API_VERSION = 'API_v1.0'
MOD_NAME = 'DraftelyxPR'

# Remplace a l'installation : fichier de l'application, hors du dossier du jeu.
FICHIER = u''
COMPOSANT = 'draftelyxPR'
INTERVALLE = 2.0


def noter(message):
    try:
        utils.logInfo('[Draftelyx] ' + message)
    except Exception:
        pass


def lire_fichier(chemin):
    try:
        fichier = open(chemin, 'r')
    except IOError:
        return ''
    try:
        return fichier.read()
    finally:
        fichier.close()


def valeurs(texte):
    """
    « allies;1432 », « ennemis;1510 », puis « pseudo;PR;PR sur ce navire;rang de cible ».
    -1 : inconnu ; la derniere ligne est « fin ». Vide tant qu'elle manque.
    """
    lignes = [l.strip().split(';') for l in texte.split('\n') if l.strip()]
    if not lignes or lignes[-1] != ['fin']:
        return {}
    sortie = {}
    for l in lignes[:-1]:
        try:
            if len(l) == 2:
                sortie['equipe_' + l[0]] = int(l[1])
            else:
                sortie['pr_' + l[0]] = int(l[1])
                sortie['navire_' + l[0]] = int(l[2])
                sortie['cible_' + l[0]] = int(l[3])
        except (ValueError, IndexError):
            pass
    return sortie


class Joueurs(object):
    def __init__(self):
        self.element = None
        self.minuterie = None
        self.dernier = None
        self.panneaux = False
        events.onBattleShown(self.commencer)
        events.onBattleQuit(self.finir)

    def commencer(self, *args):
        self.finir()
        try:
            self.element = ui.createUiElement()
            # Nos panneaux lateraux sont-ils poses ? Les valeurs se rangent alors contre eux.
            self.panneaux = lire_fichier(utils.getModDir() + '/../DraftelyxNavires/Main.py') != ''
            ui.addDataComponentWithId(self.element, COMPOSANT, {'panneaux': self.panneaux})
            self.minuterie = callbacks.callback(INTERVALLE, self.relire)
        except Exception as erreur:
            noter('PR non affiches : %r' % (erreur,))

    def relire(self, *args):
        if self.element is None:
            return
        try:
            texte = lire_fichier(FICHIER)
            if texte == self.dernier:
                return
            lues = valeurs(texte)
            if lues:
                self.dernier = texte
                lues['panneaux'] = self.panneaux
                ui.updateUiElementData(self.element, lues)
        except Exception as erreur:
            noter('PR illisibles : %r' % (erreur,))

    def finir(self, *args):
        minuterie, self.minuterie = self.minuterie, None
        element, self.element = self.element, None
        self.dernier = None
        try:
            if minuterie is not None:
                callbacks.cancel(minuterie)
            if element is not None:
                ui.deleteUiElement(element)
        except Exception as erreur:
            noter('element non retire : %r' % (erreur,))


import callbacks
import events
import ui
import utils

joueurs = Joueurs()
noter('mod PR pret')
