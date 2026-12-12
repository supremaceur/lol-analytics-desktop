# -*- coding: utf-8 -*-
"""
DRAFTELYX Battle Report -- mod World of Tanks (Python 2.7, celui du client).

CE QUE FAIT CE MOD
    Apres une bataille, il demande au client le resultat de CETTE bataille
    et l'ecrit dans un fichier JSON, hors du dossier du jeu. Le compagnon
    DRAFTELYX lit ce fichier. Rien d'autre.

CE QU'IL NE FAIT PAS, ET NE DOIT JAMAIS FAIRE
    - rien pendant le combat : aucun affichage, aucune aide, aucune lecture
      -- A UNE EXCEPTION PRES, decidee par le proprietaire le 12 decembre
      2026 (version 0.3.0) : le mod ecoute le compteur des munitions du
      char DU JOUEUR, pour dire apres la bataille combien d'obus de chaque
      type il a tires. Il n'en fait RIEN pendant le combat : pas d'ecran,
      pas de son, pas de fichier, rien sur aucun autre char. Ne jamais
      elargir cette exception sans une nouvelle decision ;
    - aucun reseau, aucun port : seulement des fichiers sur le disque ;
    - aucune publicite, aucun message dans le jeu ;
    - aucun fichier dans le dossier d'installation du jeu ;
    - aucun pseudonyme ni identifiant de compte d'un autre joueur : des
      autres chars, seuls quelques chiffres servant aux sommes par equipe.

REGLE DE CONSTRUCTION
    Le mod ne doit JAMAIS gener le jeu : toute erreur est attrapee et
    notee dans le journal du client, puis oubliee.

    La logique (extraire, mettre en file, ecrire) n'importe RIEN du
    client : elle se teste hors du jeu. Seul le bas du fichier
    (« branchement au client ») touche aux modules du jeu, et ses
    imports sont faits a l'interieur des fonctions.

⚠️ NIVEAU DE PREUVE. Les noms des modules du client viennent de sources
communautaires (scripts du client 2.4.2 publies, mods publics). AUCUN n'a
ete verifie en jeu : c'est l'objet de l'essai reel. Voir, dans le depot du
site, docs/memoire/jeux/wargaming/ETUDE-PHASE-7.md.
"""

import json
import os
import time

ID_MOD = 'fr.draftelyx.battle_report'
VERSION = '0.3.0'
FORMAT = 1

# Sous le dossier des preferences du jeu (%APPDATA%\Wargaming.net\WorldOfTanks).
SOUS_DOSSIER = ('mods', 'draftelyx', 'battle-report')

FICHIERS_MAX = 200       # au-dela, les plus anciens sont retires
ATTENTE_MAX = 50         # batailles en attente de resultat
FAITS_MAX = 500          # identifiants deja ecrits, gardes en memoire
ESSAIS_MAX = 20          # demandes par bataille avant d'abandonner
DELAI_ESSAI_S = 3.0      # entre deux demandes

# Codes de reponse du client (common/AccountCommands.py, lu sur la 2.4.2).
CODE_HORS_GARAGE = -3    # RES_NON_PLAYER : demande refusee pendant une bataille

CHAMPS_COMMUNS = (
    'arenaTypeID', 'arenaCreateTime', 'duration', 'winnerTeam',
    'finishReason', 'bonusType', 'guiType',
)

# Les chiffres du char du joueur. Liste FERMEE : rien d'autre ne sort.
CHAMPS_PERSONNELS = (
    'typeCompDescr', 'team',
    'damageDealt', 'damageAssistedRadio', 'damageAssistedTrack',
    'damageAssistedStun', 'damageBlockedByArmor',
    'damageReceived', 'potentialDamageReceived',
    'spotted', 'damaged', 'kills',
    'shots', 'directHits', 'directEnemyHits', 'piercings',
    'piercingEnemyHits', 'explosionHits',
    'xp', 'originalXP', 'credits', 'originalCredits',
    'lifeTime', 'deathReason', 'mileage',
    'capturePoints', 'droppedCapturePoints', 'stunned', 'stunDuration',
)

