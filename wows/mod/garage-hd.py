# DRAFTELYX - World of Warships : Garage HD, mes chiffres sur chaque navire du port.
# Version 0.1.4
#
# L'application Draftelyx pose garage.txt avec le mod : mes cumuls en
# batailles aleatoires, navire par navire, et les valeurs attendues du PR.
# A la fin de chaque bataille aleatoire, ce mod y ajoute les resultats DU
# JOUEUR, gardes dans ajouts.txt, pour que la carte reste juste sans
# reposer le mod.
#
# Aucune donnee des autres joueurs, rien n'est envoye. Interface officielle
# des mods (wgmods/Mods-API-Documentation), Python 2.7.

API_VERSION = 'API_v1.0'
MOD_NAME = 'DraftelyxGarage'

COMPOSANT = 'draftelyxGarage'
# Le serveur date la bataille a peu pres quand elle s'affiche ici.
ECART_TYPE = 240
# Sous ce nombre de batailles sur un navire, pas de PR : comme sur le site.
BATAILLES_PR = 5
AJOUTS_MAX = 2000


def noter(message):
    try:
        utils.logInfo('[Draftelyx] ' + message)
    except Exception:
        pass


def en_secondes(m):
    return (m.toordinal() - 719163) * 86400 + m.hour * 3600 + m.minute * 60 + m.second


def milliers(n):
    texte = str(int(round(n)))
    morceaux = []
    while len(texte) > 3:
        morceaux.insert(0, texte[-3:])
        texte = texte[:-3]
    return ' '.join([texte] + morceaux)


def lignes_de(nom):
    fichier = open(utils.getModDir() + '/' + nom, 'r')
    # Le jeu ne rend rien, sans erreur, pour un fichier absent.
    if fichier is None:
        return []
    try:
        return [l.strip().split(';') for l in fichier.read().split('\n') if l.strip()]
    finally:
        fichier.close()


def lire_table():
    """(instant de la table, {numero: cumuls}) ; la premiere ligne porte l'instant."""
    instant = 0
    navires = {}
    for l in lignes_de('garage.txt'):
        try:
            if l[0] == 't':
                instant = int(l[1])
                continue
            navires[int(l[0])] = {
                'batailles': int(l[1]),
                'victoires': int(l[2]),
                'degats': float(l[3]),
                'destructions': int(l[4]),
                'record': int(l[5]),
                'attendus': (float(l[6]), float(l[7]), float(l[8])),
                'image': l[9] == '1',
            }
        except Exception:
            pass
    return instant, navires


CHAMPS = ('debut', 'navire', 'victoire', 'degats', 'destructions')


def lire_ajouts(depuis):
    ajouts = []
    for l in lignes_de('ajouts.txt'):
        try:
            a = dict(zip(CHAMPS, [int(v) for v in l[:5]]))
            if a['debut'] > depuis:
                ajouts.append(a)
        except Exception:
            pass
    return ajouts


def ecrire_ajouts(ajouts):
    fichier = open(utils.getModDir() + '/ajouts.txt', 'w')
    try:
        for a in ajouts:
            fichier.write(';'.join([str(a[c]) for c in CHAMPS]) + '\n')
    finally:
        fichier.close()


def au_dessus(reel, attendu, plancher):
    return max(0.0, (reel / attendu - plancher) / (1 - plancher))


def calculer_pr(n):
    """La formule de WoWS Numbers sur les cumuls du navire ; None sans valeur attendue."""
    degats, destructions, taux = n['attendus']
    b = n['batailles']
    if b < BATAILLES_PR or degats <= 0 or destructions <= 0 or taux <= 0:
        return None
    total = (700 * au_dessus(n['degats'], degats * b, 0.4)
             + 300 * au_dessus(float(n['destructions']), destructions * b, 0.1)
             + 150 * au_dessus(float(n['victoires']), taux * b, 0.7))
    return int(total + 0.5)


def cumuler(navires, ajouts):
    """Les cumuls de la table, plus les batailles jouees depuis."""
    total = dict([(numero, dict(n)) for numero, n in navires.items()])
    for a in ajouts:
        n = total.get(a['navire'])
        if n is None:
            n = {'batailles': 0, 'victoires': 0, 'degats': 0.0, 'destructions': 0, 'record': 0, 'attendus': (0.0, 0.0, 0.0), 'image': False}
            total[a['navire']] = n
        n['batailles'] += 1
        n['victoires'] += a['victoire']
        n['degats'] += a['degats']
        n['destructions'] += a['destructions']
        n['record'] = max(n['record'], a['degats'])
    return total


