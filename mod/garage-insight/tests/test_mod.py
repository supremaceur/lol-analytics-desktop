# -*- coding: utf-8 -*-
"""
Essais du mod HORS DU JEU (Python 2.7, bibliotheque standard seulement).

⚠️ Ces essais prouvent la LOGIQUE du mod face a de FAUX objets du client,
ecrits d'apres les scripts publies. Ils ne prouvent PAS que le vrai
client se comporte ainsi : seul l'essai en jeu le dira.

    C:\\dev\\outils\\python27\\python.exe -B -m unittest discover -s tests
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

import mod_draftelyx_garage_insight as mod  # noqa: E402
import construire  # noqa: E402


class Objet(object):
    """Un faux objet du client : des attributs, rien d'autre."""

    def __init__(self, **attributs):
        self.__dict__.update(attributs)


class Explosif(object):
    """Un objet dont toute lecture leve une erreur."""

    def __getattr__(self, nom):
        raise RuntimeError('lecture interdite : %s' % nom)


class Avancement(object):
    value = 'partial'


class Progression(object):

    def getCompletion(self):
        return Avancement()

    def getActiveModifications(self, char):
        return [12, 31]


def membre(role='commander', niveau=100, competences=(('commander_sixthSense', 100), ('brotherhood', 62))):
    return Objet(
        role=role, roleLevel=niveau,
        skills=[Objet(name=nom, level=niv) for nom, niv in competences],
        firstUserName='Jean', lastUserName='Dupont', fullUserName='Jean Dupont', invID=4242)


def char(identifiant=14881, **remplace):
    attributs = dict(
        intCD=identifiant, name='germany:G04_PzVI_Tiger_I', level=7, type='heavyTank',
        isPremium=False, isElite=True, isRented=False, isFavorite=True, isCrewFull=False,
        gun=Objet(intCD=2068, name='_88mm_KwK_43_L71'), turret=Objet(intCD=4441, name='Tiger_I_turret'),
        engine=Objet(intCD=5522, name='Maybach_HL_230'), chassis=Objet(intCD=6030, name='Tiger_I_chassis'),
        radio=Objet(intCD=7007, name='FuG_12'),
        optDevices=Objet(installed=[Objet(intCD=1273, name='improvedVentilation_tier2'), None,
                                    Objet(intCD=2553, name='rammer_tier2')]),
        consumables=Objet(installed=[Objet(intCD=249, name='smallRepairkit'), None, None]),
        battleBoosters=Objet(installed=[None]),
        shells=Objet(installed=[Objet(intCD=1034, name='_88mm_Pzgr_39', count=60),
                                Objet(intCD=1290, name='_88mm_Pzgr_40', count=12)]),
        postProgression=Progression(),
        crew=[(0, membre()), (1, None), (2, membre('gunner', 87, ()))],
        # Ce qui ne doit JAMAIS sortir.
        xp=123456, invID=77, descriptor=Objet(secret='descripteur'), inventoryCount=1,
        userName='Tiger I', accountDBID=504151737, credits=9999999,
    )
    attributs.update(remplace)
    return Objet(**attributs)