# Ajouts de la version 0.2.0 (Phase 7 bis). Noms releves dans la
# definition des resultats du client 2.4.2 (battle_results_common.py).
# ⚠️ Declare ne veut pas dire remis au client : un champ absent reste
# None, et CHAMPS_RECUS dit ce qui est reellement arrive.
CHAMPS_ECONOMIE = (
    'autoRepairCost',
    'creditsPenalty', 'creditsContributionIn', 'creditsContributionOut',
    'appliedPremiumCreditsFactor100', 'boosterCredits', 'eventCredits',
    'piggyBank', 'freeXP', 'crystal',
)
CHAMPS_MARQUES = (
    'marksOnGun', 'damageRating', 'movingAvgDamage',
    'markOfMastery', 'prevMarkOfMastery',
)
CHAMPS_COMBAT = (
    'sniperDamageDealt', 'damageReceivedFromInvisibles',
    'directHitsReceived', 'noDamageDirectHitsReceived', 'piercingsReceived',
    'explosionHitsReceived', 'damageAssistedSmoke', 'damageAssistedInspire',
    'stunNum', 'tdamageDealt', 'tkills', 'percentFromTotalTeamDamage',
)
CHAMPS_VRAI_FAUX = ('isPremium',)
# Listes de numeros : les medailles obtenues dans la bataille, et trois
# couts que le client declare en LISTES de deux ou trois nombres
# (battle_results_common.py, relu le 12 decembre 2026) -- la 0.2.0 les
# attendait en nombres et ne les lisait donc jamais. Le sens de chaque
# element n'est pas etabli : ils sortent tels quels.
CHAMPS_LISTES = ('achievements', 'autoLoadCost', 'autoEquipCost', 'autoEquipBoostersCost')

# Version 0.2.2 (12 decembre 2026, pour le coach) : ce que le joueur a
# fait a CHAQUE char vise -- coups critiques, incendies, degats. Le client
# le range sous `details`, une entree par char vise.
# ⚠️ Rien n'identifie le char vise : ni son numero, ni son type, ni son
# joueur. Les lignes sortent triees, sans rapport avec l'ordre du client.
# ⚠️ La FORME de `details` n'a jamais ete vue en jeu (un dictionnaire dans
# les replays ; peut-etre un texte compacte ici) : la fiche dit donc aussi
# quelle forme est arrivee, et les noms des champs d'une entree.
CHAMPS_DE_CIBLE = (
    'damageDealt', 'directHits', 'piercings', 'explosionHits',
    'crits', 'fire', 'targetKills',
)
CIBLES_MAX = 64

# Version 0.3.0 : les types d'obus, tels que le client les nomme
# (common/constants.py, SHELL_TYPES, relu le 12 decembre 2026). Liste
# FERMEE : un type inconnu sort sous « AUTRE ».
GENRES_D_OBUS = (
    'ARMOR_PIERCING', 'ARMOR_PIERCING_CR', 'ARMOR_PIERCING_HE', 'ARMOR_PIERCING_FSDS',
    'HOLLOW_CHARGE', 'HIGH_EXPLOSIVE', 'SMOKE', 'FLAME',
)
GENRE_AUTRE = 'AUTRE'
OBUS_PAR_TYPE_MAX = 10000
TYPES_D_OBUS_MAX = 16
BATAILLES_COMPTEES_MAX = 20
ESSAIS_MUNITIONS_MAX = 15
DELAI_MUNITIONS_S = 1.0

# De la section du joueur (« avatar ») : rien qui concerne un tiers.
CHAMPS_DU_JOUEUR = ('fareTeamXPPosition',)
CHAMPS_DU_JOUEUR_VRAI_FAUX = ('isPrematureLeave', 'watchedBattleToTheEnd')
CHAMPS_DU_JOUEUR_LISTES = ('fairplayViolations',)

ELEMENTS_PAR_LISTE_MAX = 100
NOMS_RECUS_MAX = 800
LONGUEUR_MAX_NOM = 48

# Des AUTRES chars : de quoi faire des sommes par equipe, rien qui
# rattache un chiffre a un joueur.
CHAMPS_D_EQUIPE = ('team', 'damageDealt', 'kills', 'xp', 'deathReason')

CHARS_PAR_BATAILLE_MAX = 64
# Au-dessus d'une date en secondes (environ 1,8 milliard en 2026).
NOMBRE_MAX = 10 ** 10
LONGUEUR_MAX_TEXTE = 64


# ---------------------------------------------------------------------
# Logique pure -- aucun import du client
# ---------------------------------------------------------------------

