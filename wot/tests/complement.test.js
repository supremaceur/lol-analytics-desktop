"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { construireComplement, normaliserComplement } = require("../complement");
const { rapprocher } = require("../fiches-mod");
const { normaliserBilans } = require("../bilans");

/** Un char tel que le mod 0.2.0 l'ecrit (noms du client). */
function char(ajouts = {}) {
  return {
    marksOnGun: 2,
    damageRating: 8312,
    movingAvgDamage: 2950,
    markOfMastery: 3,
    prevMarkOfMastery: 2,
    sniperDamageDealt: 400,
    damageReceivedFromInvisibles: 120,
    directHitsReceived: 9,
    noDamageDirectHitsReceived: 5,
    piercingsReceived: 3,
    explosionHitsReceived: 1,
    damageAssistedSmoke: null,
    damageAssistedInspire: null,
    stunNum: 0,
    tdamageDealt: 0,
    tkills: 0,
    originalCredits: 21000,
    autoRepairCost: 20108,
    autoLoadCost: [54000, 0],
    autoEquipCost: [0, 0, 0],
    autoEquipBoostersCost: null,
    creditsPenalty: 0,
    creditsContributionIn: 0,
    creditsContributionOut: 0,
    originalXP: 900,
    freeXP: 45,
    crystal: 0,
    isPremium: true,
    achievements: [41, 152],
    ...ajouts,
  };
}

test("le complement reprend marques, combat et economie, sans rien calculer", () => {
  const complement = construireComplement([char()]);
  assert.deepEqual(complement.marques, {
    marques: 2,
    centiemesDePourcent: 8312,
    pourcentage: null,
    moyenneMobile: 2950,
    maitrise: 3,
    maitrisePrecedente: 2,
  });
  assert.equal(complement.combat.coupsRecusSansDegat, 5);
  assert.equal(complement.combat.assistanceFumee, null);
  // Valeur brute, signe compris : aucun gain net n'est deduit.
  assert.equal(complement.economie.reparation, 20108);
  // Fiche reelle du 12 decembre 2026 : les couts sont des listes, credits en tete.
  assert.equal(complement.economie.munitions, 54000);
  assert.equal(complement.economie.consommables, 0);
  assert.equal(complement.economie.directives, null);
  assert.equal(construireComplement([char({ damageRating: 65 })]).marques.pourcentage, 65);
  assert.equal(construireComplement([char({ autoLoadCost: 54000 })]).economie.munitions, null);
  assert.equal(construireComplement([char({ autoLoadCost: [-5, 0] })]).economie.munitions, null);
  assert.equal(complement.premium, true);
  assert.equal(complement.medailles, 2);
  assert.equal(JSON.stringify(complement).includes("41"), false, "aucun numero de medaille ne sort");
});

test("le detail des tirs reprend les compteurs du jeu, et ne lit des cibles que « critique ou non »", () => {
  // Chiffres de la fiche reelle du 12 dec. 2026 (E 100) pour les compteurs.
  const sans = construireComplement([char({ explosionHits: 0, directEnemyHits: 5, piercingEnemyHits: 1, damaged: 1 })]);
  assert.deepEqual(sans.tirs, {
    explosions: 0, touchesAdverses: 5, penetrationsAdverses: 1, charsEndommages: 1,
    cibles: null, ciblesAvecCritique: null, ciblesIncendiees: null,
  });
  // Mod 0.2.2 : une ligne par char vise, sans identifiant.
  const cibles = [{ crits: 0, fire: 0, damageDealt: 0 }, { crits: 4097, fire: 1, damageDealt: 695 }, { crits: 16777216, fire: 0 }];
  const avec = construireComplement([char({ cibles })]).tirs;
  assert.equal(avec.cibles, 3);
  assert.equal(avec.ciblesAvecCritique, 2);
  assert.equal(avec.ciblesIncendiees, 1);
  // Une ligne abimee : on ne compte pas a moitie.
  assert.equal(construireComplement([char({ cibles: [{ crits: "beaucoup", fire: 0 }] })]).tirs.ciblesAvecCritique, null);
  assert.equal(construireComplement([char({ cibles: "aucune" })]).tirs.cibles, null);
  assert.equal(construireComplement([char({ cibles: [null] })]).tirs.cibles, null);
  // Le registre le garde, et un complement d'avant cet ajout reste lisible.
  assert.deepEqual(normaliserComplement(JSON.parse(JSON.stringify({ ...sans, tirs: avec }))).tirs, avec);
  const ancien = JSON.parse(JSON.stringify(sans));
  delete ancien.tirs;
  assert.equal(normaliserComplement(ancien).tirs.explosions, null);
  assert.equal(normaliserComplement(ancien).marques.marques, 2);
});

test("les obus par type du mod 0.3.0 : liste fermee, tout ou rien", () => {
  const obus = [
    { genre: "HOLLOW_CHARGE", emportes: 12, tires: 1 },
    { genre: "ARMOR_PIERCING", emportes: 30, tires: 4 },
    { genre: "AUTRE", emportes: 2, tires: 0 },
  ];
  const complement = construireComplement([char()], obus);
  assert.deepEqual(complement.obus.map((ligne) => ligne.genre), ["ARMOR_PIERCING", "HOLLOW_CHARGE", "AUTRE"]);
  assert.deepEqual(complement.obus[0], { genre: "ARMOR_PIERCING", emportes: 30, tires: 4 });
  assert.deepEqual(normaliserComplement(JSON.parse(JSON.stringify(complement))).obus, complement.obus);
  // Fiche d'un mod anterieur, ou liste abimee : inconnu, jamais une liste a moitie.
  assert.equal(construireComplement([char()]).obus, null);
  for (const abimee of [[], "AP", [{ genre: "ARMOR_PIERCING", emportes: 30, tires: -1 }], [{ genre: "LASER", emportes: 1, tires: 1 }], [obus[0], obus[0]], [null]]) {
    assert.equal(construireComplement([char()], abimee).obus, null);
  }
  assert.equal(JSON.stringify(construireComplement([char()], [{ ...obus[0], pseudo: "Tiers" }])).includes("Tiers"), false);
});

