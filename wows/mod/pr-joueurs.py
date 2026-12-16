# DRAFTELYX - World of Warships : PR des joueurs de la bataille.
# Version 0.3.0
#
# Complete pr-joueurs.unbound. Au debut de la bataille, ce mod ecrit dans son
# dossier la liste des joueurs (pseudo, navire, camp), effacee a la fin.
# L'application Draftelyx la lit si le jeu n'a pas ecrit la sienne (replay
# regarde, enregistrement coupe), demande les statistiques PUBLIQUES au site,
# puis ecrit le resultat dans RESULTAT, a cote de ce programme : le jeu ne voit
# aucun fichier hors de son dossier (releve du 16 decembre 2026). Ce mod le relit et le donne a
# l'affichage : ni position, ni etat, ni conseil de tir. Rien n'est envoye d'ici. Interface officielle des mods
# (wgmods/Mods-API-Documentation), Python 2.7.

API_VERSION = 'API_v1.0'
MOD_NAME = 'DraftelyxPR'

RESULTAT = 'pr-bataille.txt'
COMPOSANT = 'draftelyxPR'
# constants : SELF 0, ALLY 1, ENEMY 2.
RELATION_ENNEMI = 2
INTERVALLE = 2.0
LISTE = 'joueurs.txt'
# Passages sans reponse avant de le dire a l'ecran.
PATIENCE = 12
ECHECS = {
    'session': 'Draftelyx PR : connectez-vous dans l\'application Draftelyx',
    'site': 'Draftelyx PR : le site ne repond pas',
    'vide': 'Draftelyx PR : aucun joueur a chercher dans cette bataille',
}
ATTENTE = 'Draftelyx PR : en attente'
MUETTE = 'Draftelyx PR : rien recu, ouvrez l\'application Draftelyx'
REFUSEE = 'Draftelyx PR : lecture refusee par le jeu'


def noter(message):
    try:
        utils.logInfo('[Draftelyx] ' + message)
    except Exception:
        pass


def lire_fichier(chemin):
    fichier = open(chemin, 'r')
    # Le jeu ne rend rien, sans erreur, pour un fichier absent.
    if fichier is None:
        return ''
    try:
        return fichier.read()
    finally:
        fichier.close()


def valeurs(texte):
    """
    "allies;1432", "ennemis;1510", puis "pseudo;PR;PR sur ce navire;rang de cible".
    -1 : inconnu ; la derniere ligne est "fin". Vide tant qu'elle manque.
    """
    lignes = [l.strip().split(';') for l in texte.split('\n') if l.strip()]
    if not lignes or lignes[-1] != ['fin']:
        return {}
    sortie = {}
    for l in lignes[:-1]:
        try:
            if l[0] == 'echec':
                return {'etat': ECHECS.get(l[1], ECHECS['site']), 'souci': True}
            if len(l) == 2:
                sortie['equipe_' + l[0]] = int(l[1])
            else:
                sortie['pr_' + l[0]] = int(l[1])
                sortie['navire_' + l[0]] = int(l[2])
                sortie['cible_' + l[0]] = int(l[3])
        except Exception:
            pass
    if sortie:
        moyennes = [sortie.get('equipe_' + n, -1) for n in ('allies', 'ennemis')]
        sortie['etat'] = 'Draftelyx PR : allies %s / ennemis %s' % tuple([m < 0 and '-' or str(m) for m in moyennes])
        sortie['souci'] = False
    return sortie


def liste_des_joueurs():
    # Une ligne par joueur, "pseudo;navire;1 si ennemi", puis "fin". Vide tant que rien n'est lisible.
    CC = constants.UiComponents
    lignes = []
    for entite in dataHub.getEntityCollections('avatar'):
        try:
            avatar = entite[CC.avatar]
            if avatar.isBot:
                continue
            relation = entite[CC.relation].value
            nom = avatar.pureName or avatar.name
            lignes.append('%s;%d;%d' % (str(nom), int(avatar.ship.ref.ship.id), relation >= RELATION_ENNEMI and 1 or 0))
        except Exception as erreur:
            noter('joueur illisible : %r' % (erreur,))
    return lignes and '\n'.join(sorted(lignes) + ['fin', '']) or ''


class Joueurs(object):
    def __init__(self):
        self.element = None
        self.minuterie = None
        self.dernier = None
        self.passages = 0
        self.raison = None
        self.liste = ''
        events.onBattleShown(self.commencer)
        events.onBattleQuit(self.finir)

    def commencer(self, *args):
        self.finir()
        try:
            self.element = ui.createUiElement()
            ui.addDataComponentWithId(self.element, COMPOSANT, {'etat': ATTENTE, 'souci': False})
            self.minuterie = callbacks.callback(INTERVALLE, self.relire)
        except Exception as erreur:
            noter('PR non affiches : %r' % (erreur,))

    def deposer(self):
        """La liste des joueurs, pour l'application ; completee si des joueurs arrivent."""
        try:
            texte = liste_des_joueurs()
            if len(texte) > len(self.liste):
                fichier = open(utils.getModDir() + '/' + LISTE, 'w')
                try:
                    fichier.write(texte)
                finally:
                    fichier.close()
                self.liste = texte
        except Exception as erreur:
            noter('liste des joueurs non ecrite : %r' % (erreur,))

    def dire(self, message):
        ui.updateUiElementData(self.element, {'etat': message, 'souci': True})

    def relire(self, *args):
        if self.element is None:
            return
        self.passages += 1
        if self.passages <= PATIENCE:
            self.deposer()
        try:
            try:
                texte = lire_fichier(utils.getModDir() + '/' + RESULTAT)
            except Exception as erreur:
                if self.raison != repr(erreur):
                    self.raison = repr(erreur)
                    noter('lecture refusee : ' + self.raison)
                    self.dire(REFUSEE)
                return
            if self.dernier is None and self.passages == PATIENCE:
                noter('aucun PR recu apres %d passages' % self.passages)
                self.dire(MUETTE)
            if texte == self.dernier:
                return
            lues = valeurs(texte)
            if lues:
                self.dernier = texte
                ui.updateUiElementData(self.element, lues)
                noter('PR transmis a l\'affichage au passage %d : %d valeurs' % (self.passages, len(lues)))
        except Exception as erreur:
            noter('PR illisibles : %r' % (erreur,))

    def finir(self, *args):
        minuterie, self.minuterie = self.minuterie, None
        element, self.element = self.element, None
        self.dernier = None
        self.passages = 0
        self.raison = None
        if self.liste:
            self.liste = ''
            try:
                # Effacer n'est pas permis ici : la liste est videe.
                open(utils.getModDir() + '/' + LISTE, 'w').close()
            except Exception as erreur:
                noter('liste des joueurs non videe : %r' % (erreur,))
        try:
            if minuterie is not None:
                callbacks.cancel(minuterie)
            if element is not None:
                ui.deleteUiElement(element)
        except Exception as erreur:
            noter('element non retire : %r' % (erreur,))


# Le jeu fournit events, ui, utils... : les importer est refuse.
joueurs = Joueurs()
noter('mod PR pret')