def nombre(valeur):
    """Un entier ou un decimal fini et borne, sinon None. Un booleen n'est pas un nombre."""
    if isinstance(valeur, bool):
        return None
    if isinstance(valeur, (int, long)):
        return int(valeur) if -NOMBRE_MAX <= valeur <= NOMBRE_MAX else None
    if isinstance(valeur, float):
        if valeur != valeur or valeur in (float('inf'), float('-inf')):
            return None
        return valeur if -NOMBRE_MAX <= valeur <= NOMBRE_MAX else None
    return None


def identifiant(valeur):
    """L'identifiant d'une bataille en texte de chiffres, sinon None.

    Il depasse 2^53 : en texte, pour que JavaScript ne l'arrondisse pas.
    """
    if isinstance(valeur, bool):
        return None
    if isinstance(valeur, (int, long)):
        return str(int(valeur)) if 0 < valeur < 10 ** 30 else None
    if isinstance(valeur, basestring):
        texte = valeur.strip()
        return str(texte) if texte.isdigit() and 0 < len(texte) <= 30 and int(texte) > 0 else None
    return None


def texte_sur(valeur):
    """Un nom technique court (carte, char), sinon None."""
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


def retenir(source, champs):
    """Les seuls champs de la liste, en nombres ; None pour un champ absent."""
    return dict((champ, nombre(source.get(champ))) for champ in champs)


def vrai_faux(valeur):
    """Un booleen, sinon None : 0 et 1 ne sont pas des booleens."""
    return valeur if isinstance(valeur, bool) else None


def liste_de_nombres(valeur):
    """Une liste courte d'entiers, sinon None."""
    if not isinstance(valeur, (list, tuple)) or len(valeur) > ELEMENTS_PAR_LISTE_MAX:
        return None
    nombres = [nombre(element) for element in valeur]
    if any(element is None or isinstance(element, float) for element in nombres):
        return None
    return nombres


def noms_recus(source):
    """Les NOMS des champs presents dans une section du resultat, tries.

    Des noms seulement, jamais une valeur : ils disent ce que le client
    remet reellement, ce qu'aucune documentation ne garantit.
    """
    if not isinstance(source, dict):
        return None
    noms = []
    for cle in source.keys():
        if not isinstance(cle, basestring) or not 0 < len(cle) <= LONGUEUR_MAX_NOM:
            continue
        try:
            nom = str(cle)
        except UnicodeError:
            continue
        if nom.replace('_', '').isalnum() and not nom.isdigit():
            noms.append(nom)
    noms.sort()
    return noms[:NOMS_RECUS_MAX]


def retenir_le_char(source):
    """Tout ce qui sort du char du joueur : listes fermees, par nature de valeur."""
    char = retenir(source, CHAMPS_PERSONNELS + CHAMPS_ECONOMIE + CHAMPS_MARQUES + CHAMPS_COMBAT)
    for champ in CHAMPS_VRAI_FAUX:
        char[champ] = vrai_faux(source.get(champ))
    for champ in CHAMPS_LISTES:
        valeur = source.get(champ)
        # Un nombre seul reste accepte : rien ne garantit la forme remise.
        char[champ] = liste_de_nombres(valeur) if isinstance(valeur, (list, tuple)) else nombre(valeur)
    char['cibles'] = retenir_les_cibles(source.get('details'))
    char['formeDesCibles'] = forme_de(source.get('details'))
    return char


def forme_de(valeur):
    """La nature d'une valeur, en un mot d'une liste fermee. Jamais la valeur."""
    if valeur is None:
        return None
    if isinstance(valeur, dict):
        return 'dictionnaire'
    if isinstance(valeur, (list, tuple)):
        return 'liste'
    if isinstance(valeur, basestring):
        return 'texte'
    return 'autre'


def retenir_les_cibles(details):
    """Une ligne de CHAMPS_DE_CIBLE par char vise, sans rien qui l'identifie.

    None si la section manque ou n'a pas la forme attendue : rien n'est
    invente, et `forme_de` dira ce qui est arrive.
    """
    if not isinstance(details, dict) or len(details) > CIBLES_MAX:
        return None
    lignes = []
    for valeur in details.values():
        if not isinstance(valeur, dict):
            return None
        lignes.append(retenir(valeur, CHAMPS_DE_CIBLE))
    lignes.sort(key=lambda ligne: json.dumps(ligne, sort_keys=True))
    return lignes


def noms_d_une_cible(details):
    """Les noms des champs des entrees de `details`, reunis ; None s'il n'y en a pas."""
    if not isinstance(details, dict) or len(details) > CIBLES_MAX:
        return None
    reunis = {}
    for valeur in details.values():
        if isinstance(valeur, dict):
            reunis.update(valeur)
    return noms_recus(reunis) if reunis else None


