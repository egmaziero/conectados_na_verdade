/**
 * horarios-page.js
 * Renderização dinâmica da grade de horários por série (1º, 3º, 5º, 7º e 9º ano)
 * a partir do banco de dados MySQL via api/site-data.php (site-data-loader.js).
 *
 * Modelo híbrido:
 *  1. Deriva automaticamente as matérias curriculares ativas da tabela `turmas`
 *     vinculadas à série selecionada.
 *  2. Mescla ajustes/blocos da tabela `series` (`encontros`), quando cadastrados.
 *  3. Aplica blocos complementares padrão (Inglês e Opções de Aulas Extras) caso
 *     não tenham sido sobrescritos em `series`.
 *  4. Gera dinamicamente as colunas de dias da semana de acordo com os dias
 *     efetivamente presentes nos dados do banco.
 *  5. Links seguem o fluxo atual, apontando para a lista de turmas da matéria
 *     (`turmas/turmas-*.html`).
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

  const DAY_SHORT = {
    1: "Seg",
    2: "Ter",
    3: "Qua",
    4: "Qui",
    5: "Sex",
    6: "Sáb",
    7: "Dom",
  };

  const CURRICULAR_OFFERS = new Set([
    "portugues",
    "matematica",
    "historia",
    "geografia",
    "ciencias",
    "quimica-fisica",
  ]);

  const EXTRA_OFFERS = new Set([
    "aprendendo-palavra",
    "astronomia-e-fe",
    "clube-leitura",
    "clube-adao",
    "clube-eva",
    "espanhol",
    "hebraico",
    "latim",
    "musica",
    "robotica",
    "xadrez",
  ]);

  const OFFER_DISPLAY = {
    ingles: {
      label: "Inglês",
      cssClass: "class-english",
      defaultRoute: "turmas/turmas-ingles.html",
    },
    portugues: {
      label: "Português",
      cssClass: "class-portuguese",
      defaultRoute: "turmas/turmas-portugues.html",
    },
    matematica: {
      label: "Matemática",
      cssClass: "class-math",
      defaultRoute: "turmas/turmas-matematica.html",
    },
    historia: {
      label: "História",
      cssClass: "class-history",
      defaultRoute: "turmas/turmas-historia.html",
    },
    geografia: {
      label: "Geografia",
      cssClass: "class-geography",
      defaultRoute: "turmas/turmas-geografia.html",
    },
    ciencias: {
      label: "Ciências e Fé",
      cssClass: "class-science",
      defaultRoute: "turmas/turmas-ciencias.html",
    },
    "quimica-fisica": {
      label: "Química/\nFísica",
      cssClass: "class-physics",
      defaultRoute: "turmas/turmas-fisica-quimica.html",
    },
    extra: {
      label: "Opções de Aulas Extras",
      cssClass: "class-extra-3",
      defaultRoute: "turmas/turmas-extra.html",
    },
    extras: {
      label: "Opções de Aulas Extras",
      cssClass: "class-extra-3",
      defaultRoute: "turmas/turmas-extra.html",
    },
    tutoria: {
      label: "Tutoria",
      cssClass: "class-tutoring",
      defaultRoute: "turmas/turmas-tutoria.html",
    },
    "aprendendo-palavra": {
      label: "Aprendendo a Palavra",
      cssClass: "class-extra-1",
      defaultRoute: "turmas/turmas-aprendendo-palavra.html",
    },
    "astronomia-e-fe": {
      label: "Astronomia e Fé",
      cssClass: "class-extra-4",
      defaultRoute: "turmas/turmas-astronomia-e-fe.html",
    },
    espanhol: {
      label: "Espanhol",
      cssClass: "class-extra-2",
      defaultRoute: "turmas/turmas-espanhol.html",
    },
    hebraico: {
      label: "Hebraico",
      cssClass: "class-extra-5",
      defaultRoute: "turmas/turmas-hebraico.html",
    },
    musica: {
      label: "Música",
      cssClass: "class-extra-8",
      defaultRoute: "turmas/turmas-musica.html",
    },
    "clube-leitura": {
      label: "Clube da Leitura",
      cssClass: "class-extra-6",
      defaultRoute: "turmas/turmas-clube-leitura.html",
    },
    "clube-adao": {
      label: "Clube de Adão",
      cssClass: "class-extra-7",
      defaultRoute: "turmas/turmas-clube-adao.html",
    },
    "clube-eva": {
      label: "Clube de Eva",
      cssClass: "class-extra-1",
      defaultRoute: "turmas/turmas-clube-eva.html",
    },
    latim: {
      label: "Latim",
      cssClass: "class-extra-4",
      defaultRoute: "turmas/turmas-latim.html",
    },
    robotica: {
      label: "Robótica",
      cssClass: "class-extra-5",
      defaultRoute: "turmas/turmas-robotica.html",
    },
    xadrez: {
      label: "Xadrez",
      cssClass: "class-extra-6",
      defaultRoute: "turmas/turmas-xadrez.html",
    },
  };

  const DEFAULT_SERIES = [
    {
      id: "1-ano",
      gradeNum: 1,
      nome: "1º ano",
      idadeMin: 5,
      idadeMax: 7,
      observacao: "",
      legacyPage: "horarios-1-ano.html",
      defaultBlocks: [
        {
          horaInicio: "13:30",
          dias: [1, 2, 3, 4],
          ofertaId: "ingles",
          rotulo: "Inglês",
          duracaoMinutos: 30,
          rota: "turmas/turmas-ingles.html",
        },
        {
          horaInicio: "16:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
        {
          horaInicio: "17:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
      ],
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
      gradeNum: 3,
      nome: "3º ano",
      idadeMin: 7,
      idadeMax: 9,
      observacao: "crianças alfabetizadas",
      legacyPage: "horarios-3-ano.html",
      defaultBlocks: [
        {
          horaInicio: "08:00",
          dias: [1, 2, 3, 4],
          ofertaId: "ingles",
          rotulo: "Inglês",
          duracaoMinutos: 30,
          rota: "turmas/turmas-ingles.html",
        },
        {
          horaInicio: "16:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
        {
          horaInicio: "17:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
      ],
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
      gradeNum: 5,
      nome: "5º ano",
      idadeMin: 9,
      idadeMax: 11,
      observacao: "",
      legacyPage: "horarios-5-ano.html",
      defaultBlocks: [
        {
          horaInicio: "08:00",
          dias: [1, 2, 3, 4],
          ofertaId: "ingles",
          rotulo: "Inglês",
          duracaoMinutos: 30,
          rota: "turmas/turmas-ingles.html",
        },
        {
          horaInicio: "16:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
        {
          horaInicio: "17:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
      ],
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
      gradeNum: 7,
      nome: "7º ano",
      idadeMin: 11,
      idadeMax: 13,
      observacao: "",
      legacyPage: "horarios-7-ano.html",
      defaultBlocks: [
        {
          horaInicio: "08:00",
          dias: [1, 2, 3, 4],
          ofertaId: "ingles",
          rotulo: "Inglês",
          duracaoMinutos: 30,
          rota: "turmas/turmas-ingles.html",
        },
        {
          horaInicio: "16:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
        {
          horaInicio: "17:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
      ],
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
      gradeNum: 9,
      nome: "9º ano",
      idadeMin: 13,
      idadeMax: 16,
      observacao: "",
      legacyPage: "horarios-9-ano.html",
      defaultBlocks: [
        {
          horaInicio: "08:00",
          dias: [1, 2, 3, 4],
          ofertaId: "ingles",
          rotulo: "Inglês",
          duracaoMinutos: 30,
          rota: "turmas/turmas-ingles.html",
        },
        {
          horaInicio: "16:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
        {
          horaInicio: "17:00",
          dias: [1, 2, 3, 4],
          ofertaId: "extra",
          rotulo: "Opções de Aulas Extras",
          duracaoMinutos: 60,
          rota: "turmas/turmas-extra.html",
        },
      ],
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
  ];

  // Estado interativo da página de validação
  const state = {
    siteData: null,
    seriesList: [],
    currentSerieId: null,
    options: {
      includeDefaultBlocks: true,
      includeSeriesOverrides: true,
      includeIndividualExtras: false,
    },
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
    return cleaned.replace(/[^a-z0-9-]+/g, "-").replace(/(^-|-$)/g, "");
  }

  function extractGradeNumFromId(serieId) {
    const m = String(serieId || "").match(/(\d{1,2})/);
    return m ? parseInt(m[1], 10) : null;
  }

  /**
   * Extrai os anos escolares explicitamente citados em um texto como
   * "5º ano", "Adicional ao 7º ano" ou "3º e 5ºano", ignorando faixas de idade
   * ("5 a 7 anos") e intervalos genéricos ("2º a 5º ano").
   */
  function extractExplicitGrades(text) {
    if (!text) return [];
    const str = String(text);
    const grades = new Set();

    // Ignora intervalos do tipo "2º a 5º ano" ou "6º a 9º ano" (usados em Tutoria)
    if (/\d+\s*[ºo°]\s+a\s+\d+\s*[ºo°]\s*ano/i.test(str)) {
      return [];
    }

    // Padrão composto: "3º e 5º ano" / "3º e 5ºano"
    const compoundRe = /(\d{1,2})\s*[ºo°]\s*e\s*(\d{1,2})\s*[ºo°]\s*ano/gi;
    let m;
    while ((m = compoundRe.exec(str)) !== null) {
      grades.add(parseInt(m[1], 10));
      grades.add(parseInt(m[2], 10));
    }

    // Padrão simples: "1º ano", "5ºano", "Adicional ao 7º ano"
    const simpleRe = /(\d{1,2})\s*[ºo°]\s*ano\b/gi;
    while ((m = simpleRe.exec(str)) !== null) {
      grades.add(parseInt(m[1], 10));
    }

    return Array.from(grades);
  }

  function normalizeTimeKey(rawTime) {
    const val = String(rawTime || "").trim().toUpperCase();
    if (!val) return "";
    if (val === "GRAV" || val === "GRAVADA" || val === "GRAVADO") {
      return "GRAV";
    }
    const m = val.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      return `${m[1].padStart(2, "0")}:${m[2]}`;
    }
    return val;
  }

  function formatTimeDisplay(timeKey) {
    if (timeKey === "GRAV") return "GRAV";
    const m = String(timeKey).match(/^0(\d:\d{2})$/);
    return m ? m[1] : timeKey;
  }

  function getTimeSortValue(timeKey) {
    if (timeKey === "GRAV") {
      // Posiciona aulas gravadas logo após o bloco da tarde inicial (13:30) e antes das extras (16:00)
      return 14 * 60;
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

  function getOfferMeta(offerKey, data) {
    const key = String(offerKey || "").trim().toLowerCase();
    const offerFromDb = (data?.ofertas || []).find(
      (o) =>
        String(o.id || "").toLowerCase() === key ||
        String(o.materiaId || "").toLowerCase() === key
    );
    const preset = OFFER_DISPLAY[key] || OFFER_DISPLAY[offerFromDb?.id] || null;
    return {
      id: offerFromDb?.id || key || "extra",
      label: preset?.label || offerFromDb?.nome || key || "Aula",
      cssClass: preset?.cssClass || "class-extra",
      route: offerFromDb?.rota || preset?.defaultRoute || "turmas/turmas-extra.html",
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
          gradeNum: extractGradeNumFromId(id),
          nome: dbSerie.nome || id,
          idadeMin: dbSerie.idadeMin ?? null,
          idadeMax: dbSerie.idadeMax ?? null,
          observacao: dbSerie.observacao || "",
          legacyPage: null,
          defaultBlocks: [],
          ctas: Array.isArray(dbSerie.ctas) ? dbSerie.ctas : [],
          dbRecord: dbSerie,
        });
      }
    });

    return Array.from(byId.values());
  }

  function turmaMatchesGrade(turma, serie) {
    const pub = turma.publico || {};
    const gradesFromNivel = extractExplicitGrades(pub.nivel);
    const gradesFromRotulo = extractExplicitGrades(pub.rotulo);
    const explicitGrades = Array.from(new Set([...gradesFromNivel, ...gradesFromRotulo]));

    if (explicitGrades.length > 0) {
      return serie.gradeNum != null && explicitGrades.includes(serie.gradeNum);
    }
    return false;
  }

  function turmaOverlapsAge(turma, serie) {
    if (serie.idadeMin == null || serie.idadeMax == null) return false;
    const pub = turma.publico || {};
    if (pub.idadeMin == null || pub.idadeMax == null) return false;
    return pub.idadeMin <= serie.idadeMax && pub.idadeMax >= serie.idadeMin;
  }

  function buildScheduleForSerie(serie, data, options) {
    const slots = new Map(); // key: `${timeKey}|${day}` -> Entry[]
    const hiddenKeys = new Set(); // `${timeKey}|${day}|${offerId || "*"}`
    const matchedTurmas = [];
    const extrasWithoutDays = [];
    const ageCompatibleExtras = [];
    const seriesEntriesApplied = [];
    const defaultBlocksApplied = [];
    const alerts = [];

    const addSlotEntry = (timeKey, day, entry) => {
      const normalizedTime = normalizeTimeKey(timeKey);
      const dayInt = parseInt(day, 10);
      if (!normalizedTime || !Number.isInteger(dayInt) || dayInt < 1 || dayInt > 7) {
        return;
      }
      const key = `${normalizedTime}|${dayInt}`;
      if (!slots.has(key)) {
        slots.set(key, []);
      }
      const list = slots.get(key);

      // Evita duplicata idêntica (mesma oferta ou mesma turma no mesmo horário/dia)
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

    // 1. Coleta regras de ocultação na tabela `series`, se houver
    const dbEncontros =
      options.includeSeriesOverrides && Array.isArray(serie.dbRecord?.encontros)
        ? serie.dbRecord.encontros
        : [];

    dbEncontros.forEach((enc) => {
      if (!enc || enc.status !== "ocultar") return;
      const tKey = normalizeTimeKey(enc.horaInicio);
      const days = Array.isArray(enc.dias)
        ? enc.dias
        : enc.dia != null
          ? [enc.dia]
          : [];
      const offerKey = String(enc.ofertaId || enc.materiaId || "*").toLowerCase();
      days.forEach((d) => {
        hiddenKeys.add(`${tKey}|${parseInt(d, 10)}|${offerKey}`);
      });
    });

    // 2. Deriva automaticamente a partir das turmas ativas do banco (`data.turmas`)
    const allTurmas = Array.isArray(data?.turmas) ? data.turmas : [];
    const activeTurmas = allTurmas.filter((t) => t && t.ativo !== false);

    activeTurmas.forEach((turma) => {
      const ofertaId = String(turma.ofertaId || "").toLowerCase();
      if (!ofertaId || ofertaId === "tutoria") return;

      const isCurricular = CURRICULAR_OFFERS.has(ofertaId);
      const isExtra = EXTRA_OFFERS.has(ofertaId);
      const isIngles = ofertaId === "ingles";
      const matchesGrade = turmaMatchesGrade(turma, serie);
      const hasDays = Array.isArray(turma.dias) && turma.dias.length > 0;
      const timeKey = normalizeTimeKey(turma.horaInicio);

      if (isExtra && matchesGrade && !hasDays) {
        extrasWithoutDays.push(turma);
        return;
      }

      if (isExtra && hasDays && (matchesGrade || turmaOverlapsAge(turma, serie))) {
        ageCompatibleExtras.push(turma);
      }

      // Inclui automaticamente: matérias curriculares da série (ou qualquer nova matéria
      // vinculada explicitamente à série que não seja Inglês/Extra/Tutoria)
      const shouldIncludeFromTurmas =
        hasDays &&
        Boolean(timeKey) &&
        ((isCurricular && matchesGrade) ||
          (!isCurricular && !isExtra && !isIngles && matchesGrade) ||
          (options.includeIndividualExtras &&
            isExtra &&
            (matchesGrade || turmaOverlapsAge(turma, serie))));

      if (!shouldIncludeFromTurmas) return;

      const meta = getOfferMeta(ofertaId, data);
      matchedTurmas.push(turma);

      turma.dias.forEach((day) => {
        const dayInt = parseInt(day, 10);
        if (
          hiddenKeys.has(`${timeKey}|${dayInt}|*`) ||
          hiddenKeys.has(`${timeKey}|${dayInt}|${ofertaId}`)
        ) {
          return;
        }
        addSlotEntry(timeKey, dayInt, {
          source: "turmas",
          turmaId: turma.id,
          ofertaId: meta.id,
          label: meta.label,
          cssClass: meta.cssClass,
          durationMinutes: turma.duracaoMinutos,
          route: meta.route,
          professorId: turma.professorId || "",
          status: "aula",
        });
      });
    });

    // 3. Mescla encontros/blocos da tabela `series` (`series.encontros`)
    dbEncontros.forEach((enc) => {
      if (!enc || enc.status === "ocultar") return;
      const timeKey = normalizeTimeKey(enc.horaInicio);
      const days = Array.isArray(enc.dias)
        ? enc.dias
        : enc.dia != null
          ? [enc.dia]
          : [];
      if (!timeKey || days.length === 0) return;

      if (enc.status === "sem-aula") {
        days.forEach((day) => {
          const dayInt = parseInt(day, 10);
          const key = `${timeKey}|${dayInt}`;
          if (enc.substituir) {
            slots.set(key, []);
          }
          if (!slots.has(key) || slots.get(key).length === 0) {
            addSlotEntry(timeKey, dayInt, {
              source: "series",
              ofertaId: "sem-aula",
              label: enc.rotulo || "SEM AULA",
              cssClass: "class-sem-aula",
              durationMinutes: 0,
              route: null,
              status: "sem-aula",
            });
            seriesEntriesApplied.push({ ...enc, timeKey, day: dayInt });
          }
        });
        return;
      }

      const offerKey = enc.ofertaId || enc.materiaId || "extra";
      const meta = getOfferMeta(offerKey, data);
      days.forEach((day) => {
        const dayInt = parseInt(day, 10);
        const key = `${timeKey}|${dayInt}`;
        if (enc.substituir) {
          slots.set(key, []);
        }
        addSlotEntry(timeKey, dayInt, {
          source: "series",
          ofertaId: meta.id,
          label: enc.rotulo || meta.label,
          cssClass: enc.corClasse || meta.cssClass,
          durationMinutes: enc.duracaoMinutos ?? 0,
          route: enc.rota || meta.route,
          status: "aula",
        });
        seriesEntriesApplied.push({ ...enc, timeKey, day: dayInt });
      });
    });

    // 4. Blocos complementares padrão (Inglês e Opções de Aulas Extras) quando não
    //    forem substituídos pela tabela `series`
    const hasInglesInSchedule = Array.from(slots.values()).some((list) =>
      list.some((e) => e.ofertaId === "ingles")
    );
    const hasExtrasInSchedule = Array.from(slots.values()).some((list) =>
      list.some((e) => e.ofertaId === "extra" || e.ofertaId === "extras")
    );

    if (
      options.includeDefaultBlocks &&
      !serie.dbRecord?.ocultarBlocosPadrao &&
      Array.isArray(serie.defaultBlocks)
    ) {
      serie.defaultBlocks.forEach((block) => {
        if (block.ofertaId === "ingles" && hasInglesInSchedule) return;
        if (
          (block.ofertaId === "extra" || block.ofertaId === "extras") &&
          (hasExtrasInSchedule || options.includeIndividualExtras)
        ) {
          return;
        }
        const meta = getOfferMeta(block.ofertaId, data);
        defaultBlocksApplied.push(block);
        block.dias.forEach((day) => {
          addSlotEntry(block.horaInicio, day, {
            source: "default-block",
            ofertaId: meta.id,
            label: block.rotulo || meta.label,
            cssClass: meta.cssClass,
            durationMinutes: block.duracaoMinutos,
            route: block.rota || meta.route,
            status: "aula",
          });
        });
      });
    }

    // 5. Extrai dias e horários efetivamente presentes (colunas 100% dinâmicas)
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

    // 6. Gera alertas úteis de validação
    slots.forEach((entries, key) => {
      const aulas = entries.filter((e) => e.status === "aula");
      if (aulas.length > 1) {
        const [tKey, dStr] = key.split("|");
        const dayName = DAY_NAMES[parseInt(dStr, 10)] || `Dia ${dStr}`;
        const desc = aulas
          .map((a) => `${a.label.replace(/\n/g, "")}${a.turmaId ? ` (${a.turmaId})` : ""}`)
          .join(" e ");
        alerts.push(
          `Sobreposição em ${dayName} às ${formatTimeDisplay(tKey)}: ${desc}. Ambas estão exibidas na célula.`
        );
      }
    });

    const matchedCurricularOffers = new Set(
      matchedTurmas.map((t) => String(t.ofertaId || "").toLowerCase())
    );
    if (serie.gradeNum && serie.gradeNum >= 3) {
      const expectedBasics = ["portugues", "matematica", "historia", "geografia", "ciencias"];
      const missingBasics = expectedBasics.filter((id) => !matchedCurricularOffers.has(id));
      if (missingBasics.length > 0) {
        const names = missingBasics.map((id) => getOfferMeta(id, data).label).join(", ");
        alerts.push(
          `Na tabela turmas do banco, não há turma ativa cadastrada para ${serie.nome} em: ${names}.`
        );
      }
    }

    if (seriesEntriesApplied.length > 0) {
      alerts.push(
        `A tabela series no banco possui ${seriesEntriesApplied.length} encontro(s) configurado(s) para ${serie.nome} que estão mesclados nesta grade.`
      );
    }

    if (extrasWithoutDays.length > 0) {
      const names = extrasWithoutDays
        .map((t) => getOfferMeta(t.ofertaId, data).label)
        .join(", ");
      alerts.push(
        `${extrasWithoutDays.length} turma(s) extra(s) de ${serie.nome} ainda estão sem dia da semana definido no banco (dias: []): ${names}.`
      );
    }

    return {
      days,
      times,
      slots,
      matchedTurmas,
      seriesEntriesApplied,
      defaultBlocksApplied,
      ageCompatibleExtras,
      extrasWithoutDays,
      alerts,
    };
  }

  function createMultilineStrong(text) {
    const strong = document.createElement("strong");
    const lines = String(text || "").split("\n");
    lines.forEach((line, idx) => {
      if (idx > 0) strong.append(document.createElement("br"));
      strong.append(document.createTextNode(line));
    });
    return strong;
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

  function renderScheduleTable(schedule) {
    const wrap = document.getElementById("schedule-table-wrap");
    if (!wrap) return;
    wrap.replaceChildren();

    if (schedule.times.length === 0 || schedule.days.length === 0) {
      const emptyBox = document.createElement("div");
      emptyBox.className = "schedule-status";
      emptyBox.textContent =
        "Nenhum horário ativo encontrado no banco de dados para esta série.";
      wrap.append(emptyBox);
      return;
    }

    const table = document.createElement("table");
    table.className = "schedule-table";
    if (schedule.days.length >= 5) {
      table.classList.add("is-dense");
    }

    // Cabeçalho dinâmico com os dias existentes no banco
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const thHora = document.createElement("th");
    thHora.scope = "col";
    thHora.textContent = "Horário";
    headRow.append(thHora);

    schedule.days.forEach((day) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = DAY_NAMES[day] || `Dia ${day}`;
      headRow.append(th);
    });
    thead.append(headRow);
    table.append(thead);

    // Corpo com horários ordenados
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
          if (entry.route && entry.status !== "sem-aula") {
            const link = document.createElement("a");
            link.href = entry.route;
            link.append(renderEntryInner(entry));
            td.append(link);
          } else {
            td.append(renderEntryInner(entry));
          }
        } else {
          // Múltiplas matérias no mesmo dia/horário (ex.: sobreposição no banco)
          td.className = "class-multi";
          const stack = document.createElement("div");
          stack.className = "schedule-cell-stack";

          entries.forEach((entry) => {
            const el =
              entry.route && entry.status !== "sem-aula"
                ? document.createElement("a")
                : document.createElement("div");
            el.className = `schedule-stack-item ${entry.cssClass || "class-extra"}`;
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
    document.title = `Horários do ${serie.nome} | Conectados na Verdade`;

    const kicker = document.getElementById("schedule-kicker");
    if (kicker) {
      kicker.replaceChildren();
      let mainText = serie.nome;
      if (serie.idadeMin != null && serie.idadeMax != null) {
        mainText += ` — Crianças de ${serie.idadeMin} a ${serie.idadeMax} anos`;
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

  function renderValidationPanel(serie, schedule) {
    const details = document.getElementById("schedule-validation");
    const badge = document.getElementById("schedule-validation-badge");
    const body = document.getElementById("schedule-validation-body");
    if (!details || !body) return;

    details.hidden = false;
    if (badge) {
      badge.textContent =
        schedule.alerts.length > 0
          ? `${schedule.alerts.length} alerta(s)`
          : `${schedule.matchedTurmas.length} turma(s) do banco`;
    }

    body.replaceChildren();

    // 1. Metadados da conexão com o MySQL
    const metaInfo = window.__siteDataMeta || {};
    const metaEl = document.createElement("div");
    metaEl.className = "schedule-validation-meta";
    const sourceLabel = metaInfo.source === "local-json" ? "Local (JSON)" : "MySQL";
    const versionPart = metaInfo.version ? `v${metaInfo.version}` : "live";
    const updatedPart = state.siteData?.atualizadoEm || metaInfo.updatedAt || "";
    metaEl.textContent = `Fonte: ${sourceLabel} (${versionPart})${updatedPart ? ` • Atualizado em ${updatedPart}` : ""} • Dias exibidos: ${
      schedule.days.map((d) => DAY_SHORT[d] || d).join(", ") || "nenhum"
    }`;
    body.append(metaEl);

    // 2. Controles interativos para simular o comportamento híbrido
    const togglesWrap = document.createElement("div");
    togglesWrap.className = "schedule-validation-toggles";

    const addToggle = (key, labelText) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(state.options[key]);
      input.addEventListener("change", () => {
        state.options[key] = input.checked;
        renderCurrentSerie();
      });
      label.append(input, document.createTextNode(labelText));
      togglesWrap.append(label);
    };

    addToggle(
      "includeDefaultBlocks",
      "Exibir blocos complementares padrão (Inglês + Opções de Aulas Extras)"
    );
    addToggle(
      "includeSeriesOverrides",
      "Aplicar encontros/ajustes da tabela series do banco"
    );
    addToggle(
      "includeIndividualExtras",
      "Plotar aulas extras individuais da faixa etária (inclui Sexta se houver)"
    );
    body.append(togglesWrap);

    // 3. Alertas encontrados nos dados
    if (schedule.alerts.length > 0) {
      const ul = document.createElement("ul");
      ul.className = "schedule-validation-alerts";
      schedule.alerts.forEach((msg) => {
        const li = document.createElement("li");
        li.textContent = `⚠️ ${msg}`;
        ul.append(li);
      });
      body.append(ul);
    }

    // 4. Turmas efetivamente lidas de `turmas`
    const profMap = new Map(
      (state.siteData?.professores || []).map((p) => [p.id, p.nome])
    );

    const turmasTitle = document.createElement("strong");
    turmasTitle.textContent = `Turmas lidas da tabela turmas (${schedule.matchedTurmas.length}):`;
    body.append(turmasTitle);

    if (schedule.matchedTurmas.length === 0) {
      const none = document.createElement("div");
      none.className = "schedule-validation-meta";
      none.textContent = "Nenhuma turma ativa vinculada diretamente a esta série.";
      body.append(none);
    } else {
      const list = document.createElement("ul");
      list.className = "schedule-validation-list";
      schedule.matchedTurmas.forEach((t) => {
        const li = document.createElement("li");
        const meta = getOfferMeta(t.ofertaId, state.siteData);
        const diasStr = (t.dias || []).map((d) => DAY_SHORT[d] || d).join("/");
        const profName = profMap.get(t.professorId) || t.professorId || "A definir";
        li.textContent = `${meta.label.replace(/\n/g, "")} • ${t.horaInicio} (${diasStr}) • ${formatDuration(
          t.duracaoMinutos
        )} • ${profName} [${t.id}]`;
        list.append(li);
      });
      body.append(list);
    }

    // 5. Link rápido para comparar com a página estática atual
    if (serie.legacyPage) {
      const compareLink = document.createElement("a");
      compareLink.className = "schedule-validation-compare";
      compareLink.href = serie.legacyPage;
      compareLink.target = "_blank";
      compareLink.rel = "noopener";
      compareLink.textContent = `Abrir página atual (${serie.legacyPage}) para comparar ↗`;
      body.append(compareLink);
    }
  }

  function renderCurrentSerie() {
    const serie =
      state.seriesList.find((s) => s.id === state.currentSerieId) ||
      state.seriesList[0];
    if (!serie) return;

    state.currentSerieId = serie.id;
    renderSwitcher();
    renderHeaderAndCtas(serie);
    const schedule = buildScheduleForSerie(serie, state.siteData, state.options);
    renderScheduleTable(schedule);
    renderValidationPanel(serie, schedule);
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
