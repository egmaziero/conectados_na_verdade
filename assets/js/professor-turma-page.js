(() => {
  const content = document.querySelector("[data-teacher-content]");
  const turmaId = new URLSearchParams(window.location.search).get("turma");

  const ALICERCES_MATERIAL_CTAS_BY_SERIE = {
    "1-ano": [
      {
        href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#6",
        text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências e fé, história e geografia.",
      },
      {
        href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/1/index.html",
        text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências e fé, história e geografia",
      },
    ],
    "3-ano": [
      {
        href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#8",
        text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências e fé, história e geografia.",
      },
      {
        href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/3/index.html",
        text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências e fé, história e geografia",
      },
    ],
    "5-ano": [
      {
        href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#10",
        text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências e fé, história e geografia.",
      },
      {
        href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/5/index.html",
        text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências e fé, história e geografia",
      },
    ],
    "7-ano": [
      {
        href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#15",
        text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências e fé, história e geografia.",
      },
      {
        href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/7/index.html",
        text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências e fé, história e geografia",
      },
    ],
    "9-ano": [
      {
        href: "https://www.canva.com/design/DAGmIx3CclY/yB0jqZdogY0ltN6B5nk-ow/view#17",
        text: "Conheça o material Alicerces do Aluno e do Professor das matérias de português, matemática, ciências, história e geografia.",
      },
      {
        href: "https://editoracrista.org/Alicerces/Alicerces/trilhas/9/index.html",
        text: "Conheça a Trilha Curricular Alicerces das matérias de português, matemática, ciências, história e geografia",
      },
    ],
  };

  const SERIE_LABELS = {
    "1-ano": "1º ano",
    "3-ano": "3º ano",
    "5-ano": "5º ano",
    "7-ano": "7º ano",
    "9-ano": "9º ano",
  };

  const normalizeSerieId = (raw) => {
    if (!raw) return null;
    const cleaned = String(raw)
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const anoMatch = cleaned.match(/\b(\d{1,2})\s*[oº°]?\s*-?\s*ano\b/);
    if (anoMatch) {
      return `${anoMatch[1]}-ano`;
    }
    const bareMatch = cleaned.match(/^(\d{1,2})$/);
    if (bareMatch) {
      return `${bareMatch[1]}-ano`;
    }
    return null;
  };

  const resolveBasicSerieId = (turma) => {
    if (Array.isArray(turma?.series)) {
      for (const s of turma.series) {
        const id = normalizeSerieId(s);
        if (id && ALICERCES_MATERIAL_CTAS_BY_SERIE[id]) {
          return id;
        }
      }
    }
    const fromNivel = normalizeSerieId(turma?.publico?.nivel);
    if (fromNivel && ALICERCES_MATERIAL_CTAS_BY_SERIE[fromNivel]) {
      return fromNivel;
    }
    const fromRotulo = normalizeSerieId(turma?.publico?.rotulo);
    if (fromRotulo && ALICERCES_MATERIAL_CTAS_BY_SERIE[fromRotulo]) {
      return fromRotulo;
    }
    return null;
  };

  const normalizeMaterialHref = (raw) => {
    const clean = String(raw || "").trim();
    if (!clean) return "";
    if (/^(https?:\/\/|mailto:|tel:)/i.test(clean)) return clean;
    if (/^(\.?\.?\/)?assets\//i.test(clean) || clean.startsWith("/")) return clean;
    if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(clean)) return `https://${clean}`;
    return clean;
  };

  const getMaterialItems = (material) => {
    const links = material && material.links && typeof material.links === "object"
      ? material.links
      : null;
    if (!links) return [];

    if (Array.isArray(links.itens) && links.itens.length > 0) {
      return links.itens
        .filter((it) => it && typeof it === "object" && typeof it.url === "string" && it.url.trim())
        .map((it) => {
          const url = normalizeMaterialHref(it.url);
          const isPdf = it.tipo === "pdf" || /\.pdf(\?|#|$)/i.test(url);
          return {
            tipo: isPdf ? "pdf" : "link",
            url,
            titulo: typeof it.titulo === "string" ? it.titulo.trim() : "",
          };
        });
    }

    const rawUrl =
      (typeof links.pdfUrl === "string" && links.pdfUrl.trim()) ||
      (typeof links.url === "string" && links.url.trim()) ||
      (typeof links.planoCurricular === "string" && links.planoCurricular.trim()) ||
      "";
    if (!rawUrl) return [];

    const url = normalizeMaterialHref(rawUrl);
    const isPdf = links.tipo === "pdf" || Boolean(links.pdfUrl) || /\.pdf(\?|#|$)/i.test(url);
    return [{ tipo: isPdf ? "pdf" : "link", url, titulo: "" }];
  };

  const buildProfessorProfileUrl = (professor, turma) => {
    const params = new URLSearchParams();
    params.set("professor", professor.id);
    if (turma && turma.ofertaId) {
      params.set("materia", turma.ofertaId);
    }
    if (turma && turma.id) {
      params.set("turma", turma.id);
    }
    return `professor.html?${params.toString()}`;
  };

  const showMessage = (title, message) => {
    document.title = `${title} | Conectados na Verdade`;
    content.replaceChildren();
    const heading = document.createElement("h1");
    heading.textContent = title;
    const paragraph = document.createElement("p");
    paragraph.textContent = message;
    content.append(heading, paragraph);
  };

  if (!turmaId) {
    const message = window.location.protocol === "file:"
      ? "A prévia por arquivo local não preserva o parâmetro. Abra por HTTP."
      : "Use um link como professor-turma.html?turma=ING_11_SEG_A_QUI_MAR.";
    showMessage("Turma não informada", message);
    return;
  }

  const loadData = typeof window.loadSiteData === "function"
    ? () => window.loadSiteData()
    : () => fetch("api/site-data.php?action=latest&t=" + Date.now(), { cache: "no-store" })
        .then((response) => {
          if (!response.ok) throw new Error("Falha ao carregar os dados do banco de dados.");
          return response.json();
        })
        .then((payload) => {
          if (!payload || !payload.sucesso || !payload.data) {
            throw new Error((payload && payload.erro) || "Falha ao carregar os dados.");
          }
          return payload.data;
        });

  loadData()
    .then((data) => {
      const turma = data.turmas.find((item) => item.id === turmaId && item.ativo);
      if (!turma) {
        showMessage("Turma não encontrada", "Confira o endereço usado para abrir esta página.");
        return;
      }

      const professor = data.professores.find((item) => item.id === turma.professorId && item.ativo);
      if (!professor) {
        showMessage("Professor não encontrado", "Dados do professor indisponíveis.");
        return;
      }

      const topbar = document.querySelector(".topbar-title strong");
      if (topbar) topbar.textContent = "Voltar";

      const oferta = (data.ofertas || []).find(o => o.id === turma.ofertaId);
      const materiaFallback = !oferta
        ? (data.materias || []).find(
            (m) =>
              m.id === turma.ofertaId ||
              (Array.isArray(m.ofertaIds) && m.ofertaIds.includes(turma.ofertaId))
          )
        : null;
      const fallbackNames = {
        ingles: "Inglês",
        portugues: "Português",
        matematica: "Matemática",
        historia: "História",
        geografia: "Geografia",
        ciencias: "Ciências e Fé",
        "quimica-fisica": "Introdução à Física e Química",
        espanhol: "Espanhol",
        hebraico: "Hebraico",
        musica: "Música",
        tutoria: "Tutoria",
        xadrez: "Xadrez",
        "astronomia-e-fe": "Astronomia e Fé",
        "the-maker-cientistas": "The Maker Cientistas",
      };
      const subjectName =
        oferta?.nome ||
        fallbackNames[turma.ofertaId] ||
        materiaFallback?.nome ||
        "Matéria";
      document.title = `${subjectName} com ${professor.nome} | Conectados na Verdade`;

      content.replaceChildren();

      // Card da Matéria (Turma)
      const subjectCard = document.createElement("section");
      subjectCard.className = "subject-card";

      // Cabeçalho
      const header = document.createElement("header");
      header.className = "subject-heading";
      
      const kicker = document.createElement("img");
      kicker.className = "online-mark";
      kicker.src = "assets/img/logo_conectados.png";
      kicker.alt = "";
      
      const title = document.createElement("h1");
      const tratamento = (turma.ofertaId !== "ingles" && professor.tratamento === "Teacher")
        ? "Professora"
        : professor.tratamento;
      title.innerHTML = `${subjectName} <br><span class="subject-name" style="font-size: 0.6em; line-height: 1.2;">${tratamento} ${professor.nome}</span>`;
      
      const meta = document.createElement("p");
      meta.className = "subject-meta";
      
      const diasNomes = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
      const diasStr = turma.dias ? turma.dias.map(d => diasNomes[d]).join(", ") : "";

      const precoCentavos = turma.precoCentavos ?? data.precoCentavos;
      const precoFormatado = precoCentavos != null
        ? (precoCentavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
        : null;
      
      meta.innerHTML = `<span><i>◷</i><b class="subject-hours">${turma.horaInicio} (${diasStr})</b></span>`
        + (precoFormatado ? `<span><i>◉</i><b class="subject-price">${precoFormatado}</b></span>` : "");
      
      header.append(kicker, title, meta);
      subjectCard.append(header);

      // Menu de Ações
      const nav = document.createElement("nav");
      nav.className = "subject-actions";
      nav.setAttribute("aria-label", "Opções da turma");

      // 1. Conheça o professor
      if (professor.id !== "a-definir") {
        const profHref = buildProfessorProfileUrl(professor, turma);
        nav.innerHTML += `
          <a class="subject-action" href="${profHref}">
            <b class="subject-icon"><img src="assets/icons/teacher-1.png" alt="" /></b>
            <span>Conheça o(a) <em>professor(a)</em></span>
          </a>
        `;
      }

      // 2. Conheça esta matéria (sempre visível)
      nav.innerHTML += `
        <a class="subject-action" href="turma-mensagem.html?turma=${encodeURIComponent(turma.id)}#informacoes-adicionais">
          <b class="subject-icon"><img src="assets/icons/click.png" alt="" /></b>
          <span>Conheça esta <em>matéria</em></span>
        </a>
      `;

      // 3. Aulas online (Vídeos desabilitados temporariamente - Moodle em breve)
      nav.innerHTML += `
        <a class="subject-action is-disabled" href="javascript:void(0)" style="opacity: 0.55; cursor: default; pointer-events: none;">
          <b class="subject-icon"><img src="assets/icons/video.png" alt="" /></b>
          <span>Veja um trecho das <em>aulas online</em> <em style="font-weight: normal; opacity: 0.85;">(em breve)</em></span>
        </a>
      `;

      // 4. Grade de Horários (para matérias básicas) ou Material Utilizado (demais matérias)
      const basicSubjects = ["ciencias", "historia", "geografia", "matematica", "portugues"];
      const normalizedOfertaId = String(turma.ofertaId || "").trim().toLowerCase();
      const normalizedMateriaId = String(oferta?.materiaId || "").trim().toLowerCase();
      const isBasicSubject =
        basicSubjects.includes(normalizedOfertaId) ||
        basicSubjects.includes(normalizedMateriaId);
      const resolvedSerieId = isBasicSubject ? resolveBasicSerieId(turma) : null;

      if (isBasicSubject) {
        if (resolvedSerieId) {
          const nivelLabel = turma.publico?.nivel || SERIE_LABELS[resolvedSerieId] || resolvedSerieId;
          nav.innerHTML += `
            <a class="subject-action" href="horarios.html?serie=${encodeURIComponent(resolvedSerieId)}">
              <b class="subject-icon"><img src="assets/icons/calendar.png" alt="" /></b>
              <span>Grade de <em>horários</em> (${nivelLabel})</span>
            </a>
          `;
        }
      } else {
        const linkedMaterial = turma.materialId
          ? (data.materiais || []).find((m) => m.id === turma.materialId)
          : null;
        const materialItems = getMaterialItems(linkedMaterial);
        if (turma.materialUrl) {
          const directUrl = normalizeMaterialHref(turma.materialUrl);
          if (directUrl && !materialItems.some((it) => it.url === directUrl)) {
            materialItems.unshift({
              tipo: /\.pdf(\?|#|$)/i.test(directUrl) ? "pdf" : "link",
              url: directUrl,
              titulo: "",
            });
          }
        }

        if (materialItems.length > 1) {
          nav.innerHTML += `
            <a class="subject-action" href="turma-material.html?turma=${encodeURIComponent(turma.id)}">
              <b class="subject-icon"><img src="assets/icons/book.png" alt="" /></b>
              <span>Confira o <em>material</em> utilizado</span>
            </a>
          `;
        } else {
          const resolvedMaterialUrl = materialItems[0]?.url || "";
          const hasMaterial = Boolean(resolvedMaterialUrl);
          const materialHref = resolvedMaterialUrl || `material-em-fase-escolha.html?turma=${encodeURIComponent(turma.id)}`;
          nav.innerHTML += `
            <a class="subject-action" href="${materialHref}" ${hasMaterial ? 'target="_blank" rel="noopener"' : ''}>
              <b class="subject-icon"><img src="assets/icons/book.png" alt="" /></b>
              <span>Confira o <em>material</em> utilizado</span>
            </a>
          `;
        }
      }

      // 5. Conheça os planos de valores
      nav.innerHTML += `
        <a class="subject-action" href="valores.html">
          <b class="subject-icon"><img src="assets/icons/badge.png" alt="" /></b>
          <span>Conheça os <em>planos de valores</em></span>
        </a>
      `;

      // 6. Matrícula das aulas online
      nav.innerHTML += `
        <a class="subject-action subject-schedule" href="matriculas-online.html?turma=${encodeURIComponent(turma.id)}">
          <b class="subject-icon"><img src="assets/icons/cart-round.png" alt="" /></b>
          <span>Matrícula das <em>aulas online</em></span>
        </a>
      `;

      // 7. Depoimentos
      if (professor.id !== "a-definir") {
        const depoHref = turma.ofertaId === "tutoria"
          ? "depoimentos/depoimentos-tutoria.html"
          : `depoimentos/depoimentos-ingles.html?professor=${encodeURIComponent(professor.id)}&materia=${encodeURIComponent(turma.ofertaId)}`;
        nav.innerHTML += `
          <a class="subject-action" href="${depoHref}">
            <b class="subject-icon"><img src="assets/icons/heart.png" alt="" /></b>
            <span><em>Depoimentos</em> das famílias</span>
          </a>
        `;
      }

      subjectCard.append(nav);

      if (isBasicSubject && resolvedSerieId && ALICERCES_MATERIAL_CTAS_BY_SERIE[resolvedSerieId]) {
        const ctasWrap = document.createElement("div");
        ctasWrap.className = "subject-material-ctas";
        ALICERCES_MATERIAL_CTAS_BY_SERIE[resolvedSerieId].forEach((cta) => {
          if (!cta || !cta.href || !cta.text) return;
          const link = document.createElement("a");
          link.className = "schedule-cta";
          link.href = cta.href;
          link.target = "_blank";
          link.rel = "noopener";
          link.textContent = cta.text;
          ctasWrap.append(link);
        });
        if (ctasWrap.childElementCount > 0) {
          subjectCard.append(ctasWrap);
        }
      }

      content.append(subjectCard);
    })
    .catch((err) => {
      console.error(err);
      const message = window.location.protocol === "file:"
        ? "A leitura do JSON requer HTTP."
        : "Não foi possível carregar os dados agora.";
      showMessage("Página indisponível", message);
    });
})();
