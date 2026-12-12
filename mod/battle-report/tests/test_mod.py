# -*- coding: utf-8 -*-
"""
Essais du mod HORS DU JEU (Python 2.7, bibliotheque standard seulement).

⚠️ Ces essais prouvent la LOGIQUE du mod face a de FAUX modules du
client, ecrits d'apres des sources communautaires. Ils ne prouvent PAS
que le vrai client se comporte ainsi : seul l'essai en jeu le dira.

    C:\\dev\\outils\\python27\\python.exe -m unittest discover -s tests
"""

import json
import os
import shutil
import sys
import tempfile
import types
import unittest
import zipfile

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
sys.path.insert(0, os.path.join(RACINE, 'source'))
sys.path.insert(0, RACINE)

import mod_draftelyx_battle_report as mod  # noqa: E402
import construire  # noqa: E402

ID = 12345678901234567890


def resultat(id_bataille=ID, quittee=False):
    """Un resultat de la forme decrite pour le client 2.4.2, avec des tiers."""
    return {
        'arenaUniqueID': id_bataille,
        'common': {
            'arenaTypeID': 65547, 'arenaCreateTime': 1796937960, 'duration': 412,
            'winnerTeam': 2, 'finishReason': 1, 'bonusType': 1, 'guiType': 1,
            'accountCompDescr': 'secret',
        },
        'personal': {
            14881: {
                'typeCompDescr': 14881, 'team': 1, 'damageDealt': 0, 'damageBlockedByArmor': 1250,
                'damageAssistedRadio': 1219, 'damageAssistedTrack': 0, 'damageReceived': 2250,
                'spotted': 1, 'shots': 4, 'directHits': 1, 'piercings': 0, 'kills': 0,
                'xp': 317, 'credits': 15230, 'lifeTime': 96, 'deathReason': 0,
                'accountDBID': 504151737, 'details': {'x': 1},
            },
            'avatar': {'isPrematureLeave': quittee, 'accountDBID': 504151737},
        },
        'players': {504151737: {'name': 'MoiMeme', 'realName': 'MoiMeme'}, 999: {'name': 'UnTiers'}},
        'vehicles': {
            1001: [{'team': 1, 'damageDealt': 0, 'kills': 0, 'xp': 317, 'deathReason': 0,
                    'accountDBID': 504151737, 'name': 'MoiMeme'}],
            1002: [{'team': 2, 'damageDealt': 3400, 'kills': 2, 'xp': 1200, 'deathReason': -1,
                    'accountDBID': 999, 'name': 'UnTiers'}],
        },
        'avatars': {999: {'avatarKills': 2}},
    }


class Extraction(unittest.TestCase):

    def test_une_bataille_complete_donne_les_chiffres_du_joueur(self):
        fiche = mod.extraire(resultat(), maintenant=1000)
        self.assertEqual(fiche['format'], 1)
        self.assertEqual(fiche['idBataille'], '12345678901234567890')
        self.assertEqual(fiche['ecritLe'], 1000)
        self.assertEqual(fiche['commun']['duration'], 412)
        self.assertEqual(fiche['commun']['arenaCreateTime'], 1796937960)
        char = fiche['chars'][0]
        self.assertEqual(char['typeCompDescr'], 14881)
        self.assertEqual(char['damageBlockedByArmor'], 1250)
        self.assertEqual(char['credits'], 15230)
        self.assertEqual(char['lifeTime'], 96)
        self.assertEqual(fiche['quittee'], False)

    def test_un_champ_absent_reste_inconnu_et_non_zero(self):
        fiche = mod.extraire(resultat())
        self.assertIsNone(fiche['chars'][0]['damageAssistedStun'])
        self.assertIsNone(fiche['chars'][0]['mileage'])

    def test_rien_d_un_tiers_ne_sort_ni_nom_ni_compte(self):
        fiche = mod.extraire(resultat())
        # Aucune VALEUR d'un tiers, nulle part dans la fiche.
        for interdit in ('UnTiers', 'MoiMeme', '504151737', 'secret', '1002', '1001'):
            self.assertNotIn(interdit, json.dumps(fiche))
        # Hors de la liste des noms recus, pas meme le nom d'un champ ecarte.
        sans_les_noms = dict(fiche, champsRecus=None)
        for interdit in ('accountDBID', 'name', 'players', 'avatars', 'details'):
            self.assertNotIn(interdit, json.dumps(sans_les_noms))

    def test_les_equipes_ne_gardent_que_cinq_chiffres_par_char(self):
        fiche = mod.extraire(resultat())
        self.assertEqual(len(fiche['equipes']), 2)
        for ligne in fiche['equipes']:
            self.assertEqual(sorted(ligne.keys()), sorted(mod.CHAMPS_D_EQUIPE))

    def test_l_identifiant_est_un_texte_pour_ne_pas_etre_arrondi(self):
        fiche = mod.extraire(resultat())
        self.assertIsInstance(fiche['idBataille'], str)
        self.assertEqual(json.loads(json.dumps(fiche))['idBataille'], '12345678901234567890')

    def test_les_cles_en_texte_d_un_replay_sont_acceptees(self):
        brut = resultat()
        brut['personal'] = {'14881': {'team': 1, 'damageDealt': 10}, 'avatar': {}}
        fiche = mod.extraire(brut)
        self.assertEqual(fiche['chars'][0]['typeCompDescr'], 14881)
        self.assertIsNone(fiche['quittee'])

    def test_une_forme_inattendue_ne_donne_rien(self):
        self.assertIsNone(mod.extraire(None))
        self.assertIsNone(mod.extraire([]))
        self.assertIsNone(mod.extraire({'common': {}}))
        self.assertIsNone(mod.extraire({'common': {}, 'personal': {'avatar': {}}, 'arenaUniqueID': 1}))
        self.assertIsNone(mod.extraire({'common': {}, 'personal': {1: {}}}))

    def test_sans_identifiant_dans_le_resultat_celui_de_la_demande_sert(self):
        brut = resultat()
        del brut['arenaUniqueID']
        self.assertEqual(mod.extraire(brut, id_demande='77')['idBataille'], '77')

    def test_les_noms_viennent_du_client_et_une_panne_donne_inconnu(self):
        fiche = mod.extraire(resultat(), nommer_char=lambda t: 'usa:A120_T57_58',
                             nommer_carte=lambda a: '02_malinovka')
        self.assertEqual(fiche['chars'][0]['nom'], u'usa:A120_T57_58')
        self.assertEqual(fiche['carte'], u'02_malinovka')

        def panne(_):
            raise RuntimeError('client change')
        fiche = mod.extraire(resultat(), nommer_char=panne, nommer_carte=panne)
        self.assertIsNone(fiche['chars'][0]['nom'])
        self.assertIsNone(fiche['carte'])

    def test_un_nom_douteux_est_refuse(self):
        fiche = mod.extraire(resultat(), nommer_char=lambda t: '../../evil<script>')
        self.assertIsNone(fiche['chars'][0]['nom'])

    def test_les_nombres_absurdes_sont_refuses(self):
        self.assertIsNone(mod.nombre(True))
        self.assertIsNone(mod.nombre(float('nan')))
        self.assertIsNone(mod.nombre(float('inf')))
        self.assertIsNone(mod.nombre(10 ** 12))
        self.assertIsNone(mod.nombre('12'))
        self.assertEqual(mod.nombre(12L), 12)
        self.assertIsNone(mod.identifiant(0))
        self.assertIsNone(mod.identifiant('12a'))
        self.assertIsNone(mod.identifiant(True))