class Reduction(unittest.TestCase):

    def test_un_char_complet_donne_sa_configuration(self):
        fiche = mod.reduire_char(char())
        self.assertEqual(fiche['id'], 14881)
        self.assertEqual(fiche['nom'], u'germany:G04_PzVI_Tiger_I')
        self.assertEqual(fiche['niveau'], 7)
        self.assertEqual(fiche['classe'], u'heavyTank')
        self.assertEqual(fiche['modules']['gun'], {'id': 2068, 'nom': u'_88mm_KwK_43_L71'})
        self.assertEqual(sorted(fiche['modules']), sorted(mod.MODULES))
        self.assertEqual(fiche['isElite'], True)
        self.assertEqual(fiche['isCrewFull'], False)

    def test_l_equipage_complet_se_lit_aussi_comme_un_effectif(self):
        # Le client rend `None not in crew and len(crew)` : False, ou un entier.
        self.assertEqual(mod.reduire_char(char(isCrewFull=5))['isCrewFull'], True)
        self.assertEqual(mod.reduire_char(char(isCrewFull=0))['isCrewFull'], False)
        self.assertEqual(mod.reduire_char(char(isCrewFull=False))['isCrewFull'], False)
        self.assertEqual(mod.reduire_char(char(isCrewFull='oui'))['isCrewFull'], None)
        # Les autres drapeaux restent stricts : 1 n'est pas un booleen.
        self.assertEqual(mod.reduire_char(char(isElite=1))['isElite'], None)

    def test_un_emplacement_vide_reste_vide_a_sa_place(self):
        fiche = mod.reduire_char(char())
        self.assertEqual(fiche['equipements'], [
            {'id': 1273, 'nom': u'improvedVentilation_tier2'}, None, {'id': 2553, 'nom': u'rammer_tier2'}])
        self.assertEqual(fiche['consommables'], [{'id': 249, 'nom': u'smallRepairkit'}, None, None])
        self.assertEqual(fiche['directives'], [None])

    def test_les_obus_portent_leur_nombre(self):
        fiche = mod.reduire_char(char())
        self.assertEqual(fiche['obus'][0], {'id': 1034, 'nom': u'_88mm_Pzgr_39', 'nombre': 60})
        self.assertEqual(fiche['obus'][1]['nombre'], 12)

    def test_l_equipage_garde_role_niveau_et_competences(self):
        equipage = mod.reduire_char(char())['equipage']
        self.assertEqual(len(equipage), 3)
        self.assertEqual(equipage[0]['role'], u'commander')
        self.assertEqual(equipage[0]['niveau'], 100)
        self.assertEqual(equipage[0]['competences'], [
            {'nom': u'commander_sixthSense', 'niveau': 100}, {'nom': u'brotherhood', 'niveau': 62}])
        self.assertIsNone(equipage[1])
        self.assertEqual(equipage[2]['competences'], [])

    def test_les_modifications_de_terrain(self):
        self.assertEqual(mod.reduire_char(char())['modifications'], {'avancement': u'partial', 'actives': [12, 31]})

    def test_rien_d_interdit_ne_sort(self):
        texte = json.dumps(mod.construire_fiche([char()], 1000))
        for interdit in ('Jean', 'Dupont', '4242', '123456', '504151737', '9999999', 'descripteur',
                         'Tiger I"', 'userName', 'invID', 'credits', 'accountDBID', 'xp'):
            self.assertNotIn(interdit, texte)

    def test_la_liste_des_champs_d_un_char_est_fermee(self):
        attendus = set(['id', 'nom', 'niveau', 'classe', 'modules', 'equipements', 'consommables',
                        'directives', 'obus', 'modifications', 'equipage']) | set(mod.VRAI_FAUX_DU_CHAR)
        self.assertEqual(set(mod.reduire_char(char())), attendus)
        self.assertEqual(set(mod.reduire_membre(membre())), set(['role', 'niveau', 'competences']))

    def test_un_champ_absent_reste_inconnu(self):
        fiche = mod.reduire_char(Objet(intCD=5))
        self.assertEqual(fiche['id'], 5)
        for champ in ('nom', 'niveau', 'classe', 'equipements', 'consommables', 'directives', 'obus',
                      'modifications', 'equipage', 'isPremium'):
            self.assertIsNone(fiche[champ])
        self.assertEqual(fiche['modules'], dict((nom, None) for nom in mod.MODULES))

    def test_un_char_sans_identifiant_est_ecarte(self):
        for mauvais in (Objet(), Objet(intCD=None), Objet(intCD=0), Objet(intCD=True), Objet(intCD='14881'), None):
            self.assertIsNone(mod.reduire_char(mauvais))

    def test_un_objet_qui_leve_une_erreur_ne_fait_rien_tomber(self):
        self.assertIsNone(mod.reduire_char(Explosif()))
        fiche = mod.reduire_char(char(optDevices=Explosif(), crew=Explosif(), postProgression=Explosif(), gun=Explosif()))
        self.assertIsNone(fiche['equipements'])
        self.assertIsNone(fiche['equipage'])
        self.assertIsNone(fiche['modules']['gun'])
        self.assertEqual(fiche['modifications'], {'avancement': None, 'actives': None})
        self.assertEqual(fiche['modules']['turret']['id'], 4441)

    def test_un_equipage_d_une_autre_forme_est_refuse_en_bloc(self):
        self.assertIsNone(mod.reduire_equipage([membre()]))
        self.assertIsNone(mod.reduire_equipage('commander'))
        self.assertEqual(mod.reduire_equipage([]), [])

    def test_les_valeurs_d_un_mauvais_genre_sont_ecartees(self):
        fiche = mod.reduire_char(char(level='7', isPremium=1, name='a' * 80, type=u'lourd<script>'))
        self.assertIsNone(fiche['niveau'])
        self.assertIsNone(fiche['isPremium'])
        self.assertIsNone(fiche['nom'])
        self.assertIsNone(fiche['classe'])

    def test_les_listes_sont_bornees(self):
        beaucoup = [Objet(intCD=i + 1, name='x') for i in range(50)]
        fiche = mod.reduire_char(char(optDevices=Objet(installed=beaucoup), crew=[(i, None) for i in range(50)]))
        self.assertEqual(len(fiche['equipements']), mod.EMPLACEMENTS_MAX)
        self.assertEqual(len(fiche['equipage']), mod.EQUIPAGE_MAX)
        membre_charge = mod.reduire_membre(membre(competences=[('c%d' % i, 100) for i in range(60)]))
        self.assertEqual(len(membre_charge['competences']), mod.COMPETENCES_MAX)


