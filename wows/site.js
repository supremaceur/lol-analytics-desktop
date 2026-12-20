// =====================================================================
// DRAFTELYX — World of Warships : ce que l'application demande au site
// =====================================================================
//
// Trois adresses, ecrites ici, avec la session ouverte dans l'application.
// Le site verifie lui-meme que le compte y a droit. Rien d'autre n'est joint.
//
// Le Garage HD va en plus chercher les images des navires chez Wargaming :
// un seul hote accepte, sans cookie ni rien de joint (`garage-images.js`).

const { telechargerImages } = require("./garage-images");

const DELAI_MS = 45_000;
/** Pose d'un mod : la personne attend devant l'ecran. */
const DELAI_TABLE_MS = 30_000;

/**
 * @param {object} p
 * @param {string} p.urlCible adresse du site, barre finale comprise
 * @param {typeof fetch} p.aller `fetch` de la session de l'application : il porte ses cookies
 * @param {typeof fetch} [p.allerImage] `fetch` nu, pour les images publiques de Wargaming
 * @param {() => number} [p.maintenant]
 */
function creerSite({ urlCible, aller, allerImage = fetch, maintenant = Date.now }) {
  async function appeler(chemin, delai, corps) {
    const reponse = await aller(new URL(chemin, urlCible).href, {
      credentials: "include",
      signal: AbortSignal.timeout(delai),
      redirect: "error",
      ...(corps && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }),
    });
    if (!reponse.ok) throw Object.assign(new Error("refus du site"), { code: `HTTP-${reponse.status}` });
    return (await reponse.json()).data;
  }

  return {
    prDesJoueurs: (joueurs) => appeler("api/wows/bataille", DELAI_MS, { joueurs }),
    /** Valeurs attendues et noms des navires, en lignes pour le mod de session ; `null` sans reponse juste. */
    async navires() {
      try {
        return composerNavires(await appeler("api/wows/attendus", DELAI_TABLE_MS));
      } catch {
        return null;
      }
    },
    /** Table et images du Garage HD : `{ table, images }`, ou `null` sans reponse juste. */
    async garage() {
      let lignes;
      try {
        lignes = lireGarage(await appeler("api/wows/garage", DELAI_TABLE_MS));
      } catch {
        return null;
      }
      if (lignes === null) return null;
      const images = await telechargerImages(lignes.map(({ id, image }) => ({ id, adresse: image })), allerImage);
      const posees = new Set(images.map(({ id }) => id));
      return {
        table: composerGarage(lignes, posees, Math.floor(maintenant() / 1000)),
        images: images.map(({ id, contenu }) => ({ nom: `${id}.png`, contenu })),
      };
    },
  };
}

/** Lettres sans accent : le jeu lit ce fichier octet par octet. */
const enAscii = (nom) =>
  String(nom)
    .replace(/ß/g, "ss")
    .replace(/[øØ]/g, "o")
    .replace(/[łŁ]/g, "L")
    .normalize("NFD")
    .replace(/[^\x20-\x7e]|;/g, "")
    .trim()
    .slice(0, 40);

function composerNavires(lignes) {
  if (!Array.isArray(lignes)) return null;
  const texte = lignes
    .filter((l) => Array.isArray(l) && Number.isSafeInteger(l[0]) && l.slice(1, 4).every((v) => Number.isFinite(v) && v >= 0))
    .map(([id, degats, destructions, victoires, nom]) => [id, degats, destructions, victoires, enAscii(nom) || "?"].join(";"));
  return texte.length > 0 ? `${texte.join("\n")}\n` : null;
}

const NAVIRES_GARAGE_MAX = 600;
const entier = (v) => Number.isSafeInteger(v) && v >= 0;
const positif = (v) => Number.isFinite(v) && v >= 0;

/** Lignes du site, une par navire joue ; `null` si la reponse n'a pas la forme attendue ou est vide. */
function lireGarage(brut) {
  if (!Array.isArray(brut)) return null;
  const lignes = brut
    .filter((l) => Array.isArray(l) && l.length >= 10 && entier(l[0]) && l[0] > 0 && l.slice(1, 6).every(entier) && l[1] > 0 && l.slice(6, 9).every(positif))
    .slice(0, NAVIRES_GARAGE_MAX)
    .map(([id, batailles, victoires, degats, destructions, record, ...reste]) => ({
      id,
      nombres: [batailles, victoires, degats, destructions, record, ...reste.slice(0, 3)],
      image: typeof reste[3] === "string" ? reste[3] : null,
    }));
  return lignes.length > 0 ? lignes : null;
}

/** `t;<instant>` puis `numero;batailles;victoires;degats;destructions;record;3 valeurs attendues;image`. */
const composerGarage = (lignes, posees, instant) =>
  [`t;${instant}`, ...lignes.map(({ id, nombres }) => [id, ...nombres, posees.has(id) ? 1 : 0].join(";"))].join("\n") + "\n";

module.exports = { composerGarage, composerNavires, creerSite, lireGarage };