def retenir_le_joueur(avatar):
    """Ce qui sort de la section du joueur ; None si elle manque."""
    if not isinstance(avatar, dict):
        return None
    joueur = retenir(avatar, CHAMPS_DU_JOUEUR)
    for champ in CHAMPS_DU_JOUEUR_VRAI_FAUX:
        joueur[champ] = vrai_faux(avatar.get(champ))
    for champ in CHAMPS_DU_JOUEUR_LISTES:
        joueur[champ] = liste_de_nombres(avatar.get(champ))
    return joueur


def _entrees(brut):
    """Un char peut porter une entree ou une liste d'entrees."""
    if isinstance(brut, dict):
        return [brut]
    if isinstance(brut, (list, tuple)):
        return [entree for entree in brut if isinstance(entree, dict)]
    return []


def _appeler(fonction, argument):
    """Appelle une fonction du client sans jamais laisser passer une erreur."""
    if fonction is None or argument is None:
        return None
    try:
        return fonction(argument)
    except Exception:
        return None


def extraire(resultats, id_demande=None, nommer_char=None, nommer_carte=None, maintenant=None):
    """Reduit le resultat brut d'une bataille a la fiche ecrite sur le disque.

    Rend None si la forme n'est pas celle attendue : rien n'est invente.
    """
    if not isinstance(resultats, dict):
        return None
    commun = resultats.get('common')
    personnel = resultats.get('personal')
    if not isinstance(commun, dict) or not isinstance(personnel, dict):
        return None

    id_bataille = identifiant(resultats.get('arenaUniqueID')) or identifiant(id_demande)
    if id_bataille is None:
        return None

    chars = []
    recus_du_char = None
    recus_d_une_cible = None
    for cle, valeur in personnel.items():
        if cle == 'avatar' or not isinstance(valeur, dict):
            continue
        char = retenir_le_char(valeur)
        recus_du_char = recus_du_char or noms_recus(valeur)
        recus_d_une_cible = recus_d_une_cible or noms_d_une_cible(valeur.get('details'))
        if char['typeCompDescr'] is None:
            char['typeCompDescr'] = nombre(cle) if not isinstance(cle, basestring) else (
                int(cle) if cle.isdigit() else None)
        char['nom'] = texte_sur(_appeler(nommer_char, char['typeCompDescr']))
        chars.append(char)
    if not chars:
        return None
    chars.sort(key=lambda char: char['typeCompDescr'])

    avatar = personnel.get('avatar')
    quittee = avatar.get('isPrematureLeave') if isinstance(avatar, dict) else None

    fiche_commune = retenir(commun, CHAMPS_COMMUNS)
    return {
        'format': FORMAT,
        'mod': ID_MOD,
        'version': VERSION,
        'idBataille': id_bataille,
        'ecritLe': int(maintenant if maintenant is not None else time.time()),
        'commun': fiche_commune,
        'carte': texte_sur(_appeler(nommer_carte, fiche_commune['arenaTypeID'])),
        'quittee': quittee if isinstance(quittee, bool) else None,
        'chars': chars,
        'joueur': retenir_le_joueur(avatar),
        'equipes': _extraire_equipes(resultats.get('vehicles')),
        'champsRecus': {
            'char': recus_du_char,
            'cible': recus_d_une_cible,
            'joueur': noms_recus(avatar),
            'commun': noms_recus(commun),
        },
    }


def _extraire_equipes(vehicules):
    """Les chars de la bataille, reduits a CHAMPS_D_EQUIPE. None si la section manque."""
    if not isinstance(vehicules, dict):
        return None
    if not 2 <= len(vehicules) <= CHARS_PAR_BATAILLE_MAX:
        return None
    lignes = []
    for brut in vehicules.values():
        entrees = _entrees(brut)
        if not entrees:
            return None
        for entree in entrees:
            lignes.append(retenir(entree, CHAMPS_D_EQUIPE))
    # Ordre sans rapport avec celui du client : rien ne permet de
    # retrouver quel char est a quel joueur.
    lignes.sort(key=lambda ligne: json.dumps(ligne, sort_keys=True))
    return lignes


def genre_d_obus(valeur):
    """Le type d'un obus dans la liste fermee, sinon « AUTRE »."""
    return str(valeur) if isinstance(valeur, basestring) and valeur in GENRES_D_OBUS else GENRE_AUTRE


