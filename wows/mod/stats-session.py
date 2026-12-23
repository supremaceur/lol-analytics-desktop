# DRAFTELYX - World of Warships : mes chiffres du jour et de la session, au port.
# Version 0.1.3
#
# A la fin de chaque bataille, le jeu recoit les resultats : ce mod retient
# ceux DU JOUEUR (degats, destructions, victoire, experience) pendant trois
# jours, dans un fichier de son propre dossier, et les resume au port.
#
# Batailles aleatoires seulement dans les moyennes. Les entrainements et les
# replays regardes ne comptent pas ; les autres modes sont juste comptes.
# PR : formule de WoWS Numbers, valeurs attendues lues dans navires.txt, que
# l'application Draftelyx pose avec le mod.
#
# Aucune donnee des autres joueurs, rien n'est envoye. Interface officielle
# des mods (wgmods/Mods-API-Documentation), Python 2.7.
#
# Provisoire (0.1.3, 23 dec. 2026) : `releve-ecran-1.json` et `-2.json`, la FORME
# de ce que l'ecran des resultats du jeu a sous la main, nombres seuls, sans
# pseudonyme ni numero de compte. Sert a ecrire le mod des degats par navire ;
# a retirer ensuite.

API_VERSION = 'API_v1.0'
MOD_NAME = 'DraftelyxSession'

COMPOSANT = 'draftelyxSession'
PAUSE_SESSION = 75 * 60
GARDE = 3 * 86400
DERNIERES = 5
# Le serveur date la bataille a peu pres quand elle s'affiche ici.
ECART_TYPE = 240


def noter(message):
    try:
        utils.logInfo('[Draftelyx] ' + message)
    except Exception:
        pass


def forme(valeur, profondeur):
    """Noms des champs et nombres, AUCUN texte : un texte devient sa longueur,
    une cle faite de chiffres (numero de compte) devient #0, #1..."""
    if isinstance(valeur, bool):
        return valeur and 1 or 0
    if isinstance(valeur, (int, long, float)):
        return valeur
    if valeur is None:
        return None
    if profondeur <= 0:
        return '...'
    if isinstance(valeur, dict):
        garde = {}
        rang = 0
        for cle in valeur:
            nom = str(cle)
            if nom.lstrip('-').isdigit() or len(nom) > 40:
                nom = '#' + str(rang)
            rang += 1
            if rang > 700:
                break
            garde[nom] = forme(valeur[cle], profondeur - 1)
        return garde
    if isinstance(valeur, (list, tuple)):
        return [forme(v, profondeur - 1) for v in valeur[:700]]
    try:
        return 'texte:' + str(len(valeur))
    except Exception:
        return 'autre'


def deux_premiers(valeur):
    """Deux joueurs seulement : la liste entiere serait enorme."""
    if isinstance(valeur, dict):
        cles = list(valeur.keys())
        return {'nombre': len(cles), 'cles_chiffres': [str(c).lstrip('-').isdigit() for c in cles[:3]],
                'exemples': [forme(valeur[c], 3) for c in cles[:2]]}
    if isinstance(valeur, (list, tuple)):
        return {'nombre': len(valeur), 'exemples': [forme(v, 3) for v in valeur[:2]]}
    return forme(valeur, 2)


def lire_ecran():
    garde = {}
    for nom in ('battleResultsComponent', 'battleResults', 'battleResultsStructured'):
        try:
            entite = dataHub.getSingleEntity(nom)
        except Exception as erreur:
            garde[nom] = 'refus : ' + str(erreur)[:120]
            continue
        garde[nom] = 'entite ' + str(type(entite))[:60]
        for attribut in ('battleResultsComponent', 'battleResults', 'dataComponent'):
            chemin = nom + '.' + attribut
            try:
                composant = entite[getattr(constants.UiComponents, attribut)]
            except Exception as erreur:
                garde[chemin] = 'refus : ' + str(erreur)[:120]
                continue
            for champ in ('players', 'serverData', 'me', 'data'):
                try:
                    valeur = getattr(composant, champ)
                    if champ == 'players':
                        garde[chemin + '.players'] = deux_premiers(valeur)
                    elif champ == 'me':
                        garde[chemin + '.me'] = sorted([str(c) for c in valeur.keys()])
                    elif isinstance(valeur, dict):
                        sous = {}
                        for cle in valeur:
                            sous[str(cle)[:40]] = deux_premiers(valeur[cle])
                        garde[chemin + '.' + champ] = sous
                    else:
                        garde[chemin + '.' + champ] = forme(valeur, 2)
                except Exception as erreur:
                    garde[chemin + '.' + champ] = 'refus : ' + str(erreur)[:120]
    return garde


