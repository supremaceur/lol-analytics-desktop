# DRAFTELYX - World of Warships : degats de tous les joueurs, en fin de bataille.
# Version 0.1.0
#
# Le jeu ne donne ni a son ecran ni aux mods les degats des autres joueurs
# (releves du 23 decembre 2026). Le replay, lui, les porte : l'application
# Draftelyx le lit a la fin de la bataille et ecrit FICHIER a cote de ce
# programme, une ligne de nombres par joueur. Ce mod y choisit trois colonnes
# (degats, degats par detection, degats potentiels) et les donne au tableau
# "Score de l equipe", que l'application a complete dans `gui/unbound/markup.xml`.
#
# Les positions des colonnes changent avec la version du jeu : TABLES, ci-dessous.
# Garde-fou : rien n'est affiche tant que le fichier n'est pas celui de MA
# bataille : meme numero d'arene, ou meme instant de debut, que ceux que le jeu
# vient de me donner avec mes resultats. Un fichier d'une autre bataille ne
# montre donc rien.
#
# Rien n'est envoye d'ici, rien n'est lu pendant la bataille. Interface
# officielle des mods (wgmods/Mods-API-Documentation), Python 2.7.

API_VERSION = 'API_v1.0'
MOD_NAME = 'DraftelyxEquipes'

VERSION = '0.1.0'
FICHIER = 'degats-bataille.txt'
COMPOSANT = 'draftelyxEquipes'
INTERVALLE = 2.0
# Cinq minutes de relecture apres les resultats, puis silence.
PASSAGES_MAX = 150
# Longueur de la liste d'un joueur -> (degats, detection, potentiel obus, potentiel torpilles).
# Memes positions que le site (resultats-replay-generated.ts), jeu 15.0 a 15.11.
TABLES = {
    506: (429, 415, 419, 420),
    503: (426, 412, 416, 417),
    538: (426, 412, 416, 417),
    550: (438, 424, 428, 429),
}
JOUEURS_MAX = 64


def noter(message):
    try:
        utils.logInfo('[Draftelyx] ' + message)
    except Exception:
        pass


def court(n):
    """94 261 -> 94.3k ; 666 000 -> 666k ; 1 234 567 -> 1.23M."""
    n = int(n)
    if n < 1000:
        return str(n)
    if n < 100000:
        return '%.1fk' % (n / 1000.0)
    if n < 1000000:
        return '%dk' % int(round(n / 1000.0))
    return '%.2fM' % (n / 1000000.0)


def lire_fichier():
    fichier = open(utils.getModDir() + '/' + FICHIER, 'r')
    if fichier is None:
        return ''
    try:
        return fichier.read()
    finally:
        fichier.close()


def nombre(texte):
    """Entier positif, ou None : ni signe, ni virgule, ni vide."""
    if texte and len(texte) <= 12 and all([c in '0123456789' for c in texte]):
        return int(texte)
    return None


def entier(valeur):
    """Entier positif donne par le jeu (int, long ou flottant), ou 0."""
    if isinstance(valeur, (int, long, float)) and not isinstance(valeur, bool) and valeur > 0:
        return int(valeur)
    return 0


def joueurs_de(texte):
    """((arene, debut), [(numero de compte, degats, detection, potentiel)]), ou None si le texte n'est pas entier."""
    lignes = [l for l in texte.replace('\r', '').split('\n') if l]
    if len(lignes) < 3 or lignes[-1] != 'fin':
        return None
    entete = lignes[0].split(';')
    if len(entete) != 5 or entete[0] != 'bataille':
        return None
    taille = nombre(entete[2])
    if taille not in TABLES:
        noter('degats des equipes : liste de %s valeurs, version du jeu inconnue du mod' % entete[2])
        return None
    degats, detection, obus, torpilles = TABLES[taille]
    lus = []
    for ligne in lignes[1:-1][:JOUEURS_MAX]:
        morceaux = ligne.split(';')
        if len(morceaux) != 2:
            return None
        compte = nombre(morceaux[0])
        valeurs = morceaux[1].split(',')
        if compte is None or len(valeurs) != taille:
            return None
        # Une case vide est un texte ecarte par l'application ; autre chose qu'un nombre, un fichier abime.
        if [1 for i in (degats, detection, obus, torpilles) if valeurs[i] and nombre(valeurs[i]) is None]:
            return None
        v = lambda i: nombre(valeurs[i]) or 0
        lus.append((compte, v(degats), v(detection), v(obus) + v(torpilles)))
    return (nombre(entete[3]) or 0, nombre(entete[4]) or 0), lus