class Fiche(unittest.TestCase):

    def test_la_fiche_porte_format_mod_version_et_date(self):
        fiche = mod.construire_fiche([char(20), char(10)], 1000)
        self.assertEqual(fiche['format'], 1)
        self.assertEqual(fiche['mod'], 'fr.draftelyx.garage_insight')
        self.assertEqual(fiche['version'], mod.VERSION)
        self.assertEqual(fiche['ecritLe'], 1000)
        self.assertEqual(fiche['tronque'], False)
        self.assertEqual([c['id'] for c in fiche['chars']], [10, 20])

    def test_la_fiche_se_serialise_et_se_relit(self):
        fiche = mod.construire_fiche([char()], 1000)
        self.assertEqual(json.loads(json.dumps(fiche, sort_keys=True))['chars'][0]['id'], 14881)

    def test_un_garage_vide_est_un_garage_et_non_une_erreur(self):
        self.assertEqual(mod.construire_fiche([], 1)['chars'], [])

    def test_une_liste_illisible_ne_donne_rien(self):
        for mauvais in (None, 'chars', {'a': 1}, 12, Explosif()):
            self.assertIsNone(mod.construire_fiche(mauvais, 1))

    def test_un_generateur_est_accepte(self):
        self.assertEqual(len(mod.construire_fiche((c for c in [char(1), char(2)]), 1)['chars']), 2)

    def test_au_dela_de_la_borne_la_fiche_le_dit(self):
        ancien = mod.CHARS_MAX
        mod.CHARS_MAX = 3
        try:
            fiche = mod.construire_fiche([char(i + 1) for i in range(5)], 1)
            self.assertEqual(len(fiche['chars']), 3)
            self.assertEqual(fiche['tronque'], True)
        finally:
            mod.CHARS_MAX = ancien

    def test_l_empreinte_ignore_la_date_et_voit_un_changement(self):
        avant = mod.empreinte(mod.construire_fiche([char()], 1000))
        self.assertEqual(avant, mod.empreinte(mod.construire_fiche([char()], 2000)))
        self.assertNotEqual(avant, mod.empreinte(mod.construire_fiche([char(isFavorite=False)], 1000)))