def ecrire_ecran(nom_fichier):
    try:
        texte = utils.jsonEncode(lire_ecran())
        fichier = open(utils.getModDir() + '/' + nom_fichier, 'w')
        try:
            fichier.write(texte)
        finally:
            fichier.close()
        noter(nom_fichier + ' ecrit')
    except Exception as erreur:
        noter(nom_fichier + ' non ecrit : %r' % (erreur,))


def en_secondes(m):
    return (m.toordinal() - 719163) * 86400 + m.hour * 3600 + m.minute * 60 + m.second


def decalage():
    """Heure du poste moins heure universelle, au quart d'heure pres."""
    ecart = en_secondes(utils.timeNow()) - en_secondes(utils.timeNowUTC())
    return int(round(ecart / 900.0)) * 900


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


def lire_navires():
    """{numero: (degats, destructions, taux de victoire, nom)} ; les trois premiers a zero s'ils sont inconnus."""
    navires = {}
    for l in lignes_de('navires.txt'):
        try:
            navires[int(l[0])] = (float(l[1]), float(l[2]), float(l[3]), l[4])
        except Exception:
            pass
    return navires


def au_dessus(reel, attendu, plancher):
    return max(0.0, (reel / attendu - plancher) / (1 - plancher))


def calculer_pr(batailles, navires):
    """La formule sur les SOMMES, comme sur le site ; None sans valeur attendue."""
    r = [0.0, 0.0, 0.0]
    a = [0.0, 0.0, 0.0]
    for b in batailles:
        attendu = navires.get(b['navire'])
        if not attendu or attendu[0] <= 0 or attendu[1] <= 0 or attendu[2] <= 0:
            continue
        r[0] += b['degats']
        r[1] += b['destructions']
        r[2] += b['issue'] == 1 and 1 or 0
        for i in range(3):
            a[i] += attendu[i]
    if a[0] <= 0:
        return None
    total = 700 * au_dessus(r[0], a[0], 0.4) + 300 * au_dessus(r[1], a[1], 0.1) + 150 * au_dessus(r[2], a[2], 0.7)
    return int(total + 0.5)


def resumer(prefixe, batailles, navires):
    """Les six cases d'une ligne : batailles, victoires, degats, destructions, experience, PR."""
    n = len(batailles)
    if n == 0:
        return dict([(prefixe + str(i), i == 0 and '0' or '-') for i in range(6)] + [(prefixe + 'pr', -1)])
    somme = lambda champ: float(sum([b[champ] for b in batailles]))
    victoires = len([b for b in batailles if b['issue'] == 1])
    pr = calculer_pr(batailles, navires)
    return {
        prefixe + '0': str(n),
        prefixe + '1': '%d %%' % int(100.0 * victoires / n + 0.5),
        prefixe + '2': milliers(somme('degats') / n),
        prefixe + '3': '%.2f' % (somme('destructions') / n),
        prefixe + '4': milliers(somme('experience') / n),
        prefixe + '5': pr is None and '-' or milliers(pr),
        prefixe + 'pr': pr is None and -1 or pr,
    }


CHAMPS = ('debut', 'navire', 'issue', 'degats', 'destructions', 'experience')


def lire_batailles():
    batailles = []
    for l in lignes_de('batailles.txt'):
        try:
            b = dict(zip(CHAMPS, [int(v) for v in l[:6]]))
            b['aleatoire'] = l[6] == 'a'
            batailles.append(b)
        except Exception:
            pass
    return batailles


def ecrire_batailles(batailles):
    fichier = open(utils.getModDir() + '/batailles.txt', 'w')
    try:
        for b in batailles:
            fichier.write(';'.join([str(b[c]) for c in CHAMPS] + [b['aleatoire'] and 'a' or 'x']) + '\n')
    finally:
        fichier.close()


def derniere_session(batailles):
    """Meme regle que le site : une pause de plus de 75 minutes entre deux debuts la coupe."""
    session = []
    for b in reversed(batailles):
        if session and session[-1]['debut'] - b['debut'] > PAUSE_SESSION:
            break
        session.append(b)
    return session