def quantite_d_obus(valeur):
    """Un nombre d'obus plausible, sinon None."""
    valeur = nombre(valeur)
    if valeur is None or isinstance(valeur, float) or not 0 <= valeur <= OBUS_PAR_TYPE_MAX:
        return None
    return valeur


class CompteurDObus(object):
    """Compte les obus tires par type, d'apres le compteur de munitions du joueur.

    Un obus est « tire » quand la reserve d'un type BAISSE. Une reserve
    qui monte, ou qui est remise a neuf par le client (changement
    d'equipement avant le depart), ne compte rien et sert de nouveau
    point de depart. Rien n'est ecrit ni montre ici : `bilan` n'est lu
    qu'apres la bataille, quand la fiche s'ecrit.
    """

    def __init__(self, journal=None):
        self._journal = journal or (lambda message: None)
        self._batailles = {}    # identifiant -> {code: [genre, reserve, emportes, tires]}
        self._ordre = []
        self._courante = None

    def commencer(self, id_brut):
        """Une bataille commence : les evenements suivants lui appartiennent."""
        try:
            id_bataille = identifiant(id_brut)
            self._courante = id_bataille
            if id_bataille is None or id_bataille in self._batailles:
                return
            self._batailles[id_bataille] = {}
            self._ordre.append(id_bataille)
            for ancienne in self._ordre[:-BATAILLES_COMPTEES_MAX]:
                self._batailles.pop(ancienne, None)
            del self._ordre[:-BATAILLES_COMPTEES_MAX]
        except Exception:
            self._courante = None
            self._journal('obus, commencer : erreur ignoree')

    def finir(self):
        """La bataille est quittee : plus aucun evenement n'est compte."""
        self._courante = None

    def voir(self, code, quantite, genre=None):
        """La reserve d'un type d'obus vient d'etre annoncee ou de changer."""
        try:
            obus = self._batailles.get(self._courante)
            quantite = quantite_d_obus(quantite)
            if obus is None or quantite is None or isinstance(code, bool) or not isinstance(code, (int, long)):
                return
            ligne = obus.get(code)
            if ligne is None:
                if len(obus) >= TYPES_D_OBUS_MAX:
                    return
                obus[code] = [genre_d_obus(genre), quantite, quantite, 0]
                return
            if ligne[1] is not None and quantite < ligne[1]:
                ligne[3] += ligne[1] - quantite
            ligne[1] = quantite
            ligne[2] = max(ligne[2], quantite)
        except Exception:
            self._journal('obus, voir : erreur ignoree')

    def vider(self):
        """Le client remet les munitions a neuf : les reserves connues ne valent plus."""
        for ligne in (self._batailles.get(self._courante) or {}).values():
            ligne[1] = None

    def bilan(self, id_brut):
        """Par type : obus emportes et tires. None si la bataille n'a pas ete comptee."""
        try:
            obus = self._batailles.get(identifiant(id_brut))
            if not obus:
                return None
            par_genre = {}
            for genre, _, emportes, tires in obus.values():
                cumul = par_genre.setdefault(genre, [0, 0])
                cumul[0] += emportes
                cumul[1] += tires
            return [{'genre': genre, 'emportes': par_genre[genre][0], 'tires': par_genre[genre][1]}
                    for genre in sorted(par_genre)]
        except Exception:
            return None


