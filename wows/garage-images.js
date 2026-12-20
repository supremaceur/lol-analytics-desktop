// =====================================================================
// DRAFTELYX — World of Warships : images des navires du Garage HD
// =====================================================================
//
// Le mod Garage HD affiche, sur chaque carte du port, l'image du navire
// publiee par Wargaming dans son encyclopedie. Le site donne l'adresse ;
// l'application la telecharge ici, une fois, a la pose du mod.
//
// Garde-fous : UN hote accepte, en HTTPS, sans cookie ni redirection ;
// un vrai PNG, de taille bornee ; un temps total borne. Une image refusee
// ou manquante n'empeche rien : la carte garde alors l'image du jeu.

const HOTE = "wows-gloss-icons.wgcdn.co";
const TAILLE_MAX = 600 * 1024;
const DELAI_IMAGE_MS = 15_000;
const DELAI_TOTAL_MS = 120_000;
const SIMULTANEES = 6;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Adresse d'image acceptee, ou `null`. */
function adresseAcceptee(brute) {
  if (typeof brute !== "string" || brute.length > 400) return null;
  try {
    const url = new URL(brute);
    const ok = url.protocol === "https:" && url.hostname === HOTE && !url.username && !url.password && !url.port && !url.search && url.pathname.endsWith(".png");
    return ok ? url.href : null;
  } catch {
    return null;
  }
}

async function telechargerUne(adresse, aller) {
  const reponse = await aller(adresse, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(DELAI_IMAGE_MS) });
  if (!reponse.ok) return null;
  const octets = Buffer.from(await reponse.arrayBuffer());
  if (octets.length < PNG.length || octets.length > TAILLE_MAX || !octets.subarray(0, PNG.length).equals(PNG)) return null;
  return octets.toString("latin1");
}

/**
 * @param {{ id: number, adresse: string | null }[]} demandes
 * @returns {Promise<{ id: number, contenu: string }[]>} les images obtenues, octets en `latin1`
 */
async function telechargerImages(demandes, aller = fetch, maintenant = Date.now) {
  const file = demandes.map(({ id, adresse }) => ({ id, adresse: adresseAcceptee(adresse) })).filter(({ adresse }) => adresse !== null);
  const limite = maintenant() + DELAI_TOTAL_MS;
  const obtenues = [];
  async function ouvrier() {
    while (file.length > 0 && maintenant() < limite) {
      const { id, adresse } = file.shift();
      try {
        const contenu = await telechargerUne(adresse, aller);
        if (contenu !== null) obtenues.push({ id, contenu });
      } catch {
        // Image manquante : la carte garde celle du jeu.
      }
    }
  }
  await Promise.all(Array.from({ length: SIMULTANEES }, ouvrier));
  return obtenues;
}

module.exports = { HOTE, adresseAcceptee, telechargerImages };
