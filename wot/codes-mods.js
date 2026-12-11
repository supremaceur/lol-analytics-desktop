// ============================================================
// DRAFTELYX — World of Tanks : les codes d'erreur des mods
// ============================================================
//
// Phase 6 (sante des mods). Le CATALOGUE des codes vit dans le depot du
// site (`lib/observabilite/codes.ts`) : il est le seul a porter leur
// gravite, leur description et le message montre au joueur. Ce fichier
// n'en est pas un second : il ne porte que la LISTE des codes que
// l'application a le droit d'emettre, pour qu'une faute de frappe echoue
// ici et qu'un essai du site verifie que chacun existe au catalogue.
//
// ⚠️ Ne jamais renommer un code publie, ni en creer un ici sans l'ajouter
// au catalogue du site. Sens de chacun : `ETUDE-PHASE-6.md`, §4.

const CODES_MOD = Object.freeze({
  /** Installation du jeu non reconnue. */
  INSTALLATION_INCONNUE: "DFX-MOD-001",
  /** Dossier de mods absent, ou lien a la place d'un dossier. */
  DOSSIER_ABSENT: "DFX-MOD-002",
  /** Paquet embarque absent ou altere. */
  PAQUET_EMBARQUE_ALTERE: "DFX-MOD-003",
  /** Paquet pose dans le jeu different de l'original. */
  PAQUET_POSE_DIFFERENT: "DFX-MOD-004",
  /** Mod reste dans le dossier d'une ancienne version du jeu. */
  ANCIEN_DOSSIER: "DFX-MOD-005",
  /** Deux versions du meme mod dans le dossier charge. */
  DOUBLON: "DFX-MOD-006",
  /** Le jeu tourne : operation refusee. */
  JEU_EN_COURS: "DFX-MOD-007",
  /** Ecriture refusee par le systeme. */
  ECRITURE_REFUSEE: "DFX-MOD-008",
  /** Sauvegarde absente ou alteree. */
  SAUVEGARDE_ALTEREE: "DFX-MOD-009",
  /** Le mod signale une erreur dans le journal du jeu. */
  ERREUR_AU_JOURNAL: "DFX-MOD-010",
  /** Reparation echouee, etat precedent restaure. */
  REPARATION_ECHOUEE: "DFX-MOD-011",
  /** Reparation echouee et restauration echouee. */
  RESTAURATION_ECHOUEE: "DFX-MOD-012",
});

const FORME_DE_CODE = /^DFX-MOD-\d{3}$/;

module.exports = { CODES_MOD, FORME_DE_CODE };