class Version020(unittest.TestCase):
    """Phase 7 bis : economie, marques, detail du combat, noms des champs recus."""

    def riche(self):
        brut = resultat()
        brut['personal'][14881].update({
            'originalCredits': 21000, 'autoRepairCost': 9800, 'autoLoadCost': (4200, 0), 'autoEquipCost': (0, 0, 0),
            'creditsPenalty': 0, 'isPremium': True, 'appliedPremiumCreditsFactor100': 150,
            'marksOnGun': 2, 'damageRating': 8312, 'movingAvgDamage': 2950, 'markOfMastery': 3,
            'sniperDamageDealt': 400, 'noDamageDirectHitsReceived': 5, 'piercingsReceived': 3,
            'achievements': [41, 152], 'killerID': 1002, 'xpByTmen': {7: 12},
        })
        brut['personal']['avatar'].update({
            'watchedBattleToTheEnd': False, 'fareTeamXPPosition': 4, 'fairplayViolations': (0, 0, 0),
            'clanDBID': 500010,
        })
        return brut

    def test_l_economie_les_marques_et_le_combat_sortent(self):
        char = mod.extraire(self.riche())['chars'][0]
        self.assertEqual(char['autoRepairCost'], 9800)
        # Le client declare ces couts en listes (releve du 12 decembre 2026).
        self.assertEqual(char['autoLoadCost'], [4200, 0])
        self.assertEqual(char['autoEquipCost'], [0, 0, 0])
        self.assertIsNone(char['autoEquipBoostersCost'])
        self.assertEqual(char['originalCredits'], 21000)
        self.assertIs(char['isPremium'], True)
        self.assertEqual(char['damageRating'], 8312)
        self.assertEqual(char['marksOnGun'], 2)
        self.assertEqual(char['noDamageDirectHitsReceived'], 5)
        self.assertEqual(char['achievements'], [41, 152])

    def test_un_champ_que_le_client_ne_remet_pas_reste_inconnu(self):
        char = mod.extraire(resultat())['chars'][0]
        for champ in mod.CHAMPS_ECONOMIE + mod.CHAMPS_MARQUES + mod.CHAMPS_COMBAT:
            self.assertIsNone(char[champ], champ)
        self.assertIsNone(char['isPremium'])
        self.assertIsNone(char['achievements'])

    def test_la_section_du_joueur(self):
        joueur = mod.extraire(self.riche())['joueur']
        self.assertEqual(joueur, {'fareTeamXPPosition': 4, 'isPrematureLeave': False,
                                  'watchedBattleToTheEnd': False, 'fairplayViolations': [0, 0, 0]})
        brut = resultat()
        del brut['personal']['avatar']
        self.assertIsNone(mod.extraire(brut)['joueur'])

    def test_la_liste_reste_fermee(self):
        fiche = mod.extraire(self.riche())
        attendus = set(mod.CHAMPS_PERSONNELS + mod.CHAMPS_ECONOMIE + mod.CHAMPS_MARQUES + mod.CHAMPS_COMBAT
                       + mod.CHAMPS_VRAI_FAUX + mod.CHAMPS_LISTES + ('nom', 'cibles', 'formeDesCibles'))
        self.assertEqual(set(fiche['chars'][0].keys()), attendus)
        texte = json.dumps(dict(fiche, champsRecus=None))
        for interdit in ('killerID', 'xpByTmen', 'clanDBID', '500010'):
            self.assertNotIn(interdit, texte)

    def test_les_noms_des_champs_recus_sont_des_noms_et_rien_d_autre(self):
        recus = mod.extraire(self.riche())['champsRecus']
        self.assertIn('killerID', recus['char'])
        self.assertIn('autoRepairCost', recus['char'])
        self.assertIn('clanDBID', recus['joueur'])
        self.assertIn('arenaCreateTime', recus['commun'])
        self.assertEqual(recus['char'], sorted(recus['char']))
        # `cible` reste None : ce resultat d'essai n'a pas d'entree par char vise.
        self.assertIsNone(recus['cible'])
        for noms in recus.values():
            for nom in noms or ():
                self.assertIsInstance(nom, str)
        self.assertNotIn('500010', json.dumps(recus))
        self.assertNotIn('1002', json.dumps(recus))

    def test_les_cibles_sortent_sans_rien_qui_les_identifie(self):
        brut = self.riche()
        brut['personal'][14881]['details'] = {
            (1002, 5377): {'damageDealt': 695, 'directHits': 2, 'piercings': 1, 'explosionHits': 0,
                           'crits': 4097, 'fire': 0, 'targetKills': 1, 'spotted': 1, 'deathReason': 0},
            (1003, 9217): {'damageDealt': 0, 'directHits': 3, 'piercings': 0, 'crits': 0, 'fire': 0},
        }
        fiche = mod.extraire(brut)
        char = fiche['chars'][0]
        self.assertEqual(char['formeDesCibles'], 'dictionnaire')
        self.assertEqual(len(char['cibles']), 2)
        for ligne in char['cibles']:
            self.assertEqual(sorted(ligne.keys()), sorted(mod.CHAMPS_DE_CIBLE))
        self.assertEqual(sorted(ligne['crits'] for ligne in char['cibles']), [0, 4097])
        self.assertIsNone([l for l in char['cibles'] if l['crits'] == 0][0]['explosionHits'])
        self.assertIn('spotted', fiche['champsRecus']['cible'])
        texte = json.dumps(fiche)
        for interdit in ('1003', '5377', '9217'):
            self.assertNotIn(interdit, texte)

    def test_une_forme_inattendue_des_cibles_se_dit_sans_rien_inventer(self):
        for forme, attendu in (('\x01\x02compacte', 'texte'), ([1, 2], 'liste'), (12, 'autre'), (None, None)):
            brut = resultat()
            brut['personal'][14881]['details'] = forme
            fiche = mod.extraire(brut)
            self.assertIsNone(fiche['chars'][0]['cibles'], repr(forme))
            self.assertEqual(fiche['chars'][0]['formeDesCibles'], attendu)
            self.assertIsNone(fiche['champsRecus']['cible'])
            json.dumps(fiche)
        brut = resultat()
        brut['personal'][14881]['details'] = {1: {'crits': 1}, 2: 'pas une entree'}
        self.assertIsNone(mod.extraire(brut)['chars'][0]['cibles'])
        brut['personal'][14881]['details'] = dict((i, {'crits': 0}) for i in range(mod.CIBLES_MAX + 1))
        self.assertIsNone(mod.extraire(brut)['chars'][0]['cibles'])
        brut['personal'][14881]['details'] = {}
        self.assertEqual(mod.extraire(brut)['chars'][0]['cibles'], [])

    def test_un_nom_de_champ_douteux_n_est_pas_recopie(self):
        source = {'bon_nom': 1, 14881: 2, '12': 3, 'a b': 4, '<script>': 5, 'x' * 200: 6, u'\xe9t\xe9': 7, '': 8}
        self.assertEqual(mod.noms_recus(source), ['bon_nom'])
        self.assertIsNone(mod.noms_recus([1, 2]))
        beaucoup = dict(('c%04d' % i, i) for i in range(mod.NOMS_RECUS_MAX + 50))
        self.assertEqual(len(mod.noms_recus(beaucoup)), mod.NOMS_RECUS_MAX)

    def test_les_valeurs_de_mauvaise_nature_sont_refusees(self):
        self.assertIsNone(mod.vrai_faux(1))
        self.assertIsNone(mod.vrai_faux('True'))
        self.assertIs(mod.vrai_faux(False), False)
        self.assertEqual(mod.liste_de_nombres((1, 2L)), [1, 2])
        self.assertEqual(mod.liste_de_nombres([]), [])
        for mauvaise in ('12', [1, 'a'], [1.5], [True], [[1]], range(mod.ELEMENTS_PAR_LISTE_MAX + 1), None, {1: 2}):
            self.assertIsNone(mod.liste_de_nombres(mauvaise), repr(mauvaise)[:40])

    def test_la_fiche_reste_lisible_par_l_application_deja_publiee(self):
        # Meme format, memes cles qu'en 0.1.1 : la 0.2.0 ne fait qu'en ajouter.
        fiche = mod.extraire(self.riche())
        self.assertEqual(fiche['format'], 1)
        for cle in ('mod', 'idBataille', 'commun', 'carte', 'quittee', 'chars', 'equipes'):
            self.assertIn(cle, fiche)
        self.assertTrue(len(json.dumps(fiche)) < 64 * 1024)


