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

/** Onde riche en harmoniques (dent de scie a bande limitee) : un timbre rauque, cuivre. */
const rauque = (phase, harmoniques = 14) => {
  let somme = 0;
  for (let k = 1; k <= harmoniques; k += 1) somme += Math.sin(k * phase) / k;
  return somme * 0.6;
};
/** Ecretage doux : durcit le son sans le faire saturer. */
const durcir = (v, force) => Math.tanh(v * force) / Math.tanh(force);

/** Un coup sourd : sinus qui plonge vers le grave, plus un claquement de bruit. */
function coupSourd(graine, grave = 48) {
  const hasard = bruit(graine);
  let phase = 0;
  return tampon(0.7, (t) => {
    phase += (TAU * (grave + 170 * Math.exp(-t / 0.035))) / FREQ;
    return durcir(Math.sin(phase) * frappe(t, 0.001, 0.2), 2.5) + hasard() * 0.5 * frappe(t, 0.0005, 0.008);
  });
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

  // Menace, version 1 : un coup sourd et, par-dessus, un accord rauque et faux
  // (triton, l'intervalle du danger) qui tombe d'un demi-ton en s'eteignant.
  "menace-accord": () => {
    const voix = (f, desaccord) => {
      let phase = 0;
      return tampon(1.0, (t) => {
        phase += (TAU * f * desaccord * (1 - 0.06 * Math.min(1, t / 0.6))) / FREQ;
        return durcir(rauque(phase), 3) * frappe(t, 0.004, 0.3);
      });
    };
    return melanger(1.1, [
      [coupSourd(20261211), 0, 1],
      [voix(110, 1), 0.005, 0.55],
      [voix(155.56, 1.004), 0.005, 0.5],
      [voix(220, 0.996), 0.005, 0.3],
    ]);
  },

  // Menace, version 2 : un grondement qui monte en une demi-seconde et se
  // termine par le coup. La tension d'abord, la frappe ensuite.
  "menace-montee": () => {
    let phase = 0;
    const duree = 0.5;
    const grondement = tampon(duree, (t) => {
      const avance = t / duree;
      phase += (TAU * (55 + 75 * avance * avance)) / FREQ;
      const tremble = 0.7 + 0.3 * Math.sin(TAU * (14 + 30 * avance) * t);
      return durcir(rauque(phase, 18) * tremble, 2 + 4 * avance) * Math.pow(avance, 1.6) * Math.min(1, (duree - t) / 0.004);
    });
    return melanger(1.15, [
      [grondement, 0, 0.8],
      [coupSourd(11122026, 42), duree - 0.004, 1],
    ]);
  },

  // Menace, version 3 : deux battements de coeur graves, puis une note aigue
  // qui grince (deux frequences voisines qui frottent) : le frisson d'etre vu.
  "menace-frisson": () => {
    const battement = (graine) => coupSourd(graine, 52);
    const grince = tampon(0.75, (t) => {
      const enveloppe = Math.min(1, t / 0.02) * Math.exp(-t / 0.28);
      const vibrato = 1 + 0.004 * Math.sin(TAU * 7 * t);
      return (Math.sin(TAU * 1245 * vibrato * t) + Math.sin(TAU * 1319 * vibrato * t) + 0.4 * Math.sin(TAU * 2637 * t)) * enveloppe;
    });
    return melanger(1.25, [
      [battement(7), 0, 1],
      [battement(8), 0.2, 0.8],
      [grince, 0.38, 0.4],
    ]);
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
