# DRAFTELYX - World of Warships : recap des degats de la bataille, par navire.
# Version 0.1.0
#
# Complete recap-degats.unbound. Pendant la bataille, le jeu annonce chaque
# degat avec le navire touche et le navire auteur : ce mod additionne ceux que
# le joueur inflige (par navire touche) et ceux qu'il encaisse (par navire
# auteur), et donne les deux listes a l'affichage.
#
# Deux annonces du jeu sont ecoutees :
#   - onReceiveDamagesOnShip : tous les degats sur un navire (incendies et
#     voies d'eau compris), avec leur auteur. C'est la source retenue ;
#   - onReceiveShellInfo : obus et torpilles seulement. Sert de secours tant
#     que la premiere n'a rien donne, et l'affichage le dit.
#
# Rien n'est ecrit ni envoye ; ni position, ni conseil. Les comptes sont
# oublies a la sortie de la bataille. Interface officielle des mods
# (wgmods/Mods-API-Documentation), Python 2.7.

API_VERSION = 'API_v1.0'
MOD_NAME = 'DraftelyxDegats'

COMPOSANT = 'draftelyxDegats'
LIGNES = 8
INTERVALLE = 0.5
# Annonces brutes recopiees dans le journal du jeu, pour un diagnostic.
EXEMPLES = 3
INCONNU = '?'

ATTENTE = ''
SANS_NAVIRE = 'navire du joueur introuvable'
SANS_ANNONCE = 'le jeu ne donne pas les degats a ce mod'


def noter(message):
    try:
        utils.logInfo('[Draftelyx] ' + message)
    except Exception:
        pass


def champ(objet, *noms):
    """Premier champ connu : le jeu rend tantot un dictionnaire, tantot un objet."""
    for nom in noms:
        try:
            if isinstance(objet, dict):
                if objet.get(nom) is not None:
                    return objet[nom]
            else:
                valeur = getattr(objet, nom, None)
                if valeur is not None:
                    return valeur
        except Exception:
            pass
    return None


def entier(valeur):
    try:
        return int(valeur)
    except Exception:
        return None


def milliers(n):
    texte = str(int(round(n)))
    morceaux = []
    while len(texte) > 3:
        morceaux.insert(0, texte[-3:])
        texte = texte[:-3]
    return ' '.join([texte] + morceaux)


def en_texte(valeur):
    """Les noms du jeu peuvent porter des accents : ils restent tels quels."""
    if valeur is None:
        return ''
    try:
        if isinstance(valeur, basestring):
            return valeur
        return str(valeur)
    except Exception:
        return ''


AUTEURS = ('vehicleID', 'vehicleId', 'shooterID', 'shooterId', 'attackerID', 'attackerId')


def parts(degats):
    """[(navire auteur, degats)] d'une annonce, quelle que soit sa forme."""
    if degats is None:
        return []
    if isinstance(degats, dict):
        if champ(degats, 'damage') is not None:
            degats = [degats]
        else:
            degats = degats.items()
    sortie = []
    try:
        for part in degats:
            if isinstance(part, (list, tuple)):
                if len(part) < 2:
                    continue
                auteur, valeur = part[0], part[1]
            else:
                auteur, valeur = champ(part, *AUTEURS), champ(part, 'damage')
            try:
                valeur = float(valeur)
            except Exception:
                continue
            sortie.append((entier(auteur), valeur))
    except Exception:
        pass
    return sortie


def lire_noms():
    """{navire en bataille: (nom du navire, pseudo)}, par le numero du joueur puis par son pseudo."""
    CC = constants.UiComponents
    avatars = []
    try:
        for entite in dataHub.getEntityCollections('avatar'):
            try:
                avatar = entite[CC.avatar]
                fiche = avatar.ship.ref.ship
                navire = champ(fiche, 'nameUpper', 'name')
                avatars.append((entier(champ(avatar, 'id')), en_texte(champ(avatar, 'pureName', 'name')), en_texte(avatar.name), en_texte(navire)))
            except Exception:
                pass
    except Exception as erreur:
        noter('degats : joueurs illisibles : %r' % (erreur,))
    par_numero = dict([(a[0], a) for a in avatars if a[0] is not None])
    par_pseudo = dict([(a[1], a) for a in avatars if a[1]])
    noms = {}
    try:
        infos = battle.getPlayersInfo() or {}
    except Exception as erreur:
        noter('degats : liste des joueurs illisible : %r' % (erreur,))
        infos = {}
    for numero, info in infos.items():
        navire = entier(champ(info, 'shipId', 'shipID', 'vehicleId', 'vehicleID'))
        if navire is None:
            continue
        pseudo = en_texte(champ(info, 'name', 'realName'))
        avatar = par_numero.get(entier(champ(info, 'id'))) or par_numero.get(entier(numero)) or par_pseudo.get(pseudo)
        noms[navire] = (avatar and avatar[3] or INCONNU, avatar and avatar[2] or pseudo)
    return noms


