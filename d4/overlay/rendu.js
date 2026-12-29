// Diablo 4 — Phase 3 : rendu de l'overlay.
//
// Tout vient du main par `window.riftOverlay` ; rien n'est fabriqué
// ici, et tout s'écrit par `textContent` — jamais de HTML assemblé.
// Tant que l'avertissement (DD7) n'est pas accepté, le main ne fournit
// que lui : cette page ne peut pas afficher les données avant.

"use strict";

(() => {
  const ORDRE_TIERS = ["S", "A", "B", "C", "D"];
  const racine = document.getElementById("racine");

  /** Classe affichée dans la grille ; retenue entre deux rendus. */
  let classeChoisie = null;

  /** Dernier verdict d'objet poussé par le main (Phase 4) ; affiché tel quel. */
  let verdictObjet = null;

  function element(balise, classe, texte) {
    const noeud = document.createElement(balise);
    if (classe) noeud.className = classe;
    if (texte !== undefined) noeud.textContent = texte;
    return noeud;
  }

  function pastilleTier(tier) {
    const pastille = element("span", "tier", tier);
    pastille.dataset.tier = tier;
    return pastille;
  }

  // ------------------------------------------------------------------
  // Vue avertissement (DD7) — la seule possible avant acceptation.
  // ------------------------------------------------------------------
  function rendreAvertissement(donnees) {
    racine.replaceChildren();
    const vue = element("section", "avertissement");
    vue.append(element("h1", null, "Avertissement — superposition Diablo IV"));
    vue.append(element("p", null, donnees.texteAvertissement));

    const boutons = element("div", "boutons");
    const accepter = element("button", "principal", "J'ai compris, activer");
    accepter.addEventListener("click", async () => {
      rendre(await window.riftOverlay.accepter());
    });
    const refuser = element("button", null, "Ne pas activer");
    refuser.addEventListener("click", () => {
      window.riftOverlay.refuser();
    });
    boutons.append(accepter, refuser);
    vue.append(boutons);
    racine.append(vue);
  }

  // ------------------------------------------------------------------
  // Vue panneau : build suivi + grille de tiers de la classe choisie.
  // ------------------------------------------------------------------
  function rendrePanneau(donnees) {
    document.body.classList.toggle("verrouille", donnees.verrouille === true);
    racine.replaceChildren();

    const catalogue = donnees.catalogue;
    const saison = catalogue && catalogue.ok ? catalogue.saison : null;

    // --- barre de prise et commandes ---
    const barre = element("header", "barre");
    barre.append(
      element("h1", null, saison ? `Diablo 4 — S${saison.saison.numero}` : "Diablo 4")
    );
    const commandes = element("div", "commandes");

    if (saison) {
      const choix = document.createElement("select");
      choix.title = "Classe de la grille de tiers";
      for (const classe of saison.classes) {
        const option = document.createElement("option");
        option.value = classe.id;
        option.textContent = classe.nom;
        choix.append(option);
      }
      if (classeChoisie) choix.value = classeChoisie;
      choix.addEventListener("change", () => {
        classeChoisie = choix.value;
        rendrePanneau(donnees);
      });
      commandes.append(choix);
    }

    const opacite = document.createElement("input");
    opacite.type = "range";
    opacite.min = "0.4";
    opacite.max = "1";
    opacite.step = "0.02";
    opacite.value = String(donnees.opacite ?? 0.92);
    opacite.title = "Opacité de la fenêtre";
    opacite.addEventListener("input", () => {
      window.riftOverlay.opacite(Number(opacite.value));
    });
    commandes.append(opacite);

    const verrou = element("button", null, "Verrouiller");
    verrou.title = "Clics traversants — déverrouillage par le raccourci clavier";
    verrou.addEventListener("click", () => {
      window.riftOverlay.verrouiller(true);
    });
    commandes.append(verrou);

    const masquer = element("button", null, "✕");
    masquer.title = "Masquer (le raccourci la ramène)";
    masquer.addEventListener("click", () => {
      window.riftOverlay.masquer();
    });
    commandes.append(masquer);

    barre.append(commandes);
    racine.append(barre);

    // --- contenu ---
    const contenu = element("div", "contenu");

    if (!saison) {
      const panne = element("section", "carte");
      panne.append(element("h2", null, "Données indisponibles"));
      panne.append(
        element(
          "p",
          "sourd",
          `La saison embarquée est illisible (${catalogue ? catalogue.motif : "inconnue"}).`
        )
      );
      contenu.append(panne);
      racine.append(contenu, pied(donnees));
      return;
    }

    // Volet affiché (DD10) : « saison » (tier list endgame) ou
    // « histoire » (builds de montée, joueurs hors saison). Mémorisé
    // par le main ; une valeur inattendue retombe sur « saison ».
    const voletChoisi = donnees.volet === "histoire" ? "histoire" : "saison";
    const voletDe = (l) => (l.volet === "histoire" ? "histoire" : "saison");

    const nomCompetence = new Map(saison.competences.map((c) => [c.id, c.nom]));
    const tierGrille = new Map(
      saison.tiersCompetences
        .filter((l) => voletDe(l) === "saison")
        .map((l) => [`${l.classe}/${l.competence}`, l.tier])
    );

    // Build suivi (choisi depuis l'application, écran /d4).
    const buildSuivi = donnees.buildActif
      ? saison.builds.find((b) => b.id === donnees.buildActif) ?? null
      : null;
    if (!classeChoisie) {
      classeChoisie = buildSuivi ? buildSuivi.classe : saison.classes[0].id;
    }

    const carteBuild = element("section", "carte");
    carteBuild.append(element("h2", null, "Build suivi"));
    if (buildSuivi) {
      const titre = element("div", "ligne");
      titre.append(pastilleTier(buildSuivi.tier));
      titre.append(element("span", "nom", buildSuivi.nom));
      carteBuild.append(titre);
      for (const ref of buildSuivi.competences) {
        const ligne = element("div", "ligne");
        const tier = ref.tier ?? tierGrille.get(`${buildSuivi.classe}/${ref.id}`);
        if (tier) ligne.append(pastilleTier(tier));
        ligne.append(element("span", "nom sourd", nomCompetence.get(ref.id) ?? ref.id));
        carteBuild.append(ligne);
      }
    } else {
      carteBuild.append(
        element("p", "sourd", "Aucun build suivi — choisis-le dans l'application, écran Diablo 4.")
      );
    }
    contenu.append(carteBuild);

    // Objet noté (Phase 4) : le verdict vient du main, qui l'a construit
    // depuis l'OCR et la notation — ici on ne fait qu'afficher, en
    // textContent, rien d'autre.
    const carteObjet = element("section", "carte");
    carteObjet.append(element("h2", null, "Objet visé"));
    if (verdictObjet) {
      const entete = element("div", "ligne");
      if (ORDRE_TIERS.includes(verdictObjet.verdict)) {
        entete.append(pastilleTier(verdictObjet.verdict));
        entete.append(element("span", "nom", "pour le build suivi"));
      } else {
        entete.append(
          element("span", "nom", verdictObjet.verdict === "illisible" ? "Illisible" : "Indisponible")
        );
      }
      carteObjet.append(entete);
      carteObjet.append(element("p", "sourd", String(verdictObjet.motif ?? "")));
      const trouves = Array.isArray(verdictObjet.correspondances)
        ? verdictObjet.correspondances
        : [];
      for (const correspondance of trouves) {
        carteObjet.append(
          element("p", "sourd", `✓ ${String(correspondance.ligne ?? correspondance.id ?? "")}`)
        );
      }
    } else {
      carteObjet.append(
        element(
          "p",
          "sourd",
          `Survole un objet et presse ${lisible((donnees.raccourcis ?? {}).noter)} : ` +
            "ses affixes sont comparés au build suivi."
        )
      );
    }
    contenu.append(carteObjet);

    // Grille de tiers de la classe choisie.
    const classe = saison.classes.find((c) => c.id === classeChoisie) ?? saison.classes[0];
    const carteGrille = element("section", "carte");
    carteGrille.append(
      element(
        "h2",
        null,
        voletChoisi === "histoire"
          ? `Montée (histoire) — ${classe.nom}`
          : `Tiers des compétences — ${classe.nom}`
      )
    );

    const choixVolet = document.createElement("select");
    choixVolet.className = "volet";
    choixVolet.title = "Volet affiché";
    for (const [valeur, libelle] of [
      ["saison", `Saison ${saison.saison.numero}`],
      ["histoire", "Histoire / Éternel"],
    ]) {
      const option = document.createElement("option");
      option.value = valeur;
      option.textContent = libelle;
      choixVolet.append(option);
    }
    choixVolet.value = voletChoisi;
    choixVolet.addEventListener("change", async () => {
      const reponse = await window.riftOverlay.volet(choixVolet.value);
      if (reponse && reponse.ok === true) {
        donnees.volet = reponse.volet;
        rendrePanneau(donnees);
      } else {
        choixVolet.value = voletChoisi; // demande refusée : rien ne change
      }
    });
    carteGrille.append(choixVolet);

    if (voletChoisi === "histoire") {
      carteGrille.append(
        element(
          "p",
          "sourd",
          "Builds de montée 1→70, pour la campagne et le royaume Éternel. " +
            "Endgame Éternel : la liste de saison s'applique, pouvoirs saisonniers en moins."
        )
      );
    }

    const lignes = saison.tiersCompetences
      .filter((l) => l.classe === classe.id && voletDe(l) === voletChoisi)
      .sort(
        (a, b) =>
          ORDRE_TIERS.indexOf(a.tier) - ORDRE_TIERS.indexOf(b.tier) ||
          (nomCompetence.get(a.competence) ?? "").localeCompare(
            nomCompetence.get(b.competence) ?? "",
            "fr"
          )
      );
    for (const ligneGrille of lignes) {
      const ligne = element("div", "ligne");
      ligne.append(pastilleTier(ligneGrille.tier));
      ligne.append(
        element("span", "nom", nomCompetence.get(ligneGrille.competence) ?? ligneGrille.competence)
      );
      carteGrille.append(ligne);
    }
    if (lignes.length === 0) {
      carteGrille.append(element("p", "sourd", "Aucune donnée pour ce volet."));
    }
    contenu.append(carteGrille);

    racine.append(contenu, pied(donnees));
  }

  function pied(donnees) {
    const raccourcis = donnees.raccourcis ?? {};
    const morceaux = [
      `${lisible(raccourcis.basculer)} : afficher/masquer`,
      `${lisible(raccourcis.verrouiller)} : verrouiller`,
    ];
    if (raccourcis.noter) morceaux.push(`${lisible(raccourcis.noter)} : noter l'objet`);
    return element("footer", "pied", morceaux.join(" · "));
  }

  function lisible(accelerateur) {
    return String(accelerateur ?? "").replace("CommandOrControl", "Ctrl");
  }

  function rendre(donnees) {
    if (!donnees || donnees.ok !== true) return; // émetteur refusé : rien à montrer
    racine.hidden = false;
    if (!donnees.avertissementAccepte) {
      document.body.classList.remove("verrouille");
      rendreAvertissement(donnees);
      return;
    }
    rendrePanneau(donnees);
  }

  async function actualiser() {
    rendre(await window.riftOverlay.donnees());
  }

  window.riftOverlay.surActualisation(actualiser);
  if (typeof window.riftOverlay.surVerdict === "function") {
    window.riftOverlay.surVerdict((verdict) => {
      verdictObjet = verdict && typeof verdict === "object" ? verdict : null;
      actualiser();
    });
  }
  actualiser();
})();