class Contrat(unittest.TestCase):
    """La fiche d'exemple est lue aussi par les essais de l'application (wot/tests/garage.test.js)."""

    def test_la_fiche_d_exemple_est_celle_que_le_mod_ecrit(self):
        fiche = mod.construire_fiche([
            char(),
            char(3329, name='ussr:R01_IS', isFavorite=False, crew=[(0, None)],
                 optDevices=Objet(installed=[None, None, None])),
        ], 1797000000)
        with open(os.path.join(ICI, 'fiche-exemple.json'), 'rb') as fichier:
            self.assertEqual(json.loads(fichier.read()), json.loads(json.dumps(fiche)))


class Banc(object):
    """Un faux client pour le releveur : une horloge, des rappels, un disque."""

    def __init__(self, chars=None):
        self.chars = [char()] if chars is None else chars
        self.au_garage = True
        self.rappels = []
        self.ecrits = []
        self.journal = []
        self.lectures = 0
        self.ecriture_possible = True
        self.releveur = mod.Releveur(self._lire, self._planifier, self._ecrire, lambda: self.au_garage,
                                     self.journal.append, lambda: 1000)

    def _lire(self):
        self.lectures += 1
        if isinstance(self.chars, Exception):
            raise self.chars
        return self.chars

    def _planifier(self, delai, fonction):
        self.rappels.append((delai, fonction))

    def _ecrire(self, nom, texte):
        if not self.ecriture_possible:
            return False
        self.ecrits.append((nom, texte))
        return True

    def laisser_passer_le_delai(self):
        rappels, self.rappels = self.rappels, []
        for _, fonction in rappels:
            fonction()


class Releve(unittest.TestCase):

    def test_une_synchronisation_donne_une_ecriture_apres_le_delai(self):
        banc = Banc()
        banc.releveur.noter()
        self.assertEqual(banc.ecrits, [])
        self.assertEqual(banc.rappels[0][0], mod.DELAI_CALME_S)
        banc.laisser_passer_le_delai()
        self.assertEqual(len(banc.ecrits), 1)
        nom, texte = banc.ecrits[0]
        self.assertEqual(nom, 'garage.json')
        self.assertEqual(json.loads(texte)['chars'][0]['id'], 14881)

    def test_une_rafale_de_synchronisations_ne_donne_qu_une_lecture(self):
        banc = Banc()
        for _ in range(6):
            banc.releveur.noter('raison', {'diff': 1})
        banc.laisser_passer_le_delai()
        self.assertEqual(banc.lectures, 1)
        self.assertEqual(len(banc.ecrits), 1)

    def test_un_garage_inchange_n_est_pas_reecrit(self):
        banc = Banc()
        for _ in range(3):
            banc.releveur.noter()
            banc.laisser_passer_le_delai()
        self.assertEqual(banc.lectures, 3)
        self.assertEqual(len(banc.ecrits), 1)
        self.assertEqual(banc.releveur.ecritures(), 1)

    def test_un_changement_est_reecrit(self):
        banc = Banc()
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        banc.chars = [char(isFavorite=False)]
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        self.assertEqual(len(banc.ecrits), 2)

    def test_rien_n_est_lu_ni_ecrit_en_bataille(self):
        banc = Banc()
        banc.au_garage = False
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        self.assertEqual(banc.lectures, 0)
        self.assertEqual(banc.ecrits, [])

    def test_une_bataille_commencee_pendant_le_delai_annule_la_lecture(self):
        banc = Banc()
        banc.releveur.noter()
        banc.au_garage = False
        banc.laisser_passer_le_delai()
        self.assertEqual(banc.lectures, 0)
        banc.au_garage = True
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        self.assertEqual(len(banc.ecrits), 1)

    def test_un_compte_pas_encore_pret_ne_donne_rien_puis_reprend(self):
        banc = Banc(chars=())
        banc.chars = None
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        self.assertEqual(banc.ecrits, [])
        banc.chars = [char()]
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        self.assertEqual(len(banc.ecrits), 1)

    def test_une_erreur_du_client_est_notee_et_oubliee(self):
        banc = Banc()
        banc.chars = RuntimeError('client')
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        self.assertEqual(banc.ecrits, [])
        self.assertEqual(banc.journal, ['releve : erreur ignoree'])

    def test_une_ecriture_ratee_sera_retentee(self):
        banc = Banc()
        banc.ecriture_possible = False
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        self.assertEqual(banc.releveur.ecritures(), 0)
        banc.ecriture_possible = True
        banc.releveur.noter()
        banc.laisser_passer_le_delai()
        self.assertEqual(banc.releveur.ecritures(), 1)

    def test_le_journal_ne_porte_aucune_donnee(self):
        banc = Banc()
        banc.releveur._planifier = None
        banc.releveur.noter()
        self.assertEqual(banc.journal, ['noter : erreur ignoree'])