class Collecteur(object):
    """File d'attente des batailles dont on attend le resultat.

    Une seule demande a la fois (le client rejette la seconde), seulement
    au garage, avec un nombre d'essais borne.
    """

    def __init__(self, demander, planifier, ecrire, est_au_garage, journal,
                 nommer_char=None, nommer_carte=None, horloge=time.time, obus_de=None):
        self._demander = demander
        self._planifier = planifier
        self._ecrire = ecrire
        self._est_au_garage = est_au_garage
        self._journal = journal
        self._nommer_char = nommer_char
        self._nommer_carte = nommer_carte
        self._horloge = horloge
        self._obus_de = obus_de
        self._attente = []      # identifiants, le plus ancien en tete
        self._essais = {}
        self._faits = []
        self._en_cours = None
        self._reprise_prevue = False

    # -- etat, pour les essais ----------------------------------------
    def en_attente(self):
        return list(self._attente)

    def en_cours(self):
        return self._en_cours

    # -- entrees -------------------------------------------------------
    def noter(self, id_brut):
        """Une bataille vient de finir cote serveur : son resultat est a demander."""
        try:
            id_bataille = identifiant(id_brut)
            if id_bataille is None or id_bataille in self._faits or id_bataille in self._attente:
                return
            if id_bataille == self._en_cours:
                return
            if len(self._attente) >= ATTENTE_MAX:
                oubliee = self._attente.pop(0)
                self._essais.pop(oubliee, None)
            self._attente.append(id_bataille)
            self.avancer()
        except Exception:
            self._journal('noter : erreur ignoree')

    def recevoir(self, resultats):
        """Un resultat complet arrive sans avoir ete demande par nous."""
        try:
            self._traiter(None, resultats)
        except Exception:
            self._journal('recevoir : erreur ignoree')

    def avancer(self):
        """Lance la demande suivante, si rien n'est en cours et si on est au garage."""
        try:
            if self._en_cours is not None or not self._attente:
                return
            if not self._est_au_garage():
                return
            id_bataille = self._attente.pop(0)
            self._en_cours = id_bataille
            try:
                self._demander(id_bataille, lambda code, resultats: self._reponse(id_bataille, code, resultats))
            except Exception:
                self._reponse(id_bataille, -1, None)
        except Exception:
            self._en_cours = None
            self._journal('avancer : erreur ignoree')

    # -- suites --------------------------------------------------------
    def _reponse(self, id_bataille, code, resultats):
        try:
            if self._en_cours == id_bataille:
                self._en_cours = None
            if isinstance(code, (int, long)) and code >= 0 and isinstance(resultats, dict):
                self._essais.pop(id_bataille, None)
                self._traiter(id_bataille, resultats)
                self.avancer()
                return
            if code == CODE_HORS_GARAGE:
                # Pas un echec : on redemandera au retour au garage.
                if id_bataille not in self._faits and id_bataille not in self._attente:
                    self._attente.insert(0, id_bataille)
                return
            essais = self._essais.get(id_bataille, 0) + 1
            if essais >= ESSAIS_MAX:
                self._essais.pop(id_bataille, None)
                self._journal('resultat indisponible, abandon')
            else:
                self._essais[id_bataille] = essais
                if id_bataille not in self._faits and id_bataille not in self._attente:
                    self._attente.append(id_bataille)
            self._prevoir_reprise()
        except Exception:
            self._en_cours = None
            self._journal('reponse : erreur ignoree')

    def _prevoir_reprise(self):
        if self._reprise_prevue or not self._attente:
            return
        self._reprise_prevue = True
        self._planifier(DELAI_ESSAI_S, self._reprendre)

    def _reprendre(self):
        self._reprise_prevue = False
        self.avancer()

    def _traiter(self, id_demande, resultats):
        fiche = extraire(resultats, id_demande, self._nommer_char, self._nommer_carte, self._horloge())
        if fiche is None:
            self._journal('resultat de forme inattendue, ignore')
            return
        id_bataille = fiche['idBataille']
        if id_bataille in self._attente:
            self._attente.remove(id_bataille)
        self._essais.pop(id_bataille, None)
        if id_bataille in self._faits:
            return
        # Les obus tires par type, comptes pendant CETTE bataille ; None si
        # elle n'a pas ete comptee (jeu relance entre-temps, par exemple).
        fiche['obus'] = _appeler(self._obus_de, id_bataille)
        self._ecrire(id_bataille + '.json', json.dumps(fiche, sort_keys=True))
        self._faits.append(id_bataille)
        del self._faits[:-FAITS_MAX]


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

    ⚠️ Jamais dans le dossier d'installation du jeu.
    """
    if not dossier or (dossier_du_jeu and est_dans(dossier, dossier_du_jeu)):
        return None

    def ecrire(nom, texte):
        try:
            racine, extension = os.path.splitext(nom)
            if extension != '.json' or not racine.isdigit():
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
            _borner(dossier)
            return True
        except Exception:
            if journal:
                journal('ecriture impossible')
            return False

    return ecrire


def _borner(dossier):
    """Garde les FICHIERS_MAX fiches les plus recentes."""
    fiches = []
    for nom in os.listdir(dossier):
        racine, extension = os.path.splitext(nom)
        if extension == '.json' and racine.isdigit():
            chemin = os.path.join(dossier, nom)
            fiches.append((os.path.getmtime(chemin), nom, chemin))
    fiches.sort()
    for _, _, chemin in fiches[:-FICHIERS_MAX]:
        os.remove(chemin)


# ---------------------------------------------------------------------
# Branchement au client -- tout ce qui suit n'est JAMAIS verifie hors du jeu
# ---------------------------------------------------------------------

_etat = {'collecteur': None, 'canal': False, 'canal_signale': False, 'compteur': None, 'munitions': None}


def _journal(message):
    """Une ligne dans le journal du client (python.log). Jamais de donnee de joueur."""
    try:
        print '[DRAFTELYX Battle Report] %s' % message
    except Exception:
        pass


def _dossier_de_sortie():
    import BigWorld
    lire = getattr(BigWorld, 'wg_getPreferencesFilePath', None) or getattr(BigWorld, 'getPreferencesFilePath', None)
    if lire is None:
        return None
    chemin = lire()
    if isinstance(chemin, str):
        try:
            chemin = chemin.decode('utf-8')
        except UnicodeError:
            chemin = chemin.decode('mbcs', 'replace')
    return os.path.join(os.path.dirname(chemin), *SOUS_DOSSIER)


def _est_au_garage():
    import BigWorld
    joueur = BigWorld.player()
    return joueur is not None and hasattr(joueur, 'battleResultsCache')


def _demander(id_bataille, rappel):
    import BigWorld
    BigWorld.player().battleResultsCache.get(long(id_bataille), rappel)


def _planifier(delai, fonction):
    import BigWorld
    BigWorld.callback(delai, fonction)


def _nommer_char(type_comp_descr):
    from items import vehicles
    return vehicles.getVehicleType(type_comp_descr).name


def _nommer_carte(arena_type_id):
    import ArenaType
    cache = ArenaType.g_cache
    arene = cache.get(arena_type_id) or cache.get(arena_type_id & 0xFFFF)
    return arene.geometryName if arene is not None else None


def _sur_message(*arguments):
    """Message du canal de service : on ne retient que « resultats de bataille »."""
    try:
        from chat_shared import SYS_MESSAGE_TYPE
        message = arguments[-1]
        if message.type != SYS_MESSAGE_TYPE.battleResults.index():
            return
        donnees = message.data
        if isinstance(donnees, dict) and _etat['collecteur'] is not None:
            _etat['collecteur'].noter(donnees.get('arenaUniqueID'))
    except Exception:
        _journal('message : erreur ignoree')


def _sur_resultats(est_le_char_du_joueur, resultats):
    try:
        if est_le_char_du_joueur and _etat['collecteur'] is not None:
            _etat['collecteur'].recevoir(resultats)
    except Exception:
        _journal('resultats : erreur ignoree')


def _sur_garage(*_):
    try:
        _brancher_le_canal()
        if _etat['collecteur'] is not None:
            _etat['collecteur'].avancer()
    except Exception:
        _journal('garage : erreur ignoree')


# -- munitions du joueur (version 0.3.0) --------------------------------
# Relu le 12 decembre 2026 dans les scripts publies du client
# (gui/battle_control/controllers/consumables/ammo_ctrl.py) :
#   onShellsAdded(intCD, descriptor, quantity, quantityInClip, gunSettings)
#   onShellsUpdated(intCD, quantity, quantityInClip, result)
#   onShellsCleared(snapshot)
#   getOrderedShellsLayout() -> [(intCD, descriptor, quantity, quantityInClip, gunSettings)]
# et `descriptor.kind` porte le type. ⚠️ JAMAIS verifie en jeu. Le client
# retire lui-meme les abonnes en quittant la bataille.

def _sur_obus_ajoute(code, descripteur, quantite, *_):
    try:
        if _etat['compteur'] is not None:
            _etat['compteur'].voir(code, quantite, getattr(descripteur, 'kind', None))
    except Exception:
        pass


def _sur_obus_change(code, quantite, *_):
    try:
        if _etat['compteur'] is not None:
            _etat['compteur'].voir(code, quantite)
    except Exception:
        pass


def _sur_obus_vides(*_):
    try:
        if _etat['compteur'] is not None:
            _etat['compteur'].vider()
    except Exception:
        pass


def _id_de_l_arene():
    import BigWorld
    return getattr(BigWorld.player(), 'arenaUniqueID', None)


def _brancher_les_munitions(essai=0):
    """S'abonne au compteur de munitions du joueur ; retente tant qu'il n'existe pas."""
    try:
        from helpers import dependency
        from skeletons.gui.battle_session import IBattleSessionProvider
        munitions = dependency.instance(IBattleSessionProvider).shared.ammo
        if munitions is None:
            if essai < ESSAIS_MUNITIONS_MAX:
                _planifier(DELAI_MUNITIONS_S, lambda: _brancher_les_munitions(essai + 1))
            return
        if _etat['munitions'] is munitions:
            return
        _etat['munitions'] = munitions
        munitions.onShellsAdded += _sur_obus_ajoute
        munitions.onShellsUpdated += _sur_obus_change
        munitions.onShellsCleared += _sur_obus_vides
        for ligne in munitions.getOrderedShellsLayout():
            _sur_obus_ajoute(ligne[0], ligne[1], ligne[2])
    except Exception:
        _journal('munitions : branchement impossible, types d obus inconnus')