class Session(object):
    def __init__(self):
        self.element = None
        self.navires = lire_navires()
        self.batailles = lire_batailles()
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
            noter('type de bataille illisible : %r' % (erreur,))

    def type_de(self, debut):
        proches = [(abs(instant - debut), nom) for instant, nom in self.types if abs(instant - debut) <= ECART_TYPE]
        return proches and min(proches)[1] or ''

    def resultats_recus(self, resultats, *args):
        ecrire_ecran('releve-ecran-1.json')
        self.releve_a_refaire = True
        if self.replay:
            return
        try:
            moi = resultats['me']
            commun = resultats['common']
            debut = int(commun['start_dt'])
            if debut > 100000000000:
                debut //= 1000
            genre = self.type_de(debut)
            experience = int(moi.get('exp') or 0)
            # Un entrainement ne rapporte rien : le controle tient meme sans son type.
            if 'training' in genre or (not genre and experience <= 0):
                return
            gagnante = commun.get('winner_team_id')
            b = {
                'debut': debut,
                'navire': int(moi['vehicle_type_id']),
                'issue': gagnante is not None and gagnante == moi['team_id'] and 1 or (gagnante in (None, -1) and 2 or 0),
                'degats': int(moi.get('damage') or 0),
                'destructions': int(moi.get('ships_killed') or 0),
                'experience': experience,
                'aleatoire': 'random' in genre,
            }
            if not genre:
                noter('type de bataille inconnu, hors des moyennes')
            # Les memes resultats peuvent arriver deux fois.
            autres = [a for a in self.batailles if (a['debut'], a['navire']) != (debut, b['navire'])]
            limite = en_secondes(utils.timeNowUTC()) - GARDE
            self.batailles = [a for a in sorted(autres + [b], key=lambda a: a['debut']) if a['debut'] > limite]
            ecrire_batailles(self.batailles)
        except Exception as erreur:
            noter('bataille non comptee : %r' % (erreur,))
        if self.element is not None:
            self.afficher()

    def fenetre(self, nom, donnees=None, *args):
        # Second releve a la premiere fenetre qui suit : l'ecran peut se remplir apres coup.
        if getattr(self, 'releve_a_refaire', False):
            self.releve_a_refaire = False
            ecrire_ecran('releve-ecran-2.json')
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

    def valeurs(self):
        ecart = decalage()
        jour = lambda instant: (instant + ecart) // 86400
        aujourdhui = jour(en_secondes(utils.timeNowUTC()))
        aleatoires = [b for b in self.batailles if b['aleatoire']]
        sortie = resumer('j', [b for b in aleatoires if jour(b['debut']) == aujourdhui], self.navires)
        sortie.update(resumer('s', derniere_session(aleatoires), self.navires))
        autres = len([b for b in self.batailles if not b['aleatoire'] and jour(b['debut']) == aujourdhui])
        sortie['autres'] = autres
        dernieres = list(reversed(aleatoires))[:DERNIERES]
        sortie['nombre'] = len(dernieres)
        for i, b in enumerate(dernieres):
            local = (b['debut'] + ecart) % 86400
            navire = self.navires.get(b['navire'])
            pr = calculer_pr([b], self.navires)
            sortie.update({
                'b%dh' % i: '%02d:%02d' % (local // 3600, local % 3600 // 60),
                'b%dn' % i: navire and navire[3] or '?',
                'b%di' % i: b['issue'],
                'b%dd' % i: milliers(b['degats']),
                'b%df' % i: str(b['destructions']),
                'b%dx' % i: milliers(b['experience']),
                'b%dp' % i: pr is None and '-' or milliers(pr),
                'b%dpr' % i: pr is None and -1 or pr,
            })
        return sortie

    def afficher(self):
        self.retirer()
        try:
            self.element = ui.createUiElement()
            ui.addDataComponentWithId(self.element, COMPOSANT, self.valeurs())
        except Exception as erreur:
            noter('resume non affiche : %r' % (erreur,))

    def retirer(self):
        # L'affichage d'un autre mod peut l'avoir deja efface.
        element, self.element = self.element, None
        if element is None:
            return
        try:
            ui.deleteUiElement(element)
        except Exception as erreur:
            noter('element non retire : %r' % (erreur,))


# Le jeu fournit events, ui, utils... : les importer est refuse.
session = Session()
noter('mod session pret')
