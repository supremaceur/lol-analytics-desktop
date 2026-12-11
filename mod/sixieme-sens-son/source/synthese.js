// ============================================================
// DRAFTELYX — sons du sixieme sens, fabriques par synthese
// ============================================================
//
// Phase 5, lot 4. Chaque son est CALCULE ici, echantillon par
// echantillon, a partir d'oscillateurs et d'enveloppes : aucun
// enregistrement, aucun extrait d'un autre mod ni d'une banque de sons.
// Le resultat est reproductible : memes octets a chaque execution.
//
//   node mod/sixieme-sens-son/source/synthese.js
//
// Ecrit des fichiers WAV (44,1 kHz, 16 bits, stereo) dans `../ecoute/`,
// pour validation a l'oreille. La conversion en MP3, que le jeu attend,
// est une etape a part.
//
// Contraintes d'un son d'alerte en bataille : court (moins de 1,5 s),
// net des la premiere milliseconde, lisible par-dessus les moteurs et les
// tirs (energie entre 600 et 3 000 Hz), sans saturation.

const fs = require("node:fs");
const path = require("node:path");

const FREQ = 44100;
const TAU = 2 * Math.PI;

/** Un tampon mono de `duree` secondes, rempli par `f(t)` (t en secondes). */
function tampon(duree, f) {
  const n = Math.round(duree * FREQ);
  const s = new Float64Array(n);
  for (let i = 0; i < n; i += 1) s[i] = f(i / FREQ);
  return s;
}

/** Enveloppe : attaque lineaire courte puis decroissance exponentielle. */
const frappe = (t, attaque, chute) => (t < 0 ? 0 : Math.min(1, t / attaque) * Math.exp(-t / chute));
/** Enveloppe a plateau : monte, tient, redescend. */
const porte = (t, debut, duree, bord = 0.008) =>
  t < debut || t > debut + duree ? 0 : Math.min(1, (t - debut) / bord, (debut + duree - t) / bord);

/** Sinus dont la frequence suit `f(t)` : la phase est integree, pas de saut. */
function glisse(duree, frequence, amplitude) {
  let phase = 0;
  return tampon(duree, (t) => {
    phase += (TAU * frequence(t)) / FREQ;
    return Math.sin(phase) * amplitude(t);
  });
}

function melanger(duree, pistes) {
  const sortie = new Float64Array(Math.round(duree * FREQ));
  for (const [piste, decalage = 0, gain = 1] of pistes) {
    const debut = Math.round(decalage * FREQ);
    for (let i = 0; i < piste.length && debut + i < sortie.length; i += 1) sortie[debut + i] += piste[i] * gain;
  }
  return sortie;
}

/** Bruit reproductible (generateur congruentiel) : pas de Math.random. */
function bruit(graine) {
  let etat = graine >>> 0;
  return () => {
    etat = (Math.imul(etat, 1664525) + 1013904223) >>> 0;
    return etat / 2147483648 - 1;
  };
}

/** Note de cloche : fondamentale + partiels inharmoniques qui s'eteignent plus vite. */
function cloche(frequence, duree, chute) {
  const partiels = [
    [1, 1],
    [2.76, 0.45],
    [5.4, 0.22],
    [8.93, 0.1],
  ];
  return tampon(duree, (t) =>
    partiels.reduce((somme, [rapport, gain]) => somme + Math.sin(TAU * frequence * rapport * t) * gain * frappe(t, 0.002, chute / rapport), 0),
  );
}