class FauxClient(object):
    """Ce que le Collecteur attend du client, en memoire."""

    def __init__(self, au_garage=True):
        self.au_garage = au_garage
        self.demandes = []       # (identifiant, rappel)
        self.reprises = []       # (delai, fonction)
        self.ecrits = {}
        self.lignes = []

    def collecteur(self):
        return mod.Collecteur(
            demander=lambda i, rappel: self.demandes.append((i, rappel)),
            planifier=lambda delai, fonction: self.reprises.append((delai, fonction)),
            ecrire=lambda nom, texte: self.ecrits.__setitem__(nom, texte),
            est_au_garage=lambda: self.au_garage,
            journal=self.lignes.append,
            horloge=lambda: 1000,
        )

    def repondre(self, code, resultats):
        _, rappel = self.demandes[-1]
        rappel(code, resultats)

    def laisser_passer_le_delai(self):
        _, fonction = self.reprises.pop(0)
        fonction()


class File(unittest.TestCase):

    def test_une_bataille_notee_est_demandee_puis_ecrite(self):
        client = FauxClient()
        c = client.collecteur()
        c.noter(ID)
        self.assertEqual([i for i, _ in client.demandes], ['12345678901234567890'])
        client.repondre(1, resultat())
        self.assertEqual(client.ecrits.keys(), ['12345678901234567890.json'])
        self.assertEqual(json.loads(client.ecrits.values()[0])['chars'][0]['credits'], 15230)
        self.assertEqual(c.en_attente(), [])
        self.assertIsNone(c.en_cours())

    def test_la_meme_bataille_n_est_ecrite_qu_une_fois(self):
        client = FauxClient()
        c = client.collecteur()
        c.noter(ID)
        c.noter(ID)
        client.repondre(1, resultat())
        c.noter(ID)
        c.recevoir(resultat())
        self.assertEqual(len(client.demandes), 1)
        self.assertEqual(len(client.ecrits), 1)

    def test_une_seule_demande_a_la_fois(self):
        client = FauxClient()
        c = client.collecteur()
        c.noter(1)
        c.noter(2)
        self.assertEqual([i for i, _ in client.demandes], ['1'])
        client.repondre(1, resultat(1))
        self.assertEqual([i for i, _ in client.demandes], ['1', '2'])

    def test_rien_n_est_demande_pendant_une_bataille(self):
        client = FauxClient(au_garage=False)
        c = client.collecteur()
        c.noter(ID)
        self.assertEqual(client.demandes, [])
        self.assertEqual(c.en_attente(), ['12345678901234567890'])
        client.au_garage = True
        c.avancer()
        self.assertEqual(len(client.demandes), 1)

    def test_un_refus_hors_garage_ne_compte_pas_comme_un_essai(self):
        client = FauxClient()
        c = client.collecteur()
        c.noter(ID)
        for _ in range(mod.ESSAIS_MAX + 5):
            client.repondre(mod.CODE_HORS_GARAGE, None)
            self.assertEqual(c.en_attente(), ['12345678901234567890'])
            c.avancer()
        self.assertEqual(client.reprises, [])
        client.repondre(1, resultat())
        self.assertEqual(len(client.ecrits), 1)

    def test_un_resultat_pas_encore_pret_est_redemande_apres_un_delai(self):
        client = FauxClient()
        c = client.collecteur()
        c.noter(ID)
        client.repondre(-1, None)
        self.assertEqual(len(client.demandes), 1)
        self.assertEqual([d for d, _ in client.reprises], [mod.DELAI_ESSAI_S])
        client.laisser_passer_le_delai()
        self.assertEqual(len(client.demandes), 2)
        client.repondre(2, resultat())
        self.assertEqual(len(client.ecrits), 1)

    def test_apres_trop_d_essais_la_bataille_est_abandonnee(self):
        client = FauxClient()
        c = client.collecteur()
        c.noter(ID)
        for _ in range(mod.ESSAIS_MAX):
            client.repondre(-1, None)
            if client.reprises:
                client.laisser_passer_le_delai()
        self.assertEqual(len(client.demandes), mod.ESSAIS_MAX)
        self.assertEqual(c.en_attente(), [])
        self.assertEqual(client.ecrits, {})
        self.assertIn('resultat indisponible, abandon', client.lignes)

    def test_un_resultat_recu_sans_demande_est_ecrit_et_retire_de_la_file(self):
        client = FauxClient(au_garage=False)
        c = client.collecteur()
        c.noter(ID)
        c.recevoir(resultat())
        self.assertEqual(len(client.ecrits), 1)
        self.assertEqual(c.en_attente(), [])

    def test_une_panne_du_client_ne_remonte_jamais(self):
        def casse(*_):
            raise RuntimeError('client change')
        c = mod.Collecteur(casse, casse, casse, casse, lambda _: None)
        c.noter(ID)
        c.avancer()
        c.recevoir(resultat())
        c.recevoir('n importe quoi')

    def test_une_demande_qui_leve_est_un_echec_ordinaire(self):
        client = FauxClient()

        def demander(i, rappel):
            raise TypeError('deconnecte')
        c = mod.Collecteur(demander, lambda d, f: client.reprises.append((d, f)),
                           lambda n, t: None, lambda: True, client.lignes.append)
        c.noter(ID)
        self.assertEqual(c.en_attente(), ['12345678901234567890'])
        self.assertEqual(len(client.reprises), 1)

    def test_la_file_est_bornee(self):
        client = FauxClient(au_garage=False)
        c = client.collecteur()
        for i in range(1, mod.ATTENTE_MAX + 11):
            c.noter(i)
        self.assertEqual(len(c.en_attente()), mod.ATTENTE_MAX)
        self.assertEqual(c.en_attente()[0], '11')


