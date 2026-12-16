// =====================================================================
// DRAFTELYX — World of Warships : ce que l'application demande au site
// =====================================================================
//
// Deux adresses, ecrites ici, avec la session ouverte dans l'application.
// Le site verifie lui-meme que le compte y a droit. Rien d'autre n'est joint.

const DELAI_MS = 45_000;
/** Pose d'un mod : la personne attend devant l'ecran. */
const DELAI_TABLE_MS = 30_000;

/**
 * @param {object} p
 * @param {string} p.urlCible adresse du site, barre finale comprise
 * @param {typeof fetch} p.aller `fetch` de la session de l'application : il porte ses cookies
 */
function creerSite({ urlCible, aller }) {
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

module.exports = { composerNavires, creerSite };
