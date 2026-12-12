/**
 * turmas-page.js
 * Renderização 100% dinâmica das páginas de listagem de turmas por oferta/matéria
 * e do catálogo de Aulas Extras a partir do MySQL via api/site-data.php (site-data-loader.js).
 *
 * Modos suportados via query string:
 *  - turmas.html?oferta=<ofertaId>   -> Lista turmas ativas da oferta (com suporte a aliases e prefixo, ex: the-maker)
 *  - turmas.html?materia=<materiaId> -> Lista turmas ativas de todas as ofertas vinculadas à matéria
 *  - turmas.html?extras=1            -> Catálogo dinâmico de Aulas Extras (equivale ao antigo turmas-extra.html)
 *  - turmas.html                     -> Catálogo geral de ofertas ativas
 */
(() => {
  "use strict";

  const CORE_CURRICULAR_IDS = new Set([
    "portugues",
    "matematica",
    "historia",
    "geografia",
    "ciencias",
  ]);

  const EXCLUDED_FROM_EXTRAS = new Set([
    ...CORE_CURRICULAR_IDS,
    "tutoria",
  ]);

  const LEGACY_ALIASES = {
    "fisica-quimica": "quimica-fisica",
    artes: "desenho-e-fe",
    extras: "extra",
  };

  const OFFER_TITLE_OVERRIDES = {
    ingles: "Inglês",
    portugues: "Português",
    matematica: "Matemática",
    historia: "História",
    geografia: "Geografia",
    ciencias: "Ciências e Fé",
    "quimica-fisica": "Introdução à Física e Química",
    "fisica-quimica": "Introdução à Física e Química",
    musica: "Música",
    espanhol: "Espanhol",
    hebraico: "Hebraico",
    xadrez: "Xadrez",
    tutoria: "Tutoria",
    "aprendendo-palavra": "Aprendendo a Palavra",
    "astronomia-e-fe": "Astronomia e Fé",
    "logica-crista": "Lógica Cristã",
    "culinaria-e-fe": "Culinária e Fé",
    "desenho-e-fe": "Desenho e Fé",
    "clube-adao": "Clube de Adão",
    "clube-eva": "Clube de Eva",
    "clube-leitura": "Clube da Leitura",
    "projeto-de-vida": "Projeto de Vida e Empreendedorismo",
    "the-maker": "The Maker",
    "the-maker-cientistas": "The Maker Cientistas",
  };

  const DAY_PLURAL = {
    1: "Segundas",
    2: "Terças",
    3: "Quartas",
    4: "Quintas",
    5: "Sextas",
    6: "Sábados",
    7: "Domingos",
  };

  const DAY_SHORT = {
    1: "Seg",
    2: "Ter",
    3: "Qua",
    4: "Qui",
    5: "Sex",
    6: "Sáb",
    7: "Dom",
  };

  function normalizeSlug(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  }

  function resolveAlias(slug) {
    const clean = normalizeSlug(slug);
    return LEGACY_ALIASES[clean] || clean;
  }

  function humanizeSlug(slug) {
    return String(slug || "")
      .split("-")
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  function formatDays(dias) {
    if (!Array.isArray(dias) || dias.length === 0) {
      return "A definir";
    }
    const unique = Array.from(
      new Set(
        dias
          .map((d) => parseInt(d, 10))
          .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
      )
    ).sort((a, b) => a - b);

    if (unique.length === 0) return "A definir";
    if (unique.length === 1) return DAY_PLURAL[unique[0]] || "A definir";
    if (unique.length === 2) {
      return `${DAY_PLURAL[unique[0]]} e ${DAY_PLURAL[unique[1]]}`;
    }
    const shorts = unique.map((d) => DAY_SHORT[d]);
    return `${shorts.slice(0, -1).join(", ")} e ${shorts[shorts.length - 1]}`;
  }

  function formatTime(rawTime) {
    const val = String(rawTime || "").trim();
    if (!val) return "A definir";
    const upper = val.toUpperCase();
    if (upper === "GRAV" || upper === "GRAVAÇÃO" || upper === "GRAVACAO" || upper === "GRAVADA" || upper === "GRAVADO") {
      return "GRAV";
    }
    const m = val.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      return `${m[1].padStart(2, "0")}:${m[2]}`;
    }
    return val;
  }

  function formatDurationPerDay(minutes) {
    const num = Number(minutes);
    if (!Number.isFinite(num) || num <= 0) return "A definir";
    return `${num} min/dia`;
  }

  function formatWeeklySubtitle(turmasList, materia, offerId) {
    if (offerId === "ingles") {
      return "Várias opções";
    }

    const weeklyLoads = new Set();
    turmasList.forEach((t) => {
      const dur = Number(t.duracaoMinutos);
      if (!Number.isFinite(dur) || dur <= 0) return;
      const daysCount = Array.isArray(t.dias) && t.dias.length > 0 ? t.dias.length : 1;
      weeklyLoads.add(dur * daysCount);
    });

    if (weeklyLoads.size > 1) {
      return "Várias opções";
    }

    let totalMinutes = weeklyLoads.size === 1 ? Array.from(weeklyLoads)[0] : null;
    if (!totalMinutes && materia && Number(materia.cargaSemanalMinutos) > 0) {
      totalMinutes = Number(materia.cargaSemanalMinutos);
    }

    if (totalMinutes) {
      if (totalMinutes < 60) return `${totalMinutes} min/Semana`;
      const hours = Math.floor(totalMinutes / 60);
      const rem = totalMinutes % 60;
      if (rem === 0) return `${hours}h/Semana`;
      return `${hours}h${String(rem).padStart(2, "0")}/Semana`;
    }

    if (turmasList.length === 1) return "1 turma";
    if (turmasList.length > 1) return `${turmasList.length} turmas`;
    return "Consulte horários";
  }

  function formatProfessorName(turma, professoresMap) {
    const prof = professoresMap.get(turma.professorId);
    if (!prof || prof.id === "a-definir" || !prof.nome) {
      return "A definir";
    }
    const rawTrat = String(prof.tratamento || "").trim();
    const isIngles = normalizeSlug(turma.ofertaId) === "ingles";

    let prefix = rawTrat;
    if (rawTrat === "Teacher") {
      prefix = isIngles ? "Teacher" : "Profª";
    } else if (rawTrat === "Professor") {
      prefix = "Prof.";
    } else if (rawTrat === "Professora") {
      prefix = "Profª";
    } else if (rawTrat === "Professor(a)") {
      prefix = "Prof.";
    }

    return prefix ? `${prefix} ${prof.nome}` : prof.nome;
  }

  function extractSingleGradeBadge(turma) {
    const pub = turma.publico || {};
    const combined = [pub.nivel, pub.rotulo].filter(Boolean).join(" ");
    if (!combined) return null;

    // Ignora faixas (ex: "2º a 5º ano", "6º a 9º ano") e complementos ("Adicional ao 5º ano")
    if (/\d+\s*[ºo°]\s+a\s+\d+\s*[ºo°]\s*ano/i.test(combined)) return null;
    if (/adicional\s+ao/i.test(combined)) return null;

    const matches = Array.from(combined.matchAll(/(\d{1,2})\s*[ºo°]\s*ano\b/gi));
    const uniqueGrades = Array.from(new Set(matches.map((m) => m[1])));
    if (uniqueGrades.length === 1) {
      return `${uniqueGrades[0]}º`;
    }
    return null;
  }

  function buildAudienceCell(turma, options = {}) {
    const { showOfferTag = false, offerShortLabel = "", isBasicSubject = false } = options;
    const td = document.createElement("td");
    td.className = "audience";

    const gradeBadge = extractSingleGradeBadge(turma);
    if (gradeBadge && (isBasicSubject || !showOfferTag || gradeBadge)) {
      // Exibe o selo numérico de série (1º, 3º, 5º, 7º, 9º) quando a turma for de um ano específico
      if (isBasicSubject || /^(1|3|5|7|9)º$/.test(gradeBadge)) {
        td.dataset.grade = gradeBadge;
      }
    }

    const pub = turma.publico || {};
    const rotulo = String(pub.rotulo || "").trim();
    const nivel = String(pub.nivel || "").trim();
    const idadeMin = pub.idadeMin != null && pub.idadeMin !== "" ? Number(pub.idadeMin) : null;
    const idadeMax = pub.idadeMax != null && pub.idadeMax !== "" ? Number(pub.idadeMax) : null;

    let line1 = "";
    let line2 = "";

    if (rotulo) {
      const splitMatch = rotulo.match(/^(.+?)\s+[–—-]\s+(.+)$/);
      if (splitMatch) {
        line1 = splitMatch[1].trim();
        line2 = `– ${splitMatch[2].trim()}`;
      } else {
        line1 = rotulo;
        if (nivel && !rotulo.toLowerCase().includes(nivel.toLowerCase())) {
          line2 = `– ${nivel}`;
        }
      }
    } else if (Number.isFinite(idadeMin) && Number.isFinite(idadeMax)) {
      line1 = `Crianças de ${idadeMin} a ${idadeMax} anos`;
      if (nivel) {
        line2 = `– ${nivel}`;
      }
    } else if (Number.isFinite(idadeMin)) {
      line1 = `A partir de ${idadeMin} anos`;
      if (nivel) {
        line2 = `– ${nivel}`;
      }
    } else if (Number.isFinite(idadeMax)) {
      line1 = `Até ${idadeMax} anos`;
      if (nivel) {
        line2 = `– ${nivel}`;
      }
    } else if (nivel) {
      line1 = nivel;
    } else if (offerShortLabel) {
      line1 = offerShortLabel;
    } else {
      line1 = "Público livre";
    }

    if (showOfferTag && offerShortLabel && !line1.toLowerCase().includes(offerShortLabel.toLowerCase())) {
      const tag = document.createElement("span");
      tag.className = "turmas-offer-tag";
      tag.textContent = offerShortLabel;
      td.append(tag, document.createElement("br"));
    }

    td.append(document.createTextNode(line1));
    if (line2) {
      td.append(document.createElement("br"), document.createTextNode(line2));
    }

    return td;
  }

  function stripCommonPrefix(offerName, groupTitle) {
    const name = String(offerName || "").trim();
    const prefix = String(groupTitle || "").trim();
    if (!prefix) return name;
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stripped = name.replace(new RegExp(`^${escaped}\\s*[-–—:]?\\s*`, "i"), "").trim();
    if (!stripped) return name;
    return stripped.charAt(0).toUpperCase() + stripped.slice(1);
  }

  function getOfferDisplayName(offer, fallbackSlug) {
    const slug = normalizeSlug(offer?.id || fallbackSlug);
    const dbName = String(offer?.nome || "").trim();
    if (dbName) {
      return dbName;
    }
    return OFFER_TITLE_OVERRIDES[slug] || humanizeSlug(slug) || "Turmas";
  }

  function loadData() {
    if (typeof window.loadSiteData === "function") {
      return window.loadSiteData();
    }
    return fetch("api/site-data.php?action=latest&t=" + Date.now(), { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("Falha ao carregar os dados do banco de dados.");
        return res.json();
      })
      .then((payload) => {
        if (!payload || !payload.sucesso || !payload.data) {
          throw new Error((payload && payload.erro) || "Resposta inválida da API.");
        }
        return payload.data;
      });
  }

  function setScreenMode(mode) {
    const screen = document.getElementById("turmas-screen");
    if (!screen) return;
    if (mode === "catalog") {
      screen.className = "screen subject-screen";
    } else {
      screen.className = "screen english-screen";
    }
  }

  function setObservationsVisible(visible) {
    const obsWrap = document.getElementById("turmas-obs-wrap");
    if (obsWrap) {
      obsWrap.style.display = visible ? "" : "none";
    }
  }

  function renderError(title, message) {
    setScreenMode("table");
    document.title = `${title} | Conectados na Verdade`;
    const root = document.getElementById("turmas-root");
    if (!root) return;
    root.replaceChildren();

    const card = document.createElement("section");
    card.className = "english-list-card";

    const h1 = document.createElement("h1");
    h1.textContent = title;

    const status = document.createElement("div");
    status.className = "turmas-status is-error";
    status.textContent = message;

    card.append(h1, status);
    root.append(card);
  }

  function createOfferActionCard(offer, subtitleText) {
    const a = document.createElement("a");
    a.className = "subject-action";
    a.href = `turmas.html?oferta=${encodeURIComponent(offer.id)}`;

    const iconWrap = document.createElement("b");
    iconWrap.className = "subject-icon";
    const img = document.createElement("img");
    img.src = "assets/icons/book.png";
    img.alt = "";
    iconWrap.append(img);

    const textWrap = document.createElement("span");
    const em = document.createElement("em");
    em.textContent = getOfferDisplayName(offer, offer.id);
    const p = document.createElement("p");
    p.textContent = subtitleText;
    textWrap.append(em, p);

    a.append(iconWrap, textWrap);
    return a;
  }

  function renderCatalog(data, options = {}) {
    const { extrasOnly = true } = options;
    setScreenMode("catalog");
    setObservationsVisible(true);

    const titleText = extrasOnly ? "Aulas Extras" : "Todas as Matérias";
    document.title = `${titleText} | Conectados na Verdade`;

    const root = document.getElementById("turmas-root");
    if (!root) return;
    root.replaceChildren();

    const activeTurmas = (data.turmas || []).filter((t) => t && t.ativo !== false);
    const turmasByOffer = new Map();
    activeTurmas.forEach((t) => {
      const key = normalizeSlug(t.ofertaId);
      if (!key) return;
      if (!turmasByOffer.has(key)) turmasByOffer.set(key, []);
      turmasByOffer.get(key).push(t);
    });

    const materiasById = new Map();
    (data.materias || []).forEach((m) => {
      if (m && m.id) materiasById.set(normalizeSlug(m.id), m);
    });

    // Combina ofertas cadastradas ativas + turmas ativas cujo ofertaId foi renomeado
    // (ex: turmas ainda apontando para "ingles", "espanhol", "musica" enquanto ofertas foram subdivididas)
    const offersBySlug = new Map();
    const activeOfferSlugs = new Set();
    (data.ofertas || []).forEach((o) => {
      if (!o || !o.id || o.ativo === false) return;
      const slug = normalizeSlug(o.id);
      offersBySlug.set(slug, o);
      activeOfferSlugs.add(slug);
    });

    const isKnownMateriaOrParent = (slug) => {
      if (materiasById.has(slug)) return true;
      for (const m of materiasById.values()) {
        const mSlug = normalizeSlug(m.id);
        if (mSlug.startsWith(`${slug}-`) || mSlug === slug) return true;
        if (Array.isArray(m.ofertaIds) && m.ofertaIds.some((oid) => normalizeSlug(oid) === slug)) {
          return true;
        }
      }
      for (const activeSlug of activeOfferSlugs) {
        if (activeSlug.startsWith(`${slug}-`)) return true;
      }
      return false;
    };

    turmasByOffer.forEach((list, slug) => {
      if (!offersBySlug.has(slug) && isKnownMateriaOrParent(slug)) {
        const mat = materiasById.get(slug);
        offersBySlug.set(slug, {
          id: list[0].ofertaId,
          nome: String(mat?.nome || "").trim() || OFFER_TITLE_OVERRIDES[slug] || humanizeSlug(slug),
          materiaId: mat?.id || slug,
          ativo: true,
        });
      }
    });

    const allActiveOffers = Array.from(offersBySlug.values()).filter((o) => {
      const slug = normalizeSlug(o.id);
      const tList = turmasByOffer.get(slug) || [];
      return tList.length > 0;
    });

    const sortPtBr = (a, b) =>
      getOfferDisplayName(a, a.id).localeCompare(getOfferDisplayName(b, b.id), "pt-BR", {
        sensitivity: "base",
      });

    const card = document.createElement("section");
    card.className = "subject-card";

    const header = document.createElement("header");
    header.className = "subject-heading";

    const logoWrap = document.createElement("div");
    logoWrap.className = "online-mark";
    const logoImg = document.createElement("img");
    logoImg.src = "assets/img/logo_conectados.png";
    logoImg.alt = "";
    logoWrap.append(logoImg);

    const h1 = document.createElement("h1");
    h1.textContent = titleText;

    const brandSpan = document.createElement("span");
    const brandBold = document.createElement("b");
    brandBold.textContent = "Conectados na Verdade";
    brandSpan.append(brandBold);

    header.append(logoWrap, h1, brandSpan);
    card.append(header);

    const nav = document.createElement("nav");
    nav.className = "subject-actions";
    nav.setAttribute("aria-label", "Opções de matérias");

    if (extrasOnly) {
      const extraOffers = allActiveOffers
        .filter((o) => !EXCLUDED_FROM_EXTRAS.has(normalizeSlug(o.id)))
        .sort(sortPtBr);

      if (extraOffers.length === 0) {
        const empty = document.createElement("div");
        empty.className = "turmas-status";
        empty.textContent = "Nenhuma aula extra ativa encontrada no momento.";
        card.append(empty);
      } else {
        extraOffers.forEach((offer) => {
          const slug = normalizeSlug(offer.id);
          const tList = turmasByOffer.get(slug) || [];
          const materia = materiasById.get(normalizeSlug(offer.materiaId));
          const subtitle = formatWeeklySubtitle(tList, materia, slug);
          nav.append(createOfferActionCard(offer, subtitle));
        });
        card.append(nav);
      }
    } else {
      const curricular = allActiveOffers
        .filter((o) => CORE_CURRICULAR_IDS.has(normalizeSlug(o.id)))
        .sort(sortPtBr);
      const extras = allActiveOffers
        .filter((o) => !EXCLUDED_FROM_EXTRAS.has(normalizeSlug(o.id)))
        .sort(sortPtBr);
      const tutoria = allActiveOffers
        .filter((o) => normalizeSlug(o.id) === "tutoria")
        .sort(sortPtBr);

      const appendGroup = (label, list) => {
        if (list.length === 0) return;
        const heading = document.createElement("p");
        heading.className = "turmas-catalog-section-title";
        heading.textContent = label;
        card.append(heading);

        const groupNav = document.createElement("nav");
        groupNav.className = "subject-actions";
        groupNav.setAttribute("aria-label", label);
        list.forEach((offer) => {
          const slug = normalizeSlug(offer.id);
          const tList = turmasByOffer.get(slug) || [];
          const materia = materiasById.get(normalizeSlug(offer.materiaId));
          const subtitle = formatWeeklySubtitle(tList, materia, slug);
          groupNav.append(createOfferActionCard(offer, subtitle));
        });
        card.append(groupNav);
      };

      if (allActiveOffers.length === 0) {
        const empty = document.createElement("div");
        empty.className = "turmas-status";
        empty.textContent = "Nenhuma turma ativa cadastrada no momento.";
        card.append(empty);
      } else {
        appendGroup("Matérias Curriculares", curricular);
        appendGroup("Aulas Extras", extras);
        appendGroup("Tutoria", tutoria);
      }
    }

    root.append(card);
  }

  function buildEffectiveOffersIndex(data) {
    const ofertas = Array.isArray(data.ofertas) ? data.ofertas : [];
    const turmas = Array.isArray(data.turmas) ? data.turmas : [];
    const materias = Array.isArray(data.materias) ? data.materias : [];

    const bySlug = new Map();
    ofertas.forEach((o) => {
      if (!o || !o.id || o.ativo === false) return;
      bySlug.set(normalizeSlug(o.id), o);
    });

    // Inclui também ofertaIds presentes em turmas ativas mesmo que a oferta tenha sido renomeada no painel
    turmas.forEach((t) => {
      if (!t || t.ativo === false || !t.ofertaId) return;
      const slug = normalizeSlug(t.ofertaId);
      if (!slug || bySlug.has(slug)) return;
      const mat = materias.find(
        (m) =>
          normalizeSlug(m.id) === slug ||
          (Array.isArray(m.ofertaIds) && m.ofertaIds.some((oid) => normalizeSlug(oid) === slug))
      );
      bySlug.set(slug, {
        id: t.ofertaId,
        nome: String(mat?.nome || "").trim() || OFFER_TITLE_OVERRIDES[slug] || humanizeSlug(slug),
        materiaId: mat?.id || slug,
        ativo: true,
        fromTurmas: true,
      });
    });

    return Array.from(bySlug.values());
  }

  function resolveTargetSelection(data, ofertaParam, materiaParam) {
    const effectiveOffers = buildEffectiveOffersIndex(data);
    const materias = Array.isArray(data.materias) ? data.materias : [];

    if (ofertaParam) {
      const rawSlug = normalizeSlug(ofertaParam);
      const slug = resolveAlias(rawSlug);

      const exactOffer = effectiveOffers.find((o) => normalizeSlug(o.id) === slug);
      const matchingMaterias = materias.filter((m) => {
        const mSlug = normalizeSlug(m.id);
        return mSlug === slug || mSlug.startsWith(`${slug}-`);
      });

      const prefixedOffers = effectiveOffers.filter((o) => {
        const oid = normalizeSlug(o.id);
        return oid.startsWith(`${slug}-`);
      });

      const materiaLinkedOffers = [];
      matchingMaterias.forEach((mat) => {
        collectOffersForMateria(mat, effectiveOffers).forEach((o) => {
          materiaLinkedOffers.push(o);
        });
      });

      // Se houver oferta exata E ela não for um agrupador pai (ou seja, é uma sub-oferta específica sem filhos)
      const isLeafExactOffer =
        Boolean(exactOffer) &&
        !exactOffer.fromTurmas &&
        prefixedOffers.length === 0 &&
        materiaLinkedOffers.every((o) => normalizeSlug(o.id) === slug);

      if (isLeafExactOffer) {
        return {
          title: getOfferDisplayName(exactOffer, slug),
          offers: [exactOffer],
          primarySlug: slug,
          isGrouped: false,
        };
      }

      // Caso contrário (oferta base/pai, ou oferta cujo ID foi subdividido no painel),
      // agrega a oferta exata + ofertas vinculadas à matéria + sub-ofertas com o mesmo prefixo
      const combinedBySlug = new Map();
      if (exactOffer) combinedBySlug.set(normalizeSlug(exactOffer.id), exactOffer);
      materiaLinkedOffers.forEach((o) => combinedBySlug.set(normalizeSlug(o.id), o));
      prefixedOffers.forEach((o) => combinedBySlug.set(normalizeSlug(o.id), o));

      const combined = Array.from(combinedBySlug.values());
      if (combined.length > 0) {
        const exactMateria = matchingMaterias.find((m) => normalizeSlug(m.id) === slug);
        const title =
          (exactOffer && !exactOffer.fromTurmas ? getOfferDisplayName(exactOffer, slug) : null) ||
          String(exactMateria?.nome || "").trim() ||
          OFFER_TITLE_OVERRIDES[slug] ||
          humanizeSlug(slug);
        return {
          title,
          offers: combined,
          primarySlug: slug,
          isGrouped: combined.length > 1,
        };
      }

      return {
        title: OFFER_TITLE_OVERRIDES[slug] || humanizeSlug(slug) || "Turmas",
        offers: [{ id: slug, nome: OFFER_TITLE_OVERRIDES[slug] || humanizeSlug(slug), ativo: true }],
        primarySlug: slug,
        isGrouped: false,
        notFoundInCatalog: true,
      };
    }

    if (materiaParam) {
      const slug = resolveAlias(materiaParam);
      const matchingMateria = materias.find((m) => normalizeSlug(m.id) === slug);
      if (matchingMateria) {
        const linked = collectOffersForMateria(matchingMateria, effectiveOffers);
        return {
          title:
            String(matchingMateria.nome || "").trim() ||
            OFFER_TITLE_OVERRIDES[slug] ||
            humanizeSlug(slug),
          offers: linked.length > 0 ? linked : [{ id: matchingMateria.id, nome: matchingMateria.nome, ativo: true }],
          primarySlug: slug,
          isGrouped: linked.length > 1,
        };
      }

      // Fallback: tenta resolver como oferta caso tenham passado o id da oferta em ?materia=
      return resolveTargetSelection(data, materiaParam, null);
    }

    return null;
  }

  function collectOffersForMateria(materia, ofertas) {
    const matSlug = normalizeSlug(materia.id);
    const listedIds = new Set(
      (Array.isArray(materia.ofertaIds) ? materia.ofertaIds : []).map(normalizeSlug)
    );

    const matchedBySlug = new Map();
    ofertas.forEach((o) => {
      if (!o || o.ativo === false) return;
      const oSlug = normalizeSlug(o.id);
      const oMatSlug = normalizeSlug(o.materiaId);
      if (
        oMatSlug === matSlug ||
        listedIds.has(oSlug) ||
        oSlug === matSlug ||
        oSlug.startsWith(`${matSlug}-`)
      ) {
        matchedBySlug.set(oSlug, o);
      }
    });

    return Array.from(matchedBySlug.values());
  }

  function renderTurmasTable(data, selection) {
    setScreenMode("table");
    const isTutoria = selection.primarySlug === "tutoria";
    setObservationsVisible(!isTutoria);

    const displayTitle = selection.title;
    document.title = `Turmas de ${displayTitle} | Conectados na Verdade`;

    const root = document.getElementById("turmas-root");
    if (!root) return;
    root.replaceChildren();

    const professoresMap = new Map();
    (data.professores || []).forEach((p) => {
      if (p && p.id) professoresMap.set(p.id, p);
    });

    const offerMapBySlug = new Map();
    selection.offers.forEach((o) => {
      offerMapBySlug.set(normalizeSlug(o.id), o);
    });

    const allMatchedTurmas = (data.turmas || []).filter((t) => {
      if (!t || t.ativo === false) return false;
      return offerMapBySlug.has(normalizeSlug(t.ofertaId));
    });

    const card = document.createElement("section");
    card.className = "english-list-card";

    const h1 = document.createElement("h1");
    h1.append(
      document.createTextNode("Opções de turmas"),
      document.createElement("br"),
      document.createTextNode(displayTitle)
    );
    card.append(h1);

    // Se houver múltiplas ofertas agrupadas com turmas, exibe filtro rápido opcional
    const offersWithTurmas = selection.offers.filter((o) =>
      allMatchedTurmas.some((t) => normalizeSlug(t.ofertaId) === normalizeSlug(o.id))
    );

    let activeSubOfferFilter = "all";

    const tableContainer = document.createElement("div");

    const isBasicSubject = CORE_CURRICULAR_IDS.has(selection.primarySlug);
    const isIngles = selection.primarySlug === "ingles";

    const drawTable = () => {
      tableContainer.replaceChildren();

      const visibleTurmas =
        activeSubOfferFilter === "all"
          ? allMatchedTurmas
          : allMatchedTurmas.filter(
              (t) => normalizeSlug(t.ofertaId) === activeSubOfferFilter
            );

      if (visibleTurmas.length === 0) {
        const empty = document.createElement("div");
        empty.className = "turmas-status";
        empty.textContent = selection.notFoundInCatalog
          ? "Esta matéria ainda não possui turmas ativas cadastradas."
          : "Nenhuma turma ativa disponível no momento para esta matéria.";

        const btnWrap = document.createElement("div");
        btnWrap.className = "turmas-empty-actions";
        const backExtras = document.createElement("a");
        backExtras.className = "schedule-cta";
        backExtras.href = "turmas.html?extras=1";
        backExtras.textContent = "Ver opções de Aulas Extras";
        btnWrap.append(backExtras);
        empty.append(btnWrap);

        tableContainer.append(empty);
        return;
      }

      const table = document.createElement("table");
      table.className = "english-list";

      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      const headers = [
        "Público / nível",
        "Horário",
        isIngles ? "Teacher" : "Professor",
        "Duração",
        "Dias",
      ];
      headers.forEach((label) => {
        const th = document.createElement("th");
        th.textContent = label;
        headRow.append(th);
      });
      thead.append(headRow);
      table.append(thead);

      const tbody = document.createElement("tbody");
      const showSubOfferTags = selection.isGrouped && activeSubOfferFilter === "all" && offersWithTurmas.length > 1;

      visibleTurmas.forEach((turma) => {
        const tr = document.createElement("tr");
        const targetHref = `professor-turma.html?turma=${encodeURIComponent(turma.id)}`;
        tr.dataset.href = targetHref;
        tr.tabIndex = 0;
        tr.setAttribute("role", "link");

        const offerObj = offerMapBySlug.get(normalizeSlug(turma.ofertaId));
        const offerShortLabel = offerObj
          ? stripCommonPrefix(offerObj.nome, displayTitle)
          : "";

        const tdAudience = buildAudienceCell(turma, {
          showOfferTag: showSubOfferTags,
          offerShortLabel,
          isBasicSubject,
        });

        const tdTime = document.createElement("td");
        tdTime.className = "time";
        const formattedTime = formatTime(turma.horaInicio);
        tdTime.textContent = formattedTime;

        const tdProf = document.createElement("td");
        tdProf.textContent = formatProfessorName(turma, professoresMap);

        const tdDur = document.createElement("td");
        tdDur.textContent = formatDurationPerDay(turma.duracaoMinutos);

        const tdDays = document.createElement("td");
        tdDays.textContent = formatDays(turma.dias);

        const audienceLabel = tdAudience.textContent.replace(/\s+/g, " ").trim();
        tr.setAttribute(
          "aria-label",
          `Ver detalhes da turma ${audienceLabel}${formattedTime && formattedTime !== "A definir" ? `, às ${formattedTime}` : ""}`
        );

        const openRow = () => {
          window.location.href = targetHref;
        };
        tr.addEventListener("click", openRow);
        tr.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openRow();
          }
        });

        tr.append(tdAudience, tdTime, tdProf, tdDur, tdDays);
        tbody.append(tr);
      });

      table.append(tbody);
      tableContainer.append(table);
    };

    if (offersWithTurmas.length > 1) {
      const filterNav = document.createElement("div");
      filterNav.className = "turmas-subfilter";
      filterNav.setAttribute("role", "group");
      filterNav.setAttribute("aria-label", "Filtrar turmas");

      const buttons = [];
      const addFilterBtn = (value, label) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        if (value === activeSubOfferFilter) btn.classList.add("is-active");
        btn.addEventListener("click", () => {
          activeSubOfferFilter = value;
          buttons.forEach((b) => b.classList.toggle("is-active", b === btn));
          drawTable();
        });
        buttons.push(btn);
        filterNav.append(btn);
      };

      addFilterBtn("all", "Todas");
      offersWithTurmas.forEach((o) => {
        addFilterBtn(normalizeSlug(o.id), stripCommonPrefix(o.nome, displayTitle));
      });

      card.append(filterNav);
    }

    drawTable();
    card.append(tableContainer);
    root.append(card);
  }

  async function init() {
    try {
      const data = await loadData();
      const params = new URLSearchParams(window.location.search);
      const ofertaParam = params.get("oferta");
      const materiaParam = params.get("materia");
      const extrasParam = params.get("extras");

      const normalizedOferta = resolveAlias(ofertaParam);

      if (
        extrasParam === "1" ||
        extrasParam === "true" ||
        normalizedOferta === "extra"
      ) {
        renderCatalog(data, { extrasOnly: true });
        return;
      }

      if (!ofertaParam && !materiaParam) {
        renderCatalog(data, { extrasOnly: false });
        return;
      }

      const selection = resolveTargetSelection(data, ofertaParam, materiaParam);
      if (!selection) {
        renderCatalog(data, { extrasOnly: false });
        return;
      }

      renderTurmasTable(data, selection);
    } catch (err) {
      console.error(err);
      const message =
        window.location.protocol === "file:"
          ? "A leitura do banco de dados requer abrir o site via servidor HTTP/PHP (não diretamente por file://)."
          : err && err.message
            ? err.message
            : "Não foi possível carregar as turmas do banco de dados agora.";
      renderError("Turmas indisponíveis", message);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