def _sur_bataille(*_):
    """Le joueur entre en bataille : on compte ses obus, et rien d'autre."""
    try:
        if _etat['compteur'] is None:
            return
        _etat['compteur'].commencer(_id_de_l_arene())
        _brancher_les_munitions()
    except Exception:
        _journal('bataille : erreur ignoree')


def _sur_fin_de_bataille(*_):
    try:
        _etat['munitions'] = None
        if _etat['compteur'] is not None:
            _etat['compteur'].finir()
    except Exception:
        pass


def _canal():
    """L'evenement « message de service recu » du client.

    Relu dans les scripts du client 2.4.2 (ServiceChannelManager.py) :
    c'est `g_messengerEvents.serviceChannel.onChatMessageReceived` qui est
    emis, avec (numero, message). La version 0.1.0 visait un autre objet,
    qui n'a pas cet evenement : elle ne recevait aucun message (essai reel
    du 11 decembre 2026).
    """
    from messenger.proto.events import g_messengerEvents
    return g_messengerEvents.serviceChannel.onChatMessageReceived


def _brancher_le_canal():
    """S'abonne au canal de service. Retente au garage si le client n'etait pas pret."""
    if _etat['canal']:
        return
    try:
        evenement = _canal()
        evenement += _sur_message
        _etat['canal'] = True
        _journal('canal des messages branche')
    except Exception:
        if not _etat['canal_signale']:
            _etat['canal_signale'] = True
            _journal('canal des messages indisponible : nouvel essai au garage')