test("une valeur hors echelle est ecartee, pas rabotee", () => {
  const complement = construireComplement([char({ marksOnGun: 7, damageRating: 10001, markOfMastery: -1, sniperDamageDealt: 1.5 })]);
  assert.equal(complement.marques.marques, null);
  assert.equal(complement.marques.centiemesDePourcent, null);
  assert.equal(complement.marques.maitrise, null);
  assert.equal(complement.combat.degatsDeLoin, null);
});

test("pas de complement pour une fiche du mod 0.1.x, ni pour plusieurs chars", () => {
  assert.equal(construireComplement([{ damageDealt: 1500, team: 1 }]), null);
  assert.equal(construireComplement([char(), char()]), null);
  assert.equal(construireComplement(null), null);
});

test("le registre revalide un complement et ecarte ce qui n'en est pas un", () => {
  const complement = construireComplement([char()]);
  assert.deepEqual(normaliserComplement(JSON.parse(JSON.stringify(complement))), complement);
  assert.equal(normaliserComplement({ marques: { marques: "2" }, pseudo: "Tiers" }), null);
  assert.equal(normaliserComplement([]), null);
  const abime = normaliserComplement({ ...complement, marques: { marques: 9 }, intrus: 1 });
  assert.equal(abime.marques.marques, null);
  assert.equal("intrus" in abime, false);
});

const BILAN = {
  id: "0123456789abcdef",
  complet: true,
  debut: "2026-12-11T22:00:00",
  carte: "05_prohorovka",
  char: "ussr-R45_IS-7",
  mode: "ctf",
  typeDeBataille: 1,
  versionDuJeu: "2.4.2.1",
  resultat: "victoire",
  dureeSecondes: 400,
  survie: true,
  chiffres: null,
  equipes: null,
  complement: null,
  source: "replay",
};

function fiche(complement) {
  return {
    instant: new Date(2026, 11, 11, 22, 0, 30).getTime(),
    carte: BILAN.carte,
    char: BILAN.char,
    resultat: "defaite",
    dureeSecondes: 1,
    survie: false,
    chiffres: null,
    equipes: null,
    complement,
  };
}

test("un replay complet recoit le complement du mod et garde ses propres chiffres", () => {
  const complement = construireComplement([char()]);
  const [bilan] = rapprocher([BILAN], [fiche(complement)]);
  assert.deepEqual(bilan.complement, complement);
  assert.equal(bilan.resultat, "victoire");
  assert.equal(bilan.source, "replay");
  // Et le registre le garde a la relecture.
  assert.deepEqual(normaliserBilans([bilan])[0].complement, complement);
});

test("une fiche sans complement ne change rien a un replay complet", () => {
  assert.deepEqual(rapprocher([BILAN], [fiche(null)]), [BILAN]);
});

test("une fiche relue remplace le complement tire par une application anterieure", () => {
  const complement = construireComplement([char()]);
  const ancien = { ...complement, economie: { ...complement.economie, munitions: null } };
  // Replay complet : le complement suit la fiche fraiche.
  const [duReplay] = rapprocher([{ ...BILAN, complement: ancien }], [fiche(complement)]);
  assert.deepEqual(duReplay.complement, complement);
  assert.equal(duReplay.source, "replay");
  // Bilan du mod seul : la fiche fraiche l'emporte sur le bilan garde.
  const garde = rapprocher([], [fiche(ancien)]);
  const [seul, ...autres] = rapprocher(garde, [fiche(complement)]);
  assert.equal(autres.length, 0);
  assert.deepEqual(seul.complement, complement);
  // Sans fiche relue, rien ne bouge.
  assert.deepEqual(rapprocher(garde, []), garde);
});

test("une fiche relue corrige le rang a l'experience d'un replay complet, et rien d'autre de ses equipes", () => {
  const complement = construireComplement([char()]);
  const equipes = { alliee: { chars: 15, degats: 33010, destructions: 15, survivants: 6 }, adverse: { chars: 15, degats: 28976, destructions: 9, survivants: 0 }, rangAuxDegats: 13, rangALExperience: 1 };
  const duMod = { ...equipes, alliee: { ...equipes.alliee, degats: 1 }, rangAuxDegats: 2, rangALExperience: 9 };
  const [bilan] = rapprocher([{ ...BILAN, equipes }], [{ ...fiche(complement), equipes: duMod }]);
  assert.deepEqual(bilan.equipes, { ...equipes, rangALExperience: 9 });
  // Fiche sans rang connu : le replay garde le sien.
  const [inchange] = rapprocher([{ ...BILAN, equipes }], [{ ...fiche(complement), equipes: { ...duMod, rangALExperience: null } }]);
  assert.equal(inchange.equipes.rangALExperience, 1);
});

test("une bataille connue du mod seul porte son complement, et une fiche reduite n'en garde aucun", () => {
  const complement = construireComplement([char()]);
  const [seul] = rapprocher([], [fiche(complement)]);
  assert.equal(seul.source, "mod-seul");
  assert.deepEqual(seul.complement, complement);
  assert.equal(normaliserBilans([{ ...BILAN, complet: false, complement }])[0].complement, null);
});