const SONS = {
  // Un ping net, puis son echo plus sourd : l'idee d'un sonar qui vous a trouve.
  sonar: () => {
    const ping = (f, chute) => tampon(0.9, (t) => (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2 * t)) * frappe(t, 0.003, chute));
    return melanger(1.2, [
      [ping(1180, 0.16)],
      [ping(1180, 0.2), 0.28, 0.35],
      [ping(1180, 0.24), 0.56, 0.12],
    ]);
  },

  // Deux bips montants, secs : l'alerte la plus lisible, la plus neutre.
  double: () => {
    const bip = (f) =>
      tampon(0.14, (t) => (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 3 * t) * 0.4) * porte(t, 0, 0.12, 0.006));
    return melanger(0.5, [[bip(740)], [bip(1110), 0.16]]);
  },

  // Trois notes de cloche qui montent vite (quarte, puis quinte) : clair, presque musical.
  cristal: () =>
    melanger(1.3, [
      [cloche(1046.5, 1.0, 0.35)],
      [cloche(1396.9, 1.0, 0.35), 0.085, 0.9],
      [cloche(2093.0, 1.1, 0.45), 0.17, 0.8],
    ]),

  // Un coup grave qui descend, coiffe d'un clic : la menace plutot que l'information.
  menace: () => {
    const coup = glisse(0.8, (t) => 70 + 150 * Math.exp(-t / 0.05), (t) => frappe(t, 0.002, 0.22));
    const hasard = bruit(20261211);
    const clic = tampon(0.05, (t) => hasard() * frappe(t, 0.0005, 0.006));
    const corps = tampon(0.8, (t) => Math.sin(TAU * 620 * t) * frappe(t, 0.004, 0.11));
    return melanger(0.9, [[coup, 0, 1], [clic, 0, 0.5], [corps, 0.01, 0.45]]);
  },

  // Un balayage montant tres court avec un leger battement : le radar qui accroche.
  radar: () =>
    glisse(
      0.55,
      (t) => 520 * Math.pow(3.1, Math.min(1, t / 0.32)),
      (t) => porte(t, 0, 0.5, 0.01) * (0.75 + 0.25 * Math.sin(TAU * 28 * t)) * (t < 0.32 ? 1 : Math.exp(-(t - 0.32) / 0.06)),
    ),

  // Deux tons alternes, deux fois : une alarme de bord, la plus insistante.
  alarme: () => {
    const ton = (f) =>
      tampon(0.11, (t) => {
        const onde = Math.sin(TAU * f * t) + 0.33 * Math.sin(TAU * f * 3 * t) + 0.2 * Math.sin(TAU * f * 5 * t);
        return onde * porte(t, 0, 0.1, 0.005);
      });
    return melanger(0.6, [[ton(880)], [ton(660), 0.12], [ton(880), 0.24], [ton(660), 0.36]]);
  },
};

/** Normalise a -3 dB, adoucit les extremites, et rend un WAV stereo 16 bits. */
function wav(mono) {
  let crete = 0;
  for (const v of mono) crete = Math.max(crete, Math.abs(v));
  const gain = crete > 0 ? 0.7079 / crete : 0;
  const fondu = Math.round(0.004 * FREQ);
  const donnees = Buffer.alloc(mono.length * 4);
  for (let i = 0; i < mono.length; i += 1) {
    const bord = Math.min(1, i / fondu, (mono.length - 1 - i) / fondu);
    const valeur = Math.round(Math.max(-1, Math.min(1, mono[i] * gain * bord)) * 32767);
    donnees.writeInt16LE(valeur, i * 4);
    donnees.writeInt16LE(valeur, i * 4 + 2);
  }
  const entete = Buffer.alloc(44);
  entete.write("RIFF", 0);
  entete.writeUInt32LE(36 + donnees.length, 4);
  entete.write("WAVEfmt ", 8);
  entete.writeUInt32LE(16, 16);
  entete.writeUInt16LE(1, 20); // PCM
  entete.writeUInt16LE(2, 22); // stereo
  entete.writeUInt32LE(FREQ, 24);
  entete.writeUInt32LE(FREQ * 4, 28);
  entete.writeUInt16LE(4, 32);
  entete.writeUInt16LE(16, 34);
  entete.write("data", 36);
  entete.writeUInt32LE(donnees.length, 40);
  return Buffer.concat([entete, donnees]);
}

function produire(dossier) {
  fs.mkdirSync(dossier, { recursive: true });
  return Object.entries(SONS).map(([nom, fabriquer], rang) => {
    const mono = fabriquer();
    const fichier = `${rang + 1}-${nom}.wav`;
    const contenu = wav(mono);
    fs.writeFileSync(path.join(dossier, fichier), contenu);
    return { nom, fichier, secondes: mono.length / FREQ, octets: contenu.length };
  });
}

if (require.main === module) {
  for (const son of produire(path.join(__dirname, "..", "ecoute"))) {
    console.log(`${son.fichier}  ${son.secondes.toFixed(2)} s  ${son.octets} octets`);
  }
}

module.exports = { FREQ, SONS, produire, wav };
