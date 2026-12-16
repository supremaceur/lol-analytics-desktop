# DRAFTELYX - World of Warships : resultats de mes batailles, meme quittees avant la fin.
# Version 0.1.0
#
# Quand le jeu recoit les resultats d'une bataille, ce mod ecrit ceux DU JOUEUR
# dans un fichier de son propre dossier. L'application Draftelyx le relit.
#
# Rien n'est affiche, rien n'est lu pendant la bataille, rien n'est envoye.
# Aucune donnee des autres joueurs : ni liste, ni echanges, ni auteur du coup fatal.
# Interface officielle des mods (wgmods/Mods-API-Documentation), Python 2.7.

API_VERSION = 'API_v1.0'
MOD_NAME = 'DraftelyxResultats'

VERSION = '0.1.0'
EXCLUS = ('killer', 'clan', 'db_id', 'realm', 'interactions', 'name')


def nombres(valeur, profondeur):
    """Ne garde que des nombres, ranges comme a l'origine ; None pour le reste."""
    if isinstance(valeur, (int, long, float)):
        return valeur
    if profondeur <= 0:
        return None
    if isinstance(valeur, dict):
        garde = {}
        for cle in valeur:
            nom = str(cle)
            if any([mot in nom for mot in EXCLUS]):
                continue
            lu = nombres(valeur[cle], profondeur - 1)
            if lu is not None:
                garde[nom] = lu
        return garde
    if isinstance(valeur, (list, tuple)):
        return [nombres(v, profondeur - 1) for v in valeur]
    return None


def chiffres_du_joueur(moi):
    """Ses nombres. Le jeu met None pour une arme que le navire n'a pas : c'est zero."""
    garde = nombres(moi, 1)
    for cle in moi:
        if moi[cle] is None and not any([mot in str(cle) for mot in EXCLUS]):
            garde[str(cle)] = 0
    return garde


def secondes(instant):
    """Debut de la bataille, en secondes ; None si le jeu le donne autrement."""
    if isinstance(instant, (int, long, float)) and instant > 1000000000:
        return int(instant)
    return None


def noter(message):
    try:
        utils.logInfo('[Draftelyx] ' + message)
    except Exception:
        pass


def resultats_recus(resultats, *autres):
    try:
        moi = resultats['me']
        commun = nombres(resultats['common'], 1)
        navire = int(moi['vehicle_type_id'])
        # Sans strftime : il importe un module en cachette, ce que le jeu peut refuser.
        m = utils.timeNowUTC()
        instant = (m.year, m.month, m.day, m.hour, m.minute, m.second)
        debut = secondes(commun.get('start_dt'))
        # Le meme navire ne peut pas etre dans deux batailles a la fois : recevoir
        # deux fois les memes resultats reecrit le meme fichier.
        cle = str(debut) if debut else '%04d%02d%02d%02d%02d%02d' % instant
        prive = None
        try:
            prive = nombres(resultats['privateData'], 3)
        except Exception:
            pass
        texte = utils.jsonEncode({
            'version': VERSION,
            'recu': '%04d-%02d-%02dT%02d:%02d:%02dZ' % instant,
            'joueur': moi.get('name'),
            'moi': chiffres_du_joueur(moi),
            'commun': commun,
            'prive': prive,
        })
        fichier = open(utils.getModDir() + '/resultats-' + cle + '-' + str(navire) + '.json', 'w')
        try:
            fichier.write(texte)
        finally:
            fichier.close()
        noter('resultats ecrits')
    except Exception as erreur:
        noter('resultats non ecrits : ' + str(erreur))


events.onBattleStatsReceived(resultats_recus)
noter('mod ' + VERSION + ' pret')