class Disque(unittest.TestCase):

    def setUp(self):
        self.racine = tempfile.mkdtemp(prefix='dfx-mod-')
        self.addCleanup(shutil.rmtree, self.racine, True)

    def test_la_fiche_est_ecrite_sans_fichier_provisoire_restant(self):
        dossier = os.path.join(self.racine, 'prefs', 'mods', 'draftelyx', 'battle-report')
        ecrire = mod.creer_ecrivain(dossier)
        self.assertTrue(ecrire('42.json', '{"a": 1}'))
        self.assertEqual(os.listdir(dossier), ['42.json'])
        self.assertTrue(ecrire('42.json', '{"a": 2}'))
        with open(os.path.join(dossier, '42.json')) as fichier:
            self.assertEqual(json.load(fichier), {'a': 2})

    def test_jamais_dans_le_dossier_du_jeu(self):
        jeu = os.path.join(self.racine, 'World_of_Tanks_EU')
        self.assertIsNone(mod.creer_ecrivain(os.path.join(jeu, 'mods', 'configs'), jeu))
        self.assertIsNone(mod.creer_ecrivain(jeu.upper(), jeu))
        self.assertIsNone(mod.creer_ecrivain(None, jeu))
        self.assertIsNotNone(mod.creer_ecrivain(os.path.join(self.racine, 'World_of_Tanks_EU_prefs'), jeu))

    def test_un_nom_de_fichier_douteux_est_refuse(self):
        ecrire = mod.creer_ecrivain(os.path.join(self.racine, 'sortie'))
        for nom in ('..\\evil.json', '../evil.json', 'a.json', '42.txt', '42', '.json'):
            self.assertFalse(ecrire(nom, '{}'))
        self.assertFalse(os.path.exists(os.path.join(self.racine, 'evil.json')))

    def test_les_plus_anciennes_fiches_sont_retirees_et_rien_d_autre(self):
        dossier = os.path.join(self.racine, 'sortie')
        os.makedirs(dossier)
        with open(os.path.join(dossier, 'notes.txt'), 'w') as fichier:
            fichier.write('a un autre')
        ecrire = mod.creer_ecrivain(dossier)
        for i in range(1, mod.FICHIERS_MAX + 4):
            ecrire('%d.json' % i, '{}')
            os.utime(os.path.join(dossier, '%d.json' % i), (i, i))
        noms = os.listdir(dossier)
        self.assertEqual(len([n for n in noms if n.endswith('.json')]), mod.FICHIERS_MAX)
        self.assertNotIn('1.json', noms)
        self.assertIn('%d.json' % (mod.FICHIERS_MAX + 3), noms)
        self.assertIn('notes.txt', noms)


