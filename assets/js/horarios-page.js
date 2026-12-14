/**
 * horarios-page.js
 * Renderização dinâmica da grade de horários por série (1º, 3º, 5º, 7º, 9º ano e Adultos)
 * a partir do banco de dados MySQL via api/site-data.php (site-data-loader.js).
 *
 * Modelo 100% explícito (`turmas.series`):
 *  1. Exibe na grade de cada série exclusivamente as turmas ativas (com oferta ativa,
 *     horário e dias definidos) explicitamente vinculadas àquela série via `turma.series`
 *     (`turmas.series_json` no MySQL, editável no painel administrativo).
 *  2. Zero adivinhação por texto/regex e zero blocos fixos (hardcoded) de Inglês ou
 *     Aulas Extras — a grade reflete fielmente o que estiver configurado no banco.
 *  3. Gera dinamicamente as colunas de dias da semana conforme os dias presentes.
 *  4. Links apontam dinamicamente para a página unificada de turmas (`turmas.html?oferta=...`).
 */
(() => {
  "use strict";

  const DAY_NAMES = {
    1: "Segunda",
    2: "Terça",
    3: "Quarta",
    4: "Quinta",
    5: "Sexta",
    6: "Sábado",
    7: "Domingo",
  };

  const DAY_SHORT_NAMES = {
    1: "Seg",
    2: "Ter",
    3: "Qua",
    4: "Qui",
    5: "Sex",
    6: "Sáb",
    7: "Dom",
  };

  const DYNAMIC_EXTRA_COLOR_CLASSES = [
    "class-extra-1",
    "class-extra-2",
    "class-extra-4",
    "class-extra-5",
    "class-extra-6",
    "class-extra-7",
    "class-extra-8",
  ];

  function pickDynamicColorClass(offerId) {
    const str = String(offerId || "");
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return DYNAMIC_EXTRA_COLOR_CLASSES[hash % DYNAMIC_EXTRA_COLOR_CLASSES.length];
  }

  function resolveDynamicRoute(rawRoute, offerId) {
    const cleanId = String(offerId || "").trim().toLowerCase();
    if (cleanId === "extra" || cleanId === "extras") {
      return "turmas.html?extras=1";
    }

    const route = String(rawRoute || "").trim();
    if (route) {
      if (/^(https?:|mailto:|tel:)/i.test(route)) {
        return route;
      }
      if (/^turmas\.html(\?|$)/i.test(route) || /^professor-turma\.html(\?|$)/i.test(route)) {
        return route;
      }
      // Converte rotas legadas estáticas (ex: turmas/turmas-xxx.html ou turmas/_turmas-xxx.html)
      // para a página dinâmica unificada, evitando 404 para ofertas novas ou existentes.
      const legacyTurmasMatch = route.match(/(?:^|\/)_?turmas-([^/?#]+)\.html$/i);
      if (legacyTurmasMatch) {
        const legacySlug = legacyTurmasMatch[1].toLowerCase();
        if (legacySlug === "extra" || legacySlug === "extras") {
          return "turmas.html?extras=1";
        }
        if (cleanId) {
          return `turmas.html?oferta=${encodeURIComponent(cleanId)}`;
        }
        return `turmas.html?oferta=${encodeURIComponent(legacySlug)}`;
      }
      if (!/^(?:turmas|materias)\//i.test(route)) {
        return route;
      }
    }

    if (cleanId) {
      return `turmas.html?oferta=${encodeURIComponent(cleanId)}`;
    }
    return "turmas.html?extras=1";
  }

  const OFFER_DISPLAY = {
    ingles: {
      label: "Inglês",
      cssClass: "class-english",
      defaultRoute: "turmas.html?oferta=ingles",
    },
    portugues: {
      label: "Português",
      cssClass: "class-portuguese",
      defaultRoute: "turmas.html?oferta=portugues",
    },
    matematica: {
      label: "Matemática",
      cssClass: "class-math",
      defaultRoute: "turmas.html?oferta=matematica",
    },
    historia: {
      label: "História",
      cssClass: "class-history",
      defaultRoute: "turmas.html?oferta=historia",
    },
    geografia: {
      label: "Geografia",
      cssClass: "class-geography",
      defaultRoute: "turmas.html?oferta=geografia",
    },
    ciencias: {
      label: "Ciências e Fé",
      cssClass: "class-science",
      defaultRoute: "turmas.html?oferta=ciencias",
    },
    "quimica-fisica": {
      label: "Química/\nFísica",
      cssClass: "class-physics",
      defaultRoute: "turmas.html?oferta=quimica-fisica",
    },
    extra: {
      label: "Opções de Aulas Extras",
      cssClass: "class-extra-3",
      defaultRoute: "turmas.html?extras=1",
    },
    extras: {
      label: "Opções de Aulas Extras",
      cssClass: "class-extra-3",
      defaultRoute: "turmas.html?extras=1",
    },
    tutoria: {
      label: "Tutoria",
      cssClass: "class-tutoring",
      defaultRoute: "turmas.html?oferta=tutoria",
    },
    "aprendendo-palavra": {
      label: "Aprendendo a Palavra",
      cssClass: "class-extra-1",
      defaultRoute: "turmas.html?oferta=aprendendo-palavra",
    },
    "astronomia-e-fe": {
      label: "Astronomia e Fé",
      cssClass: "class-extra-4",
      defaultRoute: "turmas.html?oferta=astronomia-e-fe",
    },
    espanhol: {
      label: "Espanhol",
      cssClass: "class-espanhol",
      defaultRoute: "turmas.html?oferta=espanhol",
    },
    hebraico: {
      label: "Hebraico",
      cssClass: "class-hebraico",
      defaultRoute: "turmas.html?oferta=hebraico",
    },
    musica: {
      label: "Música",
      cssClass: "class-extra-8",
      defaultRoute: "turmas.html?oferta=musica",
    },
    "clube-leitura": {
      label: "Clube da Leitura",
      cssClass: "class-extra-6",
      defaultRoute: "turmas.html?oferta=clube-leitura",
    },
    "book-club": {
      label: "Book Club",
      cssClass: "class-extra-6",
      defaultRoute: "turmas.html?oferta=book-club",
    },
    "clube-adao": {
      label: "Clube de Adão",
      cssClass: "class-extra-7",
      defaultRoute: "turmas.html?oferta=clube-adao",
    },
    "clube-eva": {
      label: "Clube de Eva",
      cssClass: "class-extra-1",
      defaultRoute: "turmas.html?oferta=clube-eva",
    },
    latim: {
      label: "Latim",
      cssClass: "class-extra-4",
      defaultRoute: "turmas.html?oferta=latim",
    },
    robotica: {
      label: "Robótica",
      cssClass: "class-extra-5",
      defaultRoute: "turmas.html?oferta=robotica",
    },
    xadrez: {
      label: "Xadrez",
      cssClass: "class-extra-6",
      defaultRoute: "turmas.html?oferta=xadrez",
    },
    "projeto-de-vida": {
      label: "Projeto de Vida",
      cssClass: "class-extra-7",
      defaultRoute: "turmas.html?oferta=projeto-de-vida",
    },
    "desenho-e-fe": {
      label: "Desenho e Fé",
      cssClass: "class-extra-1",
      defaultRoute: "turmas.html?oferta=desenho-e-fe",
    },
    "culinaria-e-fe": {
      label: "Culinária e Fé",
      cssClass: "class-extra-2",
      defaultRoute: "turmas.html?oferta=culinaria-e-fe",
    },
    "logica-crista": {
      label: "Lógica Cristã",
      cssClass: "class-extra-4",
      defaultRoute: "turmas.html?oferta=logica-crista",
    },
    "the-maker-cientistas": {
      label: "The Maker Cientistas",
      cssClass: "class-extra-4",
      defaultRoute: "turmas.html?oferta=the-maker-cientistas",
    },
    "the-maker-exploradores": {
      label: "The Maker Exploradores",
      cssClass: "class-extra-4",
      defaultRoute: "turmas.html?oferta=the-maker-exploradores",
    },
    "the-maker-investigadores": {
      label: "The Maker Investigadores",
      cssClass: "class-extra-4",
      defaultRoute: "turmas.html?oferta=the-maker-investigadores",
    },
  };

  const DEFAULT_SERIES = [
    {
      id: "1-ano",
      nome: "1º ano",
      idadeMin: 5,
      idadeMax: 7,
      observacao: "",
      ctas: [
        {
          href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#6",
          text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências e fé, história e geografia.",
        },
        {
          href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/1/index.html",
          text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências e fé, história e geografia",
        },
      ],
    },
    {
      id: "3-ano",
      nome: "3º ano",
      idadeMin: 7,
      idadeMax: 9,
      observacao: "crianças alfabetizadas",
      ctas: [
        {
          href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#8",
          text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências e fé, história e geografia.",
        },
        {
          href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/3/index.html",
          text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências e fé, história e geografia",
        },
      ],
    },
    {
      id: "5-ano",
      nome: "5º ano",
      idadeMin: 9,
      idadeMax: 11,
      observacao: "",
      ctas: [
        {
          href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#10",
          text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências e fé, história e geografia.",
        },
        {
          href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/5/index.html",
          text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências e fé, história e geografia",
        },
      ],
    },
    {
      id: "7-ano",
      nome: "7º ano",
      idadeMin: 11,
      idadeMax: 13,
      observacao: "",
      ctas: [
        {
          href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#15",
          text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências e fé, história e geografia.",
        },
        {
          href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/7/index.html",
          text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências e fé, história e geografia",
        },
      ],
    },
    {
      id: "9-ano",
      nome: "9º ano",
      idadeMin: 13,
      idadeMax: 16,
      observacao: "",
      ctas: [
        {
          href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#17",
          text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências, história e geografia.",
        },
        {
          href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/9/index.html",
          text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências, história e geografia",
        },
      ],
    },
    {
      id: "adultos",
      isAdultos: true,
      nome: "Adultos",
      kickerLabel: "Adolescentes e Adultos",
      pageTitle: "Horários Adultos",
      idadeMin: null,
      idadeMax: null,
      observacao: "",
      ctas: [],
    },
  ];

  const state = {
    siteData: null,
    seriesList: [],
    currentSerieId: null,
  };

  function normalizeSerieId(raw) {
    if (!raw) return null;
    const cleaned = String(raw)
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const numMatch = cleaned.match(/^(\d{1,2})(?:[oº°]?\s*-?\s*ano)?$/);
    if (numMatch) {
      return `${numMatch[1]}-ano`;
    }
    const slug = cleaned.replace(/[^a-z0-9-]+/g, "-").replace(/(^-|-$)/g, "");
    if (
      slug === "adulto" ||
      slug === "adultos" ||
      slug === "adolescentes-e-adultos" ||
      slug === "adultos-e-adolescentes"
    ) {
      return "adultos";
    }
    return slug;
  }

  function normalizeTimeKey(rawTime) {
    const val = String(rawTime || "").trim().toUpperCase();
    if (!val) return "";
    const plain = val.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (
      plain === "GRAV" ||
      plain === "GRAVADA" ||
      plain === "GRAVADO" ||
      plain === "GRAVACAO"
    ) {
      return "GRAV";
    }
    if (plain === "AO VIVO" || plain === "AOVIVO") {
      return "AO VIVO";
    }
    const m = val.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      return `${m[1].padStart(2, "0")}:${m[2]}`;
    }
    return val;
  }

  function formatTimeDisplay(timeKey) {
    if (timeKey === "GRAV") return "GRAV";
    if (timeKey === "AO VIVO") return "AO VIVO";
    const m = String(timeKey).match(/^0(\d:\d{2})$/);
    return m ? m[1] : timeKey;
  }

  function getTimeSortValue(timeKey) {
    if (timeKey === "GRAV") {
      return 14 * 60;
    }
    if (timeKey === "AO VIVO") {
      return 14 * 60 + 30;
    }
    const m = String(timeKey).match(/^(\d{2}):(\d{2})$/);
    if (m) {
      return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    }
    return 9999;
  }

  function formatDuration(minutes) {
    const num = Number(minutes);
    if (!Number.isFinite(num) || num <= 0) return "";
    if (num < 60) return `${num} min`;
    const hours = Math.floor(num / 60);
    const rem = num % 60;
    if (rem === 0) return `${hours}h`;
    return `${hours}h${String(rem).padStart(2, "0")}`;
  }

  function resolveColorClass(offerKey, offerFromDb) {
    const key = String(offerKey || "").trim().toLowerCase();
    const matKey = String(offerFromDb?.materiaId || "").trim().toLowerCase();
    const direct =
      OFFER_DISPLAY[key]?.cssClass ||
      OFFER_DISPLAY[matKey]?.cssClass ||
      null;
    if (direct) return direct;

    const plain = `${key} ${matKey}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (plain.includes("ingles")) return "class-english";
    if (plain.includes("portugues")) return "class-portuguese";
    if (plain.includes("matematica")) return "class-math";
    if (plain.includes("historia")) return "class-history";
    if (plain.includes("geografia")) return "class-geography";
    if (plain.includes("ciencia")) return "class-science";
    if (plain.includes("quimica") || plain.includes("fisica")) return "class-physics";
    if (plain.includes("espanhol")) return "class-espanhol";
    if (plain.includes("hebraico")) return "class-hebraico";
    if (plain.includes("musica")) return "class-extra-8";
    if (plain.includes("astronomia") || plain.includes("the-maker") || plain.includes("logica")) {
      return "class-extra-4";
    }
    if (plain.includes("xadrez") || plain.includes("book-club") || plain.includes("leitura")) {
      return "class-extra-6";
    }
    if (plain.includes("tutoria") || plain.includes("turoria")) return "class-tutoring";
    return pickDynamicColorClass(offerFromDb?.id || key || "extra");
  }

  function getOfferMeta(offerKey, data) {
    const key = String(offerKey || "").trim().toLowerCase();
    const offerFromDb = (data?.ofertas || []).find(
      (o) => String(o.id || "").trim().toLowerCase() === key
    );
    const resolvedId = offerFromDb?.id || key || "extra";
    const preset = OFFER_DISPLAY[key] || OFFER_DISPLAY[offerFromDb?.id] || null;
    const dbLabel = String(offerFromDb?.nome || "").trim();
    return {
      id: resolvedId,
      label: dbLabel || preset?.label || key || "Aula",
      cssClass: resolveColorClass(key, offerFromDb),
      route: resolveDynamicRoute(offerFromDb?.rota || preset?.defaultRoute, resolvedId),
    };
  }

  function buildSeriesCatalog(data) {
    const byId = new Map();
    DEFAULT_SERIES.forEach((s) => {
      byId.set(s.id, { ...s, dbRecord: null });
    });

    (data?.series || []).forEach((dbSerie) => {
      const id = normalizeSerieId(dbSerie?.id);
      if (!id) return;
      const existing = byId.get(id);
      if (existing) {
        byId.set(id, {
          ...existing,
          nome: dbSerie.nome || existing.nome,
          idadeMin: dbSerie.idadeMin ?? existing.idadeMin,
          idadeMax: dbSerie.idadeMax ?? existing.idadeMax,
          observacao:
            dbSerie.observacao !== undefined && dbSerie.observacao !== null
              ? dbSerie.observacao
              : existing.observacao,
          ctas:
            Array.isArray(dbSerie.ctas) && dbSerie.ctas.length > 0
              ? dbSerie.ctas
              : existing.ctas,
          dbRecord: dbSerie,
        });
      } else {
        byId.set(id, {
          id,
          isAdultos: id === "adultos",
          nome: dbSerie.nome || id,
          idadeMin: dbSerie.idadeMin ?? null,
          idadeMax: dbSerie.idadeMax ?? null,
          observacao: dbSerie.observacao || "",
          ctas: Array.isArray(dbSerie.ctas) ? dbSerie.ctas : [],
          dbRecord: dbSerie,
        });
      }
    });

    return Array.from(byId.values());
  }

  function turmaMatchesSerie(turma, serie) {
    if (!Array.isArray(turma?.series) || turma.series.length === 0) {
      return false;
    }
    return turma.series.some((s) => normalizeSerieId(s) === serie.id);
  }

  function buildScheduleForSerie(serie, data) {
    const slots = new Map(); // key: `${timeKey}|${day}` -> Entry[]

    const addSlotEntry = (timeKey, day, entry) => {
      const normalizedTime = normalizeTimeKey(timeKey);
      let dayInt = parseInt(day, 10);
      if (dayInt === 0) dayInt = 7;
      if (!normalizedTime || !Number.isInteger(dayInt) || dayInt < 1 || dayInt > 7) {
        return;
      }
      const key = `${normalizedTime}|${dayInt}`;
      if (!slots.has(key)) {
        slots.set(key, []);
      }
      const list = slots.get(key);

      const isDuplicate = list.some(
        (existing) =>
          existing.status === entry.status &&
          existing.ofertaId === entry.ofertaId &&
          existing.label === entry.label &&
          (entry.turmaId ? existing.turmaId === entry.turmaId : true)
      );
      if (!isDuplicate) {
        list.push({ ...entry, timeKey: normalizedTime, day: dayInt });
      }
    };

    const ofertasById = new Map();
    (data?.ofertas || []).forEach((oferta) => {
      const id = String(oferta?.id || "").trim().toLowerCase();
      if (id) {
        ofertasById.set(id, oferta);
      }
    });

    // 1. Exibe exclusivamente as turmas ativas explicitamente vinculadas à série
    //    via `turma.series` (`turmas.series_json` no MySQL), com oferta ativa,
    //    dias da semana e horário preenchidos.
    const allTurmas = Array.isArray(data?.turmas) ? data.turmas : [];
    const activeTurmas = allTurmas.filter((t) => t && t.ativo !== false);

    activeTurmas.forEach((turma) => {
      const ofertaId = String(turma.ofertaId || "").trim().toLowerCase();
      if (!ofertaId) return;

      const offerRecord = ofertasById.get(ofertaId);
      if (offerRecord && offerRecord.ativo === false) return;

      const hasDays = Array.isArray(turma.dias) && turma.dias.length > 0;
      const timeKey = normalizeTimeKey(turma.horaInicio);
      if (!hasDays || !timeKey || !turmaMatchesSerie(turma, serie)) return;

      const meta = getOfferMeta(ofertaId, data);
      turma.dias.forEach((day) => {
        const dayInt = parseInt(day, 10);
        addSlotEntry(timeKey, dayInt, {
          turmaId: turma.id,
          ofertaId: meta.id,
          label: meta.label,
          cssClass: meta.cssClass,
          durationMinutes: turma.duracaoMinutos,
          route: meta.route,
          status: "aula",
        });
      });
    });

    // 2. Extrai dias e horários efetivamente presentes (colunas 100% dinâmicas)
    const daysSet = new Set();
    const timesSet = new Set();
    slots.forEach((entries, key) => {
      if (!entries || entries.length === 0) return;
      const [tKey, dStr] = key.split("|");
      timesSet.add(tKey);
      daysSet.add(parseInt(dStr, 10));
    });

    const days = Array.from(daysSet).sort((a, b) => a - b);
    const times = Array.from(timesSet).sort(
      (a, b) => getTimeSortValue(a) - getTimeSortValue(b)
    );

    return { days, times, slots };
  }

  function classifyLabelLength(text) {
    const clean = String(text || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) return "";
    const words = clean.split(/[\s/\-–—]+/).filter(Boolean);
    const maxWordLen = words.reduce((max, w) => Math.max(max, w.length), 0);
    if (maxWordLen >= 13 || clean.length >= 26) {
      return "is-very-long-label";
    }
    if (maxWordLen >= 10 || clean.length >= 16) {
      return "is-long-label";
    }
    return "";
  }

  function appendLineWithSlashBreaks(parent, line) {
    const parts = String(line || "").split("/");
    parts.forEach((part, idx) => {
      if (idx > 0) {
        parent.append(document.createTextNode("/"));
        parent.append(document.createElement("wbr"));
      }
      if (part) {
        parent.append(document.createTextNode(part));
      }
    });
  }

  function createMultilineStrong(text) {
    const strong = document.createElement("strong");
    strong.lang = "pt-BR";
    const sizeClass = classifyLabelLength(text);
    if (sizeClass) {
      strong.className = sizeClass;
    }
    const lines = String(text || "").split("\n");
    lines.forEach((line, idx) => {
      if (idx > 0) strong.append(document.createElement("br"));
      appendLineWithSlashBreaks(strong, line);
    });
    return strong;
  }

  function formatEntryTooltip(entry) {
    const label = String(entry?.label || "")
      .replace(/\s+/g, " ")
      .trim();
    const durText = formatDuration(entry?.durationMinutes);
    return durText ? `${label} (${durText})` : label;
  }

  function renderEntryInner(entry) {
    const frag = document.createDocumentFragment();
    frag.append(createMultilineStrong(entry.label));

    const span = document.createElement("span");
    if (entry.status === "sem-aula") {
      span.textContent = "—";
    } else {
      const durText = formatDuration(entry.durationMinutes);
      span.textContent = durText ? `👆 ${durText}` : "👆 Ver turmas";
    }
    frag.append(span);
    return frag;
  }

  function renderScheduleTable(schedule, serie) {
    const wrap = document.getElementById("schedule-table-wrap");
    if (!wrap) return;
    wrap.replaceChildren();

    if (schedule.times.length === 0 || schedule.days.length === 0) {
      const emptyBox = document.createElement("div");
      emptyBox.className = "schedule-status";
      emptyBox.textContent = serie?.isAdultos
        ? "Nenhum horário ativo encontrado no banco de dados para Adolescentes e Adultos."
        : "Nenhum horário ativo encontrado no banco de dados para esta série.";
      wrap.append(emptyBox);
      return;
    }

    const table = document.createElement("table");
    table.className = "schedule-table";
    table.lang = "pt-BR";
    if (schedule.days.length >= 5) {
      table.classList.add("is-dense");
    }
    if (schedule.days.length >= 6) {
      table.classList.add("is-very-dense");
    }

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const thHora = document.createElement("th");
    thHora.scope = "col";
    thHora.textContent = "Horário";
    headRow.append(thHora);

    schedule.days.forEach((day) => {
      const th = document.createElement("th");
      th.scope = "col";
      const fullName = DAY_NAMES[day] || `Dia ${day}`;
      const shortName = DAY_SHORT_NAMES[day] || fullName;
      th.title = fullName;
      th.setAttribute("aria-label", fullName);

      const fullSpan = document.createElement("span");
      fullSpan.className = "day-full";
      fullSpan.textContent = fullName;

      const shortSpan = document.createElement("span");
      shortSpan.className = "day-short";
      shortSpan.setAttribute("aria-hidden", "true");
      shortSpan.textContent = shortName;

      th.append(fullSpan, shortSpan);
      headRow.append(th);
    });
    thead.append(headRow);
    table.append(thead);

    const tbody = document.createElement("tbody");

    schedule.times.forEach((timeKey) => {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = formatTimeDisplay(timeKey);
      tr.append(th);

      schedule.days.forEach((day) => {
        const entries = schedule.slots.get(`${timeKey}|${day}`) || [];
        const td = document.createElement("td");

        if (entries.length === 0) {
          td.className = "class-sem-aula";
          const strong = document.createElement("strong");
          strong.textContent = "SEM AULA";
          const span = document.createElement("span");
          span.textContent = "—";
          td.append(strong, span);
        } else if (entries.length === 1) {
          const entry = entries[0];
          td.className = entry.cssClass || "class-extra";
          const tooltip = formatEntryTooltip(entry);
          if (entry.route && entry.status !== "sem-aula") {
            const link = document.createElement("a");
            link.href = entry.route;
            if (tooltip) link.title = tooltip;
            link.append(renderEntryInner(entry));
            td.append(link);
          } else {
            if (tooltip) td.title = tooltip;
            td.append(renderEntryInner(entry));
          }
        } else {
          td.className = "class-multi";
          const stack = document.createElement("div");
          stack.className = "schedule-cell-stack";

          entries.forEach((entry) => {
            const el =
              entry.route && entry.status !== "sem-aula"
                ? document.createElement("a")
                : document.createElement("div");
            el.className = `schedule-stack-item ${entry.cssClass || "class-extra"}`;
            const tooltip = formatEntryTooltip(entry);
            if (tooltip) el.title = tooltip;
            if (el.tagName === "A") {
              el.href = entry.route;
            }
            el.append(renderEntryInner(entry));
            stack.append(el);
          });

          td.append(stack);
        }

        tr.append(td);
      });

      tbody.append(tr);
    });

    table.append(tbody);
    wrap.append(table);
  }

  function renderHeaderAndCtas(serie) {
    const titlePrefix = serie.pageTitle
      ? serie.pageTitle
      : serie.isAdultos
        ? `Horários ${serie.nome}`
        : `Horários do ${serie.nome}`;
    document.title = `${titlePrefix} | Conectados na Verdade`;

    const kicker = document.getElementById("schedule-kicker");
    if (kicker) {
      kicker.replaceChildren();
      let mainText = serie.dbRecord?.nome || serie.kickerLabel || serie.nome;
      if (serie.idadeMin != null && serie.idadeMax != null) {
        mainText += serie.isAdultos
          ? ` — ${serie.idadeMin} a ${serie.idadeMax} anos`
          : ` — Crianças de ${serie.idadeMin} a ${serie.idadeMax} anos`;
      }
      kicker.append(document.createTextNode(mainText));
      if (serie.observacao) {
        kicker.append(document.createElement("br"));
        kicker.append(document.createTextNode(`(${serie.observacao})`));
      }
    }

    const ctasEl = document.getElementById("schedule-ctas");
    if (ctasEl) {
      ctasEl.replaceChildren();
      (serie.ctas || []).forEach((cta) => {
        if (!cta || !cta.href || !cta.text) return;
        const link = document.createElement("a");
        link.className = "schedule-cta";
        link.href = cta.href;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = cta.text;
        ctasEl.append(link);
      });
    }
  }

  function renderSwitcher() {
    const nav = document.getElementById("schedule-switcher");
    if (!nav) return;
    nav.replaceChildren();

    state.seriesList.forEach((serie) => {
      const link = document.createElement("a");
      link.href = `horarios.html?serie=${encodeURIComponent(serie.id)}`;
      link.textContent = serie.nome;
      if (serie.id === state.currentSerieId) {
        link.classList.add("is-active");
        link.setAttribute("aria-current", "page");
      }
      link.addEventListener("click", (event) => {
        event.preventDefault();
        selectSerie(serie.id, true);
      });
      nav.append(link);
    });
  }

  function renderCurrentSerie() {
    const serie =
      state.seriesList.find((s) => s.id === state.currentSerieId) ||
      state.seriesList[0];
    if (!serie) return;

    state.currentSerieId = serie.id;
    renderSwitcher();
    renderHeaderAndCtas(serie);
    const schedule = buildScheduleForSerie(serie, state.siteData);
    renderScheduleTable(schedule, serie);
  }

  function selectSerie(serieId, pushUrl) {
    const normalized = normalizeSerieId(serieId);
    const found = state.seriesList.find((s) => s.id === normalized);
    state.currentSerieId = found ? found.id : state.seriesList[0]?.id || "1-ano";

    if (pushUrl && window.history && window.history.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.set("serie", state.currentSerieId);
      window.history.replaceState({}, "", url.toString());
    }

    renderCurrentSerie();
  }

  function showError(message) {
    const kicker = document.getElementById("schedule-kicker");
    if (kicker) kicker.textContent = "Horários indisponíveis";

    const wrap = document.getElementById("schedule-table-wrap");
    if (wrap) {
      wrap.replaceChildren();
      const box = document.createElement("div");
      box.className = "schedule-status is-error";
      box.textContent = message;
      wrap.append(box);
    }
  }

  async function init() {
    try {
      const data =
        typeof window.loadSiteData === "function"
          ? await window.loadSiteData()
          : await fetch("api/site-data.php?action=latest&t=" + Date.now(), {
              cache: "no-store",
            })
              .then((res) => {
                if (!res.ok) {
                  throw new Error("Falha ao carregar os dados do banco de dados.");
                }
                return res.json();
              })
              .then((payload) => {
                if (!payload || !payload.sucesso || !payload.data) {
                  throw new Error(
                    (payload && payload.erro) || "Resposta inválida da API."
                  );
                }
                return payload.data;
              });

      state.siteData = data;
      state.seriesList = buildSeriesCatalog(data);

      const params = new URLSearchParams(window.location.search);
      const requested = params.get("serie") || params.get("ano") || "1-ano";
      selectSerie(requested, false);
    } catch (err) {
      console.error(err);
      const message =
        window.location.protocol === "file:"
          ? "A leitura do banco de dados requer abrir o site via servidor HTTP/PHP (não diretamente por file://)."
          : err && err.message
            ? err.message
            : "Não foi possível carregar os horários do banco de dados agora.";
      showError(message);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