def valeurs(navires, ajouts):
    """Une poignee de cases par navire, la cle finit par son numero."""
    sortie = {}
    for numero, n in cumuler(navires, ajouts).items():
        cle = str(numero)
        if n['image']:
            sortie['i' + cle] = 1
        b = n['batailles']
        if b <= 0:
            continue
        sortie['b' + cle] = milliers(b)
        sortie['v' + cle] = '%d %%' % int(100.0 * n['victoires'] / b + 0.5)
        sortie['d' + cle] = milliers(n['degats'] / b)
        sortie['f' + cle] = '%.2f' % (float(n['destructions']) / b)
        sortie['r' + cle] = milliers(n['record'])
        pr = calculer_pr(n)
        if pr is not None:
            sortie['p' + cle] = pr
            sortie['q' + cle] = milliers(pr)
    return sortie


class Garage(object):
    def __init__(self):
        self.element = None
        self.instant, self.navires = lire_table()
        self.ajouts = lire_ajouts(self.instant)
        # Type de chaque bataille vue depuis le lancement du jeu : (instant, type).
        self.types = []
        self.type_connu = True
        self.replay = False
        events.onBattleShown(self.debut_de_bataille)
        events.onBattleStart(self.noter_le_type)
        events.onBattleQuit(self.noter_le_type)
        events.onBattleStatsReceived(self.resultats_recus)
        events.onSFMEvent(self.fenetre)

    def debut_de_bataille(self, *args):
        self.type_connu = False
        self.replay = False
        self.noter_le_type()

    def noter_le_type(self, *args):
        if self.type_connu:
            return
        try:
            infos = dataHub.getSingleEntity('battleData')[constants.UiComponents.battleInfo]
            if infos.isReplayPlaying:
                self.replay = True
            elif infos.battleType:
                self.types = self.types[-19:] + [(en_secondes(utils.timeNowUTC()), str(infos.battleType).lower())]
            else:
                return
            self.type_connu = True
        except Exception as erreur:
            noter('garage : type de bataille illisible : %r' % (erreur,))

    def type_de(self, debut):
        proches = [(abs(instant - debut), nom) for instant, nom in self.types if abs(instant - debut) <= ECART_TYPE]
        return proches and min(proches)[1] or ''

    def resultats_recus(self, resultats, *args):
        if self.replay:
            return
        try:
            moi = resultats['me']
            commun = resultats['common']
            debut = int(commun['start_dt'])
            if debut > 100000000000:
                debut //= 1000
            # Seules les batailles aleatoires comptent, comme dans la table.
            if 'random' not in self.type_de(debut) or debut <= self.instant:
                return
            gagnante = commun.get('winner_team_id')
            a = {
                'debut': debut,
                'navire': int(moi['vehicle_type_id']),
                'victoire': gagnante is not None and gagnante == moi['team_id'] and 1 or 0,
                'degats': int(moi.get('damage') or 0),
                'destructions': int(moi.get('ships_killed') or 0),
            }
            # Les memes resultats peuvent arriver deux fois.
            autres = [b for b in self.ajouts if (b['debut'], b['navire']) != (debut, a['navire'])]
            self.ajouts = sorted(autres + [a], key=lambda b: b['debut'])[-AJOUTS_MAX:]
            ecrire_ajouts(self.ajouts)
        except Exception as erreur:
            noter('garage : bataille non comptee : %r' % (erreur,))
        if self.element is not None:
            self.afficher()

    def fenetre(self, nom, donnees=None, *args):
        try:
            if not donnees or donnees.get('windowName') != 'Dock':
                return
        except Exception:
            return
        if nom == 'window.show':
            self.replay = False
            self.afficher()
        elif nom == 'window.hide':
            self.retirer()

    def afficher(self):
        self.retirer()
        try:
            self.element = ui.createUiElement()
            ui.addDataComponentWithId(self.element, COMPOSANT, valeurs(self.navires, self.ajouts))
        except Exception as erreur:
            noter('garage : chiffres non affiches : %r' % (erreur,))

    def retirer(self):
        # L'affichage d'un autre mod peut l'avoir deja efface.
        element, self.element = self.element, None
        if element is None:
            return
        try:
            ui.deleteUiElement(element)
        except Exception as erreur:
            noter('garage : element non retire : %r' % (erreur,))


# Le jeu fournit events, ui, utils... : les importer est refuse.
garage = Garage()
noter('mod garage pret : %d navire(s)' % len(garage.navires))