class Disque(unittest.TestCase):

    def setUp(self):
        self.racine = tempfile.mkdtemp(prefix='dfx-garage-')
        self.jeu = os.path.join(self.racine, 'jeu')
        self.sortie = os.path.join(self.racine, 'prefs', 'mods', 'draftelyx', 'garage')
        os.makedirs(self.jeu)

    def tearDown(self):
        shutil.rmtree(self.racine, True)

    def test_le_fichier_est_ecrit_puis_remplace(self):
        ecrire = mod.creer_ecrivain(self.sortie, self.jeu)
        self.assertTrue(ecrire('garage.json', '{"a": 1}'))
        self.assertTrue(ecrire('garage.json', '{"a": 2}'))
        self.assertEqual(os.listdir(self.sortie), ['garage.json'])
        with open(os.path.join(self.sortie, 'garage.json'), 'rb') as fichier:
            self.assertEqual(fichier.read(), '{"a": 2}')

    def test_un_autre_nom_est_refuse(self):
        ecrire = mod.creer_ecrivain(self.sortie, self.jeu)
        for nom in ('autre.json', '..\\garage.json', 'garage.json.tmp', '', 'sous\\garage.json'):
            self.assertFalse(ecrire(nom, '{}'))
        self.assertFalse(os.path.exists(self.sortie))

    def test_jamais_dans_le_dossier_du_jeu(self):
        self.assertIsNone(mod.creer_ecrivain(os.path.join(self.jeu, 'mods', 'x'), self.jeu))
        self.assertIsNone(mod.creer_ecrivain(self.jeu, self.jeu))
        self.assertIsNone(mod.creer_ecrivain(None, self.jeu))
        self.assertIsNone(mod.creer_ecrivain('', self.jeu))

    def test_un_dossier_au_nom_voisin_de_celui_du_jeu_est_accepte(self):
        self.assertIsNotNone(mod.creer_ecrivain(self.jeu + '-prefs', self.jeu))

    def test_une_ecriture_impossible_est_notee_sans_erreur(self):
        journal = []
        with open(os.path.join(self.racine, 'fichier'), 'wb') as fichier:
            fichier.write('x')
        ecrire = mod.creer_ecrivain(os.path.join(self.racine, 'fichier', 'dessous'), self.jeu, journal.append)
        self.assertFalse(ecrire('garage.json', '{}'))
        self.assertEqual(journal, ['ecriture impossible'])


class Evenement(object):
    """Le faux evenement du client : `+=` et `-=`."""

    def __init__(self):
        self.abonnes = []

    def __iadd__(self, fonction):
        self.abonnes.append(fonction)
        return self

    def __isub__(self, fonction):
        self.abonnes.remove(fonction)
        return self

    def __call__(self, *arguments):
        for fonction in list(self.abonnes):
            fonction(*arguments)