class Degats(object):
    def __init__(self):
        self.element = None
        self.minuterie = None
        self.manques = []
        self.oublier()
        self.abonner('onBattleShown', self.commencer)
        self.abonner('onBattleQuit', self.finir)
        self.abonner('onReceiveDamagesOnShip', self.sur_navire)
        self.abonner('onReceiveShellInfo', self.tir)

    def abonner(self, nom, suite):
        try:
            getattr(events, nom)(suite)
        except Exception as erreur:
            self.manques.append(nom)
            noter('degats : annonce %s refusee : %r' % (nom, erreur))

    def oublier(self):
        # [infliges, encaisses], {navire: degats} : annonce complete, puis secours.
        self.complets = [{}, {}]
        self.secours = [{}, {}]
        self.annonces = [0, 0]
        self.moi = None
        self.noms = {}
        self.sans_nom = set()
        self.change = True
        self.cherches = 0

    def commencer(self, *args):
        self.finir()
        try:
            self.element = ui.createUiElement()
            ui.addDataComponentWithId(self.element, COMPOSANT, self.valeurs())
            self.change = False
            self.minuterie = callbacks.callback(INTERVALLE, self.publier)
        except Exception as erreur:
            noter('degats non affiches : %r' % (erreur,))

    def mon_navire(self):
        if self.moi is None and self.cherches < 20:
            self.cherches += 1
            try:
                info = battle.getSelfPlayerInfo()
                self.moi = entier(champ(info, 'shipId', 'shipID', 'vehicleId', 'vehicleID'))
                if self.moi is None and self.cherches == 1:
                    noter('degats : navire du joueur introuvable dans %r' % (isinstance(info, dict) and sorted(info.keys()) or info,))
            except Exception as erreur:
                if self.cherches == 1:
                    noter('degats : joueur illisible : %r' % (erreur,))
        return self.moi

    def compter(self, comptes, victime, auteur, valeur):
        moi = self.mon_navire()
        if moi is None or valeur <= 0 or victime == auteur:
            return
        if auteur == moi and victime is not None:
            comptes[0][victime] = comptes[0].get(victime, 0.0) + valeur
        elif victime == moi:
            comptes[1][auteur] = comptes[1].get(auteur, 0.0) + valeur
        else:
            return
        self.change = True

    def sur_navire(self, victime=None, degats=None, *args, **kwargs):
        if self.element is None:
            return
        try:
            # Le jeu peut aussi nommer ses valeurs.
            if victime is None:
                victime = kwargs.get('victimId', kwargs.get('victimID'))
            if degats is None:
                degats = kwargs.get('damages')
            self.annonces[0] += 1
            if self.annonces[0] <= EXEMPLES:
                noter(('degats sur navire : %r %r' % (victime, degats))[:300])
            for auteur, valeur in parts(degats):
                self.compter(self.complets, entier(victime), auteur, valeur)
        except Exception as erreur:
            noter('degats illisibles : %r' % (erreur,))

    def tir(self, *args, **kwargs):
        if self.element is None:
            return
        try:
            self.annonces[1] += 1
            if self.annonces[1] <= EXEMPLES:
                noter(('tir : %r' % (args[:7],))[:300])
            self.compter(self.secours, entier(args[0]), entier(args[1]), float(args[6]))
        except Exception as erreur:
            noter('tir illisible : %r' % (erreur,))

    def liste(self, prefixe, comptes):
        """Les navires du plus gros au plus petit ; au-dela de LIGNES, le reste en une ligne."""
        tries = sorted(comptes.items(), key=lambda c: -c[1])
        if [navire for navire, _ in tries if navire not in self.noms and navire not in self.sans_nom]:
            self.noms = lire_noms()
            # Un navire sans nom n est cherche qu une fois.
            self.sans_nom.update([navire for navire, _ in tries if navire not in self.noms])
        lignes = [self.noms.get(navire, (INCONNU, '')) + (valeur,) for navire, valeur in tries]
        if len(lignes) > LIGNES:
            reste = lignes[LIGNES - 1:]
            lignes = lignes[:LIGNES - 1] + [('Autres (%d)' % len(reste), '', sum([l[2] for l in reste]))]
        total = sum([valeur for _, valeur in tries])
        sortie = {prefixe + 'n': len(lignes), prefixe + 't': milliers(total), prefixe + 'v': int(round(total))}
        for i, (navire, pseudo, valeur) in enumerate(lignes):
            sortie.update({'%s%ds' % (prefixe, i): navire, '%s%dj' % (prefixe, i): pseudo, '%s%dd' % (prefixe, i): milliers(valeur)})
        return sortie

    def valeurs(self):
        complets = self.complets[0] or self.complets[1]
        comptes = complets and self.complets or self.secours
        sortie = self.liste('i', comptes[0])
        sortie.update(self.liste('e', comptes[1]))
        # 1 : obus et torpilles seulement, faute de l'annonce complete.
        sortie['partiel'] = not complets and (self.secours[0] or self.secours[1]) and 1 or 0
        if len(self.manques) >= 2 and 'onReceiveDamagesOnShip' in self.manques and 'onReceiveShellInfo' in self.manques:
            sortie['etat'] = SANS_ANNONCE
        elif self.mon_navire() is None and self.cherches >= 20:
            sortie['etat'] = SANS_NAVIRE
        else:
            sortie['etat'] = ATTENTE
        return sortie

    def publier(self, *args):
        if self.element is None:
            return
        # Tant que le navire du joueur manque, on le cherche : l'etat peut changer.
        if not self.change and (self.moi is not None or self.cherches >= 20):
            return
        try:
            self.change = False
            ui.updateUiElementData(self.element, self.valeurs())
        except Exception as erreur:
            noter('degats non transmis : %r' % (erreur,))

    def finir(self, *args):
        minuterie, self.minuterie = self.minuterie, None
        element, self.element = self.element, None
        if element is not None:
            totaux = [int(sum(c.values())) for c in self.complets + self.secours]
            noter('degats : annonces %d et %d ; infliges %d, encaisses %d ; par les tirs seuls %d et %d' % tuple(self.annonces + totaux))
        self.oublier()
        try:
            if minuterie is not None:
                callbacks.cancel(minuterie)
            if element is not None:
                ui.deleteUiElement(element)
        except Exception as erreur:
            noter('element non retire : %r' % (erreur,))


# Le jeu fournit events, ui, utils, battle... : les importer est refuse.
degats = Degats()
noter('mod degats pret')