class Equipes(object):
    def __init__(self):
        self.element = None
        self.minuterie = None
        # (arene, debut) de la bataille dont le jeu vient de donner les resultats.
        self.moi = None
        self.passages = 0
        self.refuse = None
        events.onBattleStatsReceived(self.resultats_recus)
        events.onSFMEvent(self.fenetre)

    def publier(self, donnees):
        """L'ecran lit ce composant ; s'il a disparu avec la bataille, il est refait."""
        try:
            if self.element is not None:
                ui.updateUiElementData(self.element, donnees)
                return
        except Exception as erreur:
            noter('degats des equipes : composant refait (%r)' % (erreur,))
        try:
            self.element = ui.createUiElement()
            ui.addDataComponentWithId(self.element, COMPOSANT, donnees)
        except Exception as erreur:
            self.element = None
            noter('degats des equipes non publies : %r' % (erreur,))

    def arreter(self):
        minuterie, self.minuterie = self.minuterie, None
        try:
            if minuterie is not None:
                callbacks.cancel(minuterie)
        except Exception as erreur:
            noter('degats des equipes : minuterie non arretee (%r)' % (erreur,))

    def resultats_recus(self, resultats, *args):
        try:
            commun = resultats['common']
            self.moi = (entier(commun.get('arena_id')), entier(commun.get('start_dt')))
            if self.moi == (0, 0):
                raise Exception('ni arene ni debut')
        except Exception as erreur:
            self.moi = None
            noter('degats des equipes : mes resultats illisibles (%r)' % (erreur,))
            return
        # Les chiffres de la bataille precedente ne doivent pas rester sous celle-ci.
        self.publier({'pret': 0})
        self.passages = 0
        self.refuse = None
        self.arreter()
        try:
            self.minuterie = callbacks.callback(INTERVALLE, self.relire)
        except Exception as erreur:
            noter('degats des equipes : relecture non programmee (%r)' % (erreur,))
        self.relire()

    def fenetre(self, nom, *args):
        # Le composant doit exister avant que le tableau s'ouvre ; et une fenetre qui s'ouvre est une occasion de relire.
        if nom != 'window.show':
            return
        if self.element is None:
            self.publier({'pret': 0})
        if self.moi is not None and self.minuterie is not None:
            self.relire()

    def relire(self, *args):
        if self.moi is None:
            return
        self.passages += 1
        if self.passages > PASSAGES_MAX:
            self.arreter()
            noter('degats des equipes : rien recu de l\'application Draftelyx')
            return
        try:
            texte = lire_fichier()
            if not texte or texte == self.refuse:
                return
            lu = joueurs_de(texte)
            self.refuse = texte
            if not lu or not lu[1]:
                return
            bataille, lus = lu
            meme_arene = bataille[0] != 0 and bataille[0] == self.moi[0]
            meme_debut = bataille[1] != 0 and bataille[1] == self.moi[1]
            if not (meme_arene or meme_debut):
                # Fichier d'une autre bataille, ou pas encore celui-ci : on attend le suivant.
                noter('degats des equipes : fichier d\'une autre bataille (%r, attendu %r)' % (bataille, self.moi))
                return
            self.refuse = None
            donnees = {'pret': 1}
            for compte, degats, detection, potentiel in lus:
                cle = str(compte)
                donnees['d' + cle] = court(degats)
                donnees['s' + cle] = court(detection)
                donnees['p' + cle] = court(potentiel)
            self.publier(donnees)
            self.arreter()
            noter('degats des equipes : %d joueurs transmis au tableau, passage %d' % (len(lus), self.passages))
        except Exception as erreur:
            noter('degats des equipes illisibles : %r' % (erreur,))


# Le jeu fournit events, ui, utils... : les importer est refuse.
equipes = Equipes()
noter('mod degats des equipes pret')