class Branchement(unittest.TestCase):
    """Le bas du fichier, face a de FAUX modules du client."""

    NOMS = ('BigWorld', 'PlayerEvents', 'helpers', 'helpers.dependency', 'skeletons', 'skeletons.gui',
            'skeletons.gui.shared', 'gui', 'gui.shared', 'gui.shared.utils', 'gui.shared.utils.requesters')

    def setUp(self):
        self.racine = tempfile.mkdtemp(prefix='dfx-garage-')
        self.prefs = os.path.join(self.racine, 'prefs')
        self.jeu = os.path.join(self.racine, 'jeu')
        os.makedirs(self.prefs)
        os.makedirs(self.jeu)
        self.ici = os.getcwd()
        os.chdir(self.jeu)
        self.anciens = dict((nom, sys.modules.get(nom)) for nom in self.NOMS)
        self.rappels = []
        self.lignes = []
        self.synchronise = True
        self.joueur = Objet(battleResultsCache=object())
        essai = self

        class Cache(object):
            onSyncCompleted = Evenement()
            items = Objet(getVehicles=lambda critere: {14881: char()} if critere == 'INVENTAIRE' else {})

            def isSynced(self):
                return essai.synchronise

        self.cache = Cache()
        self.evenements = Objet(onAccountShowGUI=Evenement())
        faux = dict((nom, types.ModuleType(nom)) for nom in self.NOMS)
        faux['BigWorld'].wg_getPreferencesFilePath = lambda: os.path.join(self.prefs, 'preferences.xml')
        faux['BigWorld'].player = lambda: self.joueur
        faux['BigWorld'].callback = lambda delai, fonction: self.rappels.append(fonction)
        faux['PlayerEvents'].g_playerEvents = self.evenements
        faux['helpers.dependency'].instance = lambda classe: self.cache
        faux['helpers'].dependency = faux['helpers.dependency']
        faux['skeletons.gui.shared'].IItemsCache = object
        faux['gui.shared.utils.requesters'].REQ_CRITERIA = Objet(INVENTORY='INVENTAIRE')
        sys.modules.update(faux)
        self.ancien_journal = mod._journal
        mod._journal = self.lignes.append

    def tearDown(self):
        mod.fini()
        mod._journal = self.ancien_journal
        for nom, ancien in self.anciens.items():
            if ancien is None:
                sys.modules.pop(nom, None)
            else:
                sys.modules[nom] = ancien
        os.chdir(self.ici)
        shutil.rmtree(self.racine, True)

    def _delai(self):
        rappels, self.rappels = self.rappels, []
        for fonction in rappels:
            fonction()

    def _fichier(self):
        return os.path.join(self.prefs, 'mods', 'draftelyx', 'garage', 'garage.json')

    def test_le_chargement_dit_pret_et_n_ecrit_rien(self):
        mod.init()
        self.assertEqual(self.lignes, ['pret'])
        self.assertFalse(os.path.exists(self._fichier()))

    def test_une_synchronisation_au_garage_ecrit_le_fichier_hors_du_jeu(self):
        mod.init()
        self.cache.onSyncCompleted(1, {})
        self._delai()
        with open(self._fichier(), 'rb') as fichier:
            fiche = json.loads(fichier.read())
        self.assertEqual(fiche['chars'][0]['id'], 14881)
        self.assertEqual(os.listdir(self.jeu), [])

    def test_en_bataille_rien_n_est_ecrit(self):
        mod.init()
        self.joueur = Objet(arena=object())
        self.cache.onSyncCompleted(1, {})
        self._delai()
        self.assertFalse(os.path.exists(self._fichier()))

    def test_un_compte_non_synchronise_n_est_pas_lu(self):
        mod.init()
        self.synchronise = False
        self.cache.onSyncCompleted(1, {})
        self._delai()
        self.assertFalse(os.path.exists(self._fichier()))

    def test_l_entree_au_garage_declenche_aussi_un_releve(self):
        mod.init()
        self.evenements.onAccountShowGUI({})
        self._delai()
        self.assertTrue(os.path.exists(self._fichier()))

    def test_un_service_indisponible_au_chargement_est_retente_au_garage(self):
        bon = sys.modules['helpers.dependency'].instance

        def casse(classe):
            raise RuntimeError('pas pret')

        sys.modules['helpers.dependency'].instance = casse
        mod.init()
        self.assertEqual(self.lignes, ['service des objets indisponible : nouvel essai au garage', 'pret'])
        self.assertEqual(self.cache.onSyncCompleted.abonnes, [])
        sys.modules['helpers.dependency'].instance = bon
        self.evenements.onAccountShowGUI({})
        self.assertEqual(len(self.cache.onSyncCompleted.abonnes), 1)
        self._delai()
        self.assertTrue(os.path.exists(self._fichier()))

    def test_des_preferences_dans_le_dossier_du_jeu_rendent_le_mod_inactif(self):
        sys.modules['BigWorld'].wg_getPreferencesFilePath = lambda: os.path.join(self.jeu, 'preferences.xml')
        mod.init()
        self.assertEqual(self.lignes, ['dossier de sortie refuse, mod inactif'])
        self.cache.onSyncCompleted(1, {})
        self.assertEqual(self.rappels, [])

    def test_la_fermeture_retire_les_abonnements(self):
        mod.init()
        mod.fini()
        self.assertEqual(self.cache.onSyncCompleted.abonnes, [])
        self.assertEqual(self.evenements.onAccountShowGUI.abonnes, [])

    def test_la_ligne_du_journal_a_la_forme_lue_par_le_diagnostic(self):
        mod._journal = self.ancien_journal
        import StringIO
        sortie, ancienne = StringIO.StringIO(), sys.stdout
        sys.stdout = sortie
        try:
            mod.init()
        finally:
            sys.stdout = ancienne
            mod._journal = self.lignes.append
        self.assertEqual(sortie.getvalue().strip(), '[fr.draftelyx.garage_insight %s] pret' % mod.VERSION)