class Obus(unittest.TestCase):
    """Le compteur d'obus, sans le client."""

    def test_une_reserve_qui_baisse_compte_des_tirs_une_qui_monte_non(self):
        compteur = mod.CompteurDObus()
        compteur.commencer(ID)
        compteur.voir(1, 30, 'ARMOR_PIERCING')
        compteur.voir(1, 28)
        compteur.voir(1, 40)        # ravitaillement : aucun tir, nouveau depart
        compteur.voir(1, 39)
        self.assertEqual(compteur.bilan(ID), [{'genre': 'ARMOR_PIERCING', 'emportes': 40, 'tires': 3}])

    def test_une_remise_a_neuf_ne_compte_aucun_tir(self):
        compteur = mod.CompteurDObus()
        compteur.commencer(ID)
        compteur.voir(1, 30, 'ARMOR_PIERCING')
        compteur.voir(1, 29)
        compteur.vider()
        compteur.voir(1, 10)        # autre equipement choisi avant le depart
        compteur.voir(1, 9)
        self.assertEqual(compteur.bilan(ID)[0]['tires'], 2)

    def test_deux_obus_du_meme_type_s_additionnent(self):
        compteur = mod.CompteurDObus()
        compteur.commencer(ID)
        compteur.voir(1, 20, 'HIGH_EXPLOSIVE')
        compteur.voir(2, 10, 'HIGH_EXPLOSIVE')
        compteur.voir(2, 7)
        self.assertEqual(compteur.bilan(ID), [{'genre': 'HIGH_EXPLOSIVE', 'emportes': 30, 'tires': 3}])

    def test_les_valeurs_douteuses_sont_ignorees(self):
        compteur = mod.CompteurDObus()
        compteur.voir(1, 30, 'ARMOR_PIERCING')          # aucune bataille commencee
        self.assertIsNone(compteur.bilan(ID))
        compteur.commencer(ID)
        for code, quantite in ((1, -1), (1, 10 ** 6), (1, '30'), (1, 2.5), (1, True), ('1', 30), (True, 30), (None, 30)):
            compteur.voir(code, quantite, 'ARMOR_PIERCING')
        self.assertIsNone(compteur.bilan(ID))
        for code in range(mod.TYPES_D_OBUS_MAX + 5):
            compteur.voir(code, 1, 'MYSTERE')
        self.assertEqual(compteur.bilan(ID), [{'genre': 'AUTRE', 'emportes': mod.TYPES_D_OBUS_MAX, 'tires': 0}])
        self.assertIsNone(compteur.bilan('pas un identifiant'))

    def test_seules_les_dernieres_batailles_sont_gardees(self):
        compteur = mod.CompteurDObus()
        for numero in range(1, mod.BATAILLES_COMPTEES_MAX + 3):
            compteur.commencer(numero)
            compteur.voir(1, 5, 'SMOKE')
        self.assertIsNone(compteur.bilan(1))
        self.assertIsNotNone(compteur.bilan(mod.BATAILLES_COMPTEES_MAX + 2))
        compteur.finir()
        compteur.voir(1, 0)
        self.assertEqual(compteur.bilan(mod.BATAILLES_COMPTEES_MAX + 2)[0]['tires'], 0)