def init():
    """Appelee par le client au chargement du mod."""
    try:
        dossier = _dossier_de_sortie()
        ecrire = creer_ecrivain(dossier, os.getcwd(), _journal)
        if ecrire is None:
            _journal('dossier de sortie refuse, mod inactif')
            return
        _etat['compteur'] = CompteurDObus(_journal)
        _etat['collecteur'] = Collecteur(
            _demander, _planifier, ecrire, _est_au_garage, _journal, _nommer_char, _nommer_carte,
            obus_de=_etat['compteur'].bilan)
        from PlayerEvents import g_playerEvents
        g_playerEvents.onBattleResultsReceived += _sur_resultats
        g_playerEvents.onAccountBecomePlayer += _sur_garage
        try:
            # A part : si ces evenements manquent, le bilan de bataille
            # continue de s'ecrire, sans les types d'obus.
            g_playerEvents.onAvatarReady += _sur_bataille
            g_playerEvents.onAvatarBecomeNonPlayer += _sur_fin_de_bataille
        except Exception:
            _journal('evenements de bataille indisponibles : types d obus inconnus')
        _brancher_le_canal()
        _journal('charge, version %s' % VERSION)
    except Exception:
        _etat['collecteur'] = None
        _etat['compteur'] = None
        _journal('chargement impossible, mod inactif')


def fini():
    """Appelee par le client a la fermeture."""
    try:
        from PlayerEvents import g_playerEvents
        g_playerEvents.onBattleResultsReceived -= _sur_resultats
        g_playerEvents.onAccountBecomePlayer -= _sur_garage
        if _etat['canal']:
            evenement = _canal()
            evenement -= _sur_message
            _etat['canal'] = False
    except Exception:
        pass
    try:
        from PlayerEvents import g_playerEvents
        g_playerEvents.onAvatarReady -= _sur_bataille
        g_playerEvents.onAvatarBecomeNonPlayer -= _sur_fin_de_bataille
    except Exception:
        pass
    _etat['canal_signale'] = False
    _etat['collecteur'] = None
    _etat['compteur'] = None
    _etat['munitions'] = None