class Paquet(unittest.TestCase):

    def setUp(self):
        self.sortie = tempfile.mkdtemp(prefix='dfx-paquet-')

    def tearDown(self):
        shutil.rmtree(self.sortie, True)

    def test_le_paquet_a_la_forme_attendue_par_le_jeu(self):
        chemin = construire.construire(self.sortie)
        self.assertEqual(os.path.basename(chemin), 'fr.draftelyx.garage_insight_%s.wotmod' % mod.VERSION)
        with zipfile.ZipFile(chemin) as archive:
            noms = archive.namelist()
            self.assertIn('meta.xml', noms)
            self.assertIn('res/scripts/client/gui/mods/mod_draftelyx_garage_insight.pyc', noms)
            self.assertTrue(all(info.compress_type == zipfile.ZIP_STORED for info in archive.infolist()))
            meta = archive.read('meta.xml')
            self.assertIn('<id>fr.draftelyx.garage_insight</id>', meta)
            self.assertIn('<version>%s</version>' % mod.VERSION, meta)
            self.assertFalse(any(nom.endswith('.py') for nom in noms))

    def test_deux_constructions_donnent_le_meme_paquet(self):
        autre = tempfile.mkdtemp(prefix='dfx-paquet-')
        try:
            with open(construire.construire(self.sortie), 'rb') as un, open(construire.construire(autre), 'rb') as deux:
                self.assertEqual(un.read(), deux.read())
        finally:
            shutil.rmtree(autre, True)

    def test_le_paquet_ne_porte_aucun_chemin_du_poste(self):
        with open(construire.construire(self.sortie), 'rb') as fichier:
            octets = fichier.read()
        for interdit in ('C:\\', 'Users', 'kevin', 'lol-analytics'):
            self.assertNotIn(interdit, octets)


if __name__ == '__main__':
    unittest.main()