class Evenement(object):
    """Faux evenement du client : `+=`, `-=`, puis appel."""

    def __init__(self):
        self.abonnes = []

    def __iadd__(self, fonction):
        self.abonnes.append(fonction)
        return self

    def __isub__(self, fonction):
        if fonction in self.abonnes:
            self.abonnes.remove(fonction)
        return self

    def __call__(self, *arguments):
        for fonction in list(self.abonnes):
            fonction(*arguments)


class Branchement(unittest.TestCase):
    """Le mod face a de faux modules du client -- noms NON verifies en jeu."""

    def setUp(self):
        self.racine = tempfile.mkdtemp(prefix='dfx-mod-')
        self.addCleanup(shutil.rmtree, self.racine, True)
        self.jeu = os.path.join(self.racine, 'jeu')
        self.prefs = os.path.join(self.racine, 'appdata', 'Wargaming.net', 'WorldOfTanks')
        os.makedirs(self.jeu)
        os.makedirs(self.prefs)
        self.depart = os.getcwd()
        os.chdir(self.jeu)
        self.addCleanup(os.chdir, self.depart)

        self.cache = types.SimpleNamespace() if hasattr(types, 'SimpleNamespace') else type('C', (), {})()
        self.cache.demandes = []
        self.cache.get = lambda i, rappel: self.cache.demandes.append((i, rappel))
        self.joueur = type('Compte', (), {})()
        self.joueur.battleResultsCache = self.cache
        self.rappels = []

        bigworld = types.ModuleType('BigWorld')
        bigworld.player = lambda: self.joueur
        bigworld.callback = lambda delai, fonction: self.rappels.append(fonction)
        bigworld.wg_getPreferencesFilePath = lambda: os.path.join(self.prefs, 'preferences.xml')

        evenements = types.ModuleType('PlayerEvents')
        evenements.g_playerEvents = type('E', (), {})()
        evenements.g_playerEvents.onBattleResultsReceived = Evenement()
        evenements.g_playerEvents.onAccountBecomePlayer = Evenement()
        evenements.g_playerEvents.onAvatarReady = Evenement()
        evenements.g_playerEvents.onAvatarBecomeNonPlayer = Evenement()
        self.evenements = evenements.g_playerEvents

        # Compteur de munitions du joueur : forme relue dans ammo_ctrl.py publie.
        self.munitions = type('Ammo', (), {})()
        self.munitions.onShellsAdded = Evenement()
        self.munitions.onShellsUpdated = Evenement()
        self.munitions.onShellsCleared = Evenement()
        self.munitions.getOrderedShellsLayout = lambda: []
        self.fournisseur = type('F', (), {})()
        self.fournisseur.shared = type('S', (), {})()
        self.fournisseur.shared.ammo = self.munitions
        helpers = types.ModuleType('helpers')
        helpers.dependency = type('D', (), {})()
        helpers.dependency.instance = lambda classe: self.fournisseur
        skeletons = types.ModuleType('skeletons')
        skeletons_gui = types.ModuleType('skeletons.gui')
        session = types.ModuleType('skeletons.gui.battle_session')
        session.IBattleSessionProvider = object
        self.modules_de_bataille = {'helpers': helpers, 'skeletons': skeletons, 'skeletons.gui': skeletons_gui,
                                    'skeletons.gui.battle_session': session}

        self.canal = Evenement()
        # Forme relue dans les scripts du client 2.4.2 : l'evenement est sur
        # `messenger.proto.events.g_messengerEvents.serviceChannel`, emis avec
        # (numero, message). Le gestionnaire du canal, lui, n'a PAS cet
        # evenement : c'est l'erreur de la version 0.1.0.
        messenger = types.ModuleType('messenger')
        proto = types.ModuleType('messenger.proto')
        self.evenements_du_canal = types.ModuleType('messenger.proto.events')
        self.evenements_du_canal.g_messengerEvents = type('G', (), {})()
        self.evenements_du_canal.g_messengerEvents.serviceChannel = type('S', (), {})()
        self.evenements_du_canal.g_messengerEvents.serviceChannel.onChatMessageReceived = self.canal
        gestionnaire = type('M', (), {})()
        gestionnaire.g_instance = type('I', (), {})()
        gestionnaire.g_instance.protos = type('P', (), {})()
        gestionnaire.g_instance.protos.BW = type('B', (), {})()
        gestionnaire.g_instance.protos.BW.serviceChannel = type('ServiceChannelManager', (), {})()
        messenger.MessengerEntry = gestionnaire

        chat = types.ModuleType('chat_shared')
        type_resultats = type('T', (), {'index': staticmethod(lambda: 7)})
        chat.SYS_MESSAGE_TYPE = type('Y', (), {'battleResults': type_resultats})

        items = types.ModuleType('items')
        items.vehicles = type('V', (), {})()
        items.vehicles.getVehicleType = lambda t: type('VT', (), {'name': 'usa:A120_T57_58'})()

        arenes = types.ModuleType('ArenaType')
        arenes.g_cache = {65547: type('A', (), {'geometryName': '02_malinovka'})()}

        faux = {'BigWorld': bigworld, 'PlayerEvents': evenements, 'messenger': messenger,
                'messenger.proto': proto, 'messenger.proto.events': self.evenements_du_canal,
                'chat_shared': chat, 'items': items, 'ArenaType': arenes}
        faux.update(self.modules_de_bataille)
        for nom, module in faux.items():
            sys.modules[nom] = module
            self.addCleanup(sys.modules.pop, nom, None)
        self.addCleanup(mod.fini)
        self.sortie = os.path.join(self.prefs, 'mods', 'draftelyx', 'battle-report')

    def message(self, type_de_message, donnees):
        return type('Msg', (), {'type': type_de_message, 'data': donnees})()

    def test_du_message_du_serveur_au_fichier(self):
        mod.init()
        self.canal(99, self.message(7, {'arenaUniqueID': ID, 'xp': 317}))
        self.assertEqual([i for i, _ in self.cache.demandes], [ID])
        self.cache.demandes[0][1](1, resultat())
        with open(os.path.join(self.sortie, '%d.json' % ID)) as fichier:
            fiche = json.load(fichier)
        self.assertEqual(fiche['chars'][0]['nom'], 'usa:A120_T57_58')
        self.assertEqual(fiche['carte'], '02_malinovka')
        self.assertEqual(fiche['chars'][0]['damageBlockedByArmor'], 1250)

    def test_un_autre_message_systeme_est_ignore(self):
        mod.init()
        self.canal(99, self.message(3, {'arenaUniqueID': ID}))
        self.assertEqual(self.cache.demandes, [])

    def test_bataille_quittee_le_resultat_est_demande_au_retour_au_garage(self):
        mod.init()
        compte, self.joueur = self.joueur, type('Avatar', (), {})()   # en bataille
        self.canal(99, self.message(7, {'arenaUniqueID': ID}))
        self.assertEqual(self.cache.demandes, [])
        self.joueur = compte                                           # retour au garage
        self.evenements.onAccountBecomePlayer()
        self.assertEqual(len(self.cache.demandes), 1)

    def test_un_resultat_lu_par_le_jeu_lui_meme_est_ecrit(self):
        mod.init()
        self.evenements.onBattleResultsReceived(True, resultat())
        self.evenements.onBattleResultsReceived(False, resultat(555))
        self.assertEqual(os.listdir(self.sortie), ['%d.json' % ID])

    def test_rien_n_est_ecrit_dans_le_dossier_du_jeu(self):
        mod.init()
        self.evenements.onBattleResultsReceived(True, resultat())
        self.assertEqual(os.listdir(self.jeu), [])

    def test_si_les_preferences_sont_dans_le_jeu_le_mod_reste_inactif(self):
        sys.modules['BigWorld'].wg_getPreferencesFilePath = lambda: os.path.join(self.jeu, 'preferences.xml')
        mod.init()
        self.evenements.onBattleResultsReceived(True, resultat())
        self.assertEqual(os.listdir(self.jeu), [])
        self.assertEqual(self.evenements.onBattleResultsReceived.abonnes, [])

    def test_un_client_dont_les_modules_ont_change_ne_fait_pas_planter_le_chargement(self):
        del sys.modules['PlayerEvents']
        sys.modules['PlayerEvents'] = types.ModuleType('PlayerEvents')   # sans g_playerEvents
        mod.init()
        mod.fini()

    def test_le_canal_absent_au_chargement_est_branche_au_garage(self):
        pret = self.evenements_du_canal.g_messengerEvents
        del self.evenements_du_canal.g_messengerEvents
        mod.init()
        self.assertEqual(self.canal.abonnes, [])
        self.evenements_du_canal.g_messengerEvents = pret
        self.evenements.onAccountBecomePlayer()
        self.evenements.onAccountBecomePlayer()
        self.assertEqual(len(self.canal.abonnes), 1)

    def test_essai_reel_du_11_decembre_la_bataille_quittee_puis_une_autre(self):
        # Bataille 1 quittee, bataille 2 jouee aussitot : au retour au garage,
        # le serveur remet l'annonce de la bataille 1, finie entre-temps.
        mod.init()
        self.assertEqual(len(self.canal.abonnes), 1)
        compte, self.joueur = self.joueur, type('Avatar', (), {})()
        self.joueur = compte
        self.evenements.onAccountBecomePlayer()
        self.canal(41, self.message(7, {'arenaUniqueID': 111}))
        self.canal(42, self.message(7, {'arenaUniqueID': 222}))
        self.assertEqual([i for i, _ in self.cache.demandes], [111])
        self.cache.demandes[0][1](1, resultat(111, quittee=True))
        self.assertEqual([i for i, _ in self.cache.demandes], [111, 222])
        self.cache.demandes[1][1](1, resultat(222))
        self.assertEqual(sorted(os.listdir(self.sortie)), ['111.json', '222.json'])
        with open(os.path.join(self.sortie, '111.json')) as fichier:
            self.assertEqual(json.load(fichier)['quittee'], True)

    def obus(self, genre):
        return type('Obus', (), {'kind': genre})()

    def entrer_en_bataille(self, id_bataille=ID):
        self.compte, self.joueur = self.joueur, type('Avatar', (), {'arenaUniqueID': id_bataille})()
        self.evenements.onAvatarReady()

    def test_les_obus_tires_par_type_sortent_avec_la_fiche(self):
        mod.init()
        self.munitions.getOrderedShellsLayout = lambda: [(1, self.obus('ARMOR_PIERCING'), 30, 1, None)]
        self.entrer_en_bataille()
        self.munitions.onShellsAdded(2, self.obus('HOLLOW_CHARGE'), 12, 0, None)
        self.munitions.onShellsAdded(3, self.obus('HIGH_EXPLOSIVE'), 8, 0, None)
        self.munitions.onShellsAdded(4, self.obus('MYSTERE'), 2, 0, None)
        for reste in (29, 28, 27, 27, 26):
            self.munitions.onShellsUpdated(1, reste, 1, 0)
        self.munitions.onShellsUpdated(2, 11, 1, 0)
        self.munitions.onShellsUpdated(9, 5, 1, 0)      # type jamais annonce : compte a part, sans tir
        self.assertEqual(os.path.isdir(self.sortie) and os.listdir(self.sortie) or [], [],
                         'rien ne s ecrit pendant la bataille')
        self.evenements.onAvatarBecomeNonPlayer()
        self.munitions.onShellsUpdated(1, 0, 0, 0)      # apres la bataille : ignore
        self.joueur = self.compte
        self.evenements.onBattleResultsReceived(True, resultat())
        with open(os.path.join(self.sortie, '%d.json' % ID)) as fichier:
            fiche = json.load(fichier)
        self.assertEqual(fiche['obus'], [
            {'genre': 'ARMOR_PIERCING', 'emportes': 30, 'tires': 4},
            {'genre': 'AUTRE', 'emportes': 7, 'tires': 0},
            {'genre': 'HIGH_EXPLOSIVE', 'emportes': 8, 'tires': 0},
            {'genre': 'HOLLOW_CHARGE', 'emportes': 12, 'tires': 1},
        ])

    def test_une_bataille_non_comptee_donne_des_obus_inconnus(self):
        mod.init()
        self.evenements.onBattleResultsReceived(True, resultat())
        with open(os.path.join(self.sortie, '%d.json' % ID)) as fichier:
            self.assertIsNone(json.load(fichier)['obus'])

    def test_le_compteur_de_munitions_absent_est_attendu_puis_abandonne(self):
        mod.init()
        self.fournisseur.shared.ammo = None
        self.entrer_en_bataille()
        self.assertEqual(len(self.rappels), 1)
        self.fournisseur.shared.ammo = self.munitions
        self.rappels.pop()()
        self.assertEqual(len(self.munitions.onShellsAdded.abonnes), 1)
        self.evenements.onAvatarReady()                 # deux fois : un seul abonnement
        self.assertEqual(len(self.munitions.onShellsAdded.abonnes), 1)
        self.fournisseur.shared.ammo = None
        self.evenements.onAvatarBecomeNonPlayer()
        self.entrer_en_bataille(777)
        for _ in range(mod.ESSAIS_MUNITIONS_MAX + 5):
            if self.rappels:
                self.rappels.pop()()
        self.assertEqual(self.rappels, [])

    def test_un_client_sans_ces_modules_ecrit_quand_meme_le_bilan(self):
        for nom in self.modules_de_bataille:
            sys.modules.pop(nom, None)
        del self.evenements.onAvatarReady
        mod.init()
        self.evenements.onBattleResultsReceived(True, resultat())
        self.assertEqual(os.listdir(self.sortie), ['%d.json' % ID])

    def test_la_fermeture_retire_les_abonnements(self):
        mod.init()
        mod.fini()
        self.assertEqual(self.evenements.onAvatarReady.abonnes, [])
        self.assertEqual(self.canal.abonnes, [])
        self.assertEqual(self.evenements.onBattleResultsReceived.abonnes, [])
        self.assertEqual(self.evenements.onAccountBecomePlayer.abonnes, [])


