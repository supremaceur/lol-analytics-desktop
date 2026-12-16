# DRAFTELYX - World of Warships : portees du sonar et du radar de chaque navire.
# Version 0.1.0
#
# Complete panneaux-navires.unbound : au debut de la bataille, relit dans les
# fiches de navire du jeu (celles de son infobulle) la portee du sonar et du
# radar, et la donne a l'affichage. Ni position, ni etat, ni usage : seulement
# ce que le type de navire peut embarquer.
#
# Rien n'est ecrit ni envoye. Interface officielle des mods
# (wgmods/Mods-API-Documentation), Python 2.7.

API_VERSION = 'API_v1.0'
MOD_NAME = 'DraftelyxNavires'

COMPOSANT = 'draftelyxNavires'
RECHERCHES = (('SONARSEARCH', 'sonar'), ('RLSSEARCH', 'radar'))
PORTEE = 'distShip'


def noter(message):
    try:
        utils.logInfo('[Draftelyx] ' + message)
    except Exception:
        pass


def a_plat(liste):
    """Consommables d'un navire : au choix, ils sont ranges par groupes."""
    sortie = []
    for element in liste or []:
        if isinstance(element, (list, tuple)):
            sortie.extend(a_plat(element))
        elif element is not None:
            sortie.append(element)
    return sortie


def portee(consommable):
    for parametre in consommable.activeAttributes.neutral:
        if parametre.paramName == PORTEE:
            return str(parametre.measuredValue)
    return None


def portees_du_navire(fiche):
    """{'sonar123': '5.0', 'radar123': '10.0'} pour le joueur 123 ; vide sans l'un ni l'autre."""
    trouvees = {}
    for consommable in a_plat(fiche.mainConsumables) + a_plat(fiche.altConsumables):
        titre = str(consommable.title).upper()
        for motif, nom in RECHERCHES:
            if motif in titre:
                lue = portee(consommable)
                if lue:
                    trouvees[nom + str(fiche.playerId)] = lue
    return trouvees


class Navires(object):
    def __init__(self):
        self.element = None
        events.onBattleShown(self.lire)
        events.onPlayersListUpdated(self.completer)
        events.onBattleQuit(self.vider)

    def lire(self, *args):
        self.vider()
        self.element = ui.createUiElement()
        ui.addDataComponentWithId(self.element, COMPOSANT, {})
        self.completer()

    def completer(self, *args):
        if self.element is None:
            return
        toutes = {}
        try:
            for entite in dataHub.getEntityCollections('shipBattleInfo'):
                try:
                    toutes.update(portees_du_navire(entite[constants.UiComponents.shipBattleInfo]))
                except Exception as erreur:
                    noter('fiche de navire illisible : %r' % (erreur,))
            if toutes:
                ui.updateUiElementData(self.element, toutes)
        except Exception as erreur:
            noter('portees illisibles : %r' % (erreur,))

    def vider(self, *args):
        element, self.element = self.element, None
        if element is None:
            return
        try:
            ui.deleteUiElement(element)
        except Exception as erreur:
            noter('element non retire : %r' % (erreur,))


import constants
import dataHub
import events
import ui
import utils

navires = Navires()
