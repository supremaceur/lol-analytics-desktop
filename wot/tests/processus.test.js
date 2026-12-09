const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  ARGUMENTS_TASKLIST,
  analyserChemins,
  analyserTasklist,
  argumentsLectureChemins,
} = require("../processus");

test("tasklist : les numeros de processus du jeu sont lus", () => {
  const sortie =
    '"WorldOfTanks.exe","18244","Console","1","1 234 567 K"\r\n' +
    '"WorldOfTanks.exe","9120","Console","1","45 120 K"\r\n';

  assert.deepEqual(analyserTasklist(sortie), [9120, 18244]);
});

test("tasklist : la phrase « aucune tache », quelle que soit la langue, rend une liste vide", () => {
  const phrases = [
    "INFO: No tasks are running which match the specified criteria.\r\n",
    "Informations : aucune tâche en cours d'exécution ne correspond aux critères spécifiés.\r\n",
    "ИНФОРМАЦИЯ: Задачи, отвечающие заданным критериям, отсутствуют.\r\n",
    "",
  ];

  for (const phrase of phrases) assert.deepEqual(analyserTasklist(phrase), []);
});

test("tasklist : un autre nom, une ligne tronquee ou un numero absurde sont ignores", () => {
  const sortie =
    '"WorldOfTanksLauncher.exe","100","Console","1","1 K"\r\n' +
    '"notepad.exe","104","Console","1","1 K"\r\n' +
    '"WorldOfTanks.exe","0","Console","1","1 K"\r\n' +
    '"WorldOfTanks.exe","abc","Console","1","1 K"\r\n' +
    '"WorldOfTanks.exe"\r\n' +
    '"worldoftanks.EXE","108","Console","1","1 K"\r\n' +
    '"WorldOfTanks.exe","108","Console","1","1 K"\r\n';

  assert.deepEqual(analyserTasklist(sortie), [108]);
});

test("tasklist : une sortie qui n'est pas du texte rend une liste vide", () => {
  for (const sortie of [null, undefined, 42, {}]) assert.deepEqual(analyserTasklist(sortie), []);
});

test("tasklist est appele avec un tableau d'arguments qui filtre sur le nom exact", () => {
  assert.ok(ARGUMENTS_TASKLIST.includes("IMAGENAME eq WorldOfTanks.exe"));
  assert.ok(Object.isFrozen(ARGUMENTS_TASKLIST));
});

test("la commande de lecture des chemins ne contient que des numeros verifies", () => {
  const commande = argumentsLectureChemins([9120, 18244])?.at(-1);

  assert.match(commande, /-Filter 'ProcessId=9120 OR ProcessId=18244'/);
  assert.ok(!argumentsLectureChemins([9120]).includes("Bypass"));
});

test("INJECTION : une liste qui porte autre chose qu'un numero ne produit aucune commande", () => {
  const cas = [
    [],
    null,
    "9120",
    ["9120"],
    [9120, "1' ; Remove-Item C:\\ -Recurse ; '"],
    [-4],
    [1.5],
    [Number.NaN],
    [2 ** 32],
  ];

  for (const pids of cas) assert.equal(argumentsLectureChemins(pids), null);
});

test("chemins : un seul processus arrive comme un objet, plusieurs comme un tableau", () => {
  const un = '{"ProcessId":9120,"ExecutablePath":"D:\\\\Jeux\\\\WoT\\\\win64\\\\WorldOfTanks.exe"}';
  const deux =
    '[{"ProcessId":9120,"ExecutablePath":"D:\\\\Jeux\\\\WoT\\\\WorldOfTanks.exe"},' +
    '{"ProcessId":18244,"ExecutablePath":"D:\\\\Jeux\\\\WoT\\\\win64\\\\WorldOfTanks.exe"}]\r\n';

  assert.deepEqual([...analyserChemins(un)], [[9120, "D:\\Jeux\\WoT\\win64\\WorldOfTanks.exe"]]);
  assert.equal(analyserChemins(deux).size, 2);
  assert.equal(analyserChemins(deux).get(18244), "D:\\Jeux\\WoT\\win64\\WorldOfTanks.exe");
});

test("chemins : un chemin refuse par Windows vaut null, pas une chaine vide", () => {
  const sortie = '[{"ProcessId":9120,"ExecutablePath":null},{"ProcessId":18244,"ExecutablePath":""}]';

  assert.deepEqual([...analyserChemins(sortie)], [
    [9120, null],
    [18244, null],
  ]);
});

test("chemins : une sortie vide, abimee ou inattendue rend une table vide", () => {
  for (const sortie of ["", "   ", "pas du json", "null", "42", '[{"ProcessId":"9120"}]', "[null]"]) {
    assert.equal(analyserChemins(sortie).size, 0);
  }
});

test("ecran du jeu : seul un numero de processus valide entre dans la commande", () => {
  const { argumentsLectureEcran } = require("../processus");

  const args = argumentsLectureEcran([31364, 2208]);
  assert.equal(args.at(-2), "-Command");
  assert.match(args.at(-1), /\$numeros = @\(31364,2208\); /);
  assert.equal(argumentsLectureEcran([31364, "2208; Remove-Item x"]), null);
  assert.equal(argumentsLectureEcran([-4]), null);
  assert.equal(argumentsLectureEcran([]), null);
  assert.equal(argumentsLectureEcran(31364), null);
  assert.equal(argumentsLectureEcran(undefined), null);
});

test("ecran du jeu : la reponse est lue strictement, tout le reste vaut « on ne sait pas »", () => {
  const { analyserEcran } = require("../processus");

  assert.equal(analyserEcran("ecran=principal\r\n"), "principal");
  assert.equal(analyserEcran("un avertissement\r\necran=secondaire\r\n"), "secondaire");
  assert.equal(analyserEcran("ecran=inconnu\r\n"), null);
  assert.equal(analyserEcran("ecran=secondaire; autre chose"), null);
  assert.equal(analyserEcran(""), null);
  assert.equal(analyserEcran(undefined), null);
});

test("ecran du jeu : la fenetre est cherchee sur le jeu avant son lanceur, meme de numero plus petit", () => {
  const { pidsParPriorite } = require("../processus");
  const lanceur = { pid: 1200, role: "lanceur" };
  const jeu = { pid: 31364, role: "jeu" };
  const sansChemin = { pid: 800, role: "inconnu" };

  assert.deepEqual(pidsParPriorite([lanceur, jeu]), [31364, 1200]);
  assert.deepEqual(pidsParPriorite([lanceur, sansChemin, jeu]), [31364, 800, 1200]);
  assert.deepEqual(pidsParPriorite([lanceur]), [1200]);
  assert.deepEqual(pidsParPriorite([{ pid: "x", role: "jeu" }, { pid: 4, role: "autre" }, null]), []);
  assert.deepEqual(pidsParPriorite(undefined), []);
});