class Paquet(unittest.TestCase):

    def setUp(self):
        self.racine = tempfile.mkdtemp(prefix='dfx-paquet-')
        self.addCleanup(shutil.rmtree, self.racine, True)

    def test_le_paquet_a_la_forme_attendue_par_le_client(self):
        chemin = construire.construire(self.racine)
        self.assertEqual(os.path.basename(chemin), 'fr.draftelyx.battle_report_%s.wotmod' % mod.VERSION)
        with zipfile.ZipFile(chemin) as archive:
            noms = archive.namelist()
            self.assertIn('meta.xml', noms)
            self.assertIn('res/scripts/client/gui/mods/mod_draftelyx_battle_report.pyc', noms)
            # Sans compression : c'est ainsi que tous les outils du jeu ecrivent un paquet.
            for element in archive.infolist():
                self.assertEqual(element.compress_type, zipfile.ZIP_STORED)
            # Aucune source lisible, aucun essai, rien d'autre.
            self.assertEqual([n for n in noms if not n.endswith('/')],
                             ['meta.xml', 'res/scripts/client/gui/mods/mod_draftelyx_battle_report.pyc'])
            compile_ = archive.read('res/scripts/client/gui/mods/mod_draftelyx_battle_report.pyc')
            self.assertEqual(compile_[:4], '\x03\xf3\r\n')   # Python 2.7
            meta = archive.read('meta.xml')
            self.assertIn('<id>fr.draftelyx.battle_report</id>', meta)
            self.assertIn('<version>%s</version>' % mod.VERSION, meta)

    def test_le_chemin_du_poste_n_est_pas_grave_dans_le_paquet(self):
        chemin = construire.construire(self.racine)
        with zipfile.ZipFile(chemin) as archive:
            compile_ = archive.read('res/scripts/client/gui/mods/mod_draftelyx_battle_report.pyc')
        self.assertNotIn('lol-analytics-desktop', compile_)
        self.assertNotIn('Users', compile_)


if __name__ == '__main__':
    unittest.main()
