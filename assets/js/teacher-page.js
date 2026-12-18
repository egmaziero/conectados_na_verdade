(() => {
  const content = document.querySelector("[data-teacher-content]");
  const statusCard = document.querySelector("[data-teacher-status]");
  const modal = document.querySelector("[data-teacher-modal]");
  const modalCard = modal ? modal.querySelector(".modal-card") : null;
  const openBtn = document.querySelector("[data-teacher-bio-open]");
  const closeTriggers = document.querySelectorAll("[data-teacher-bio-close]");
  const frame = document.querySelector("[data-teacher-frame]");
  const topbar = document.querySelector("[data-teacher-topbar]");
  const searchParams = new URLSearchParams(window.location.search);
  const professorParam = searchParams.get("professor");
  const materiaParam = searchParams.get("materia");
  const turmaParam = searchParams.get("turma");

  const openBioModal = () => {
    if (!modal) return;
    modal.hidden = false;
    if (openBtn) openBtn.setAttribute("aria-expanded", "true");
    document.body.style.overflow = "hidden";
    if (modalCard) modalCard.scrollTop = 0;
    const closeBtn = modal.querySelector(".modal-close");
    if (closeBtn) closeBtn.focus();
  };

  const closeBioModal = ({ restoreFocus = true } = {}) => {
    if (!modal || modal.hidden) return;
    modal.querySelectorAll("audio").forEach((audio) => {
      if (!audio.paused) audio.pause();
    });
    modal.hidden = true;
    if (openBtn) {
      openBtn.setAttribute("aria-expanded", "false");
      if (restoreFocus && !openBtn.hidden && !openBtn.disabled) {
        openBtn.focus();
      }
    }
    document.body.style.overflow = "";
  };

  if (openBtn) {
    openBtn.addEventListener("click", openBioModal);
  }
  closeTriggers.forEach((trigger) => {
    trigger.addEventListener("click", () => closeBioModal());
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal && !modal.hidden) {
      closeBioModal();
    }
  });

  const normalizeKey = (s) =>
    (s || "")
      .toString()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

  const normalizeCompact = (s) =>
    (s || "")
      .toString()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\b(e|a|de|da|do)\b/g, "")
      .replace(/[^a-z0-9]/g, "");

  const findSubjectPresentation = (professor, materiaKey, data) => {
    if (!professor || !materiaKey) return null;
    const rawMap =
      professor.apresentacoesPorMateria ||
      professor.porMateria ||
      professor.materias ||
      null;
    if (!rawMap) return null;

    const targetNorm = normalizeKey(materiaKey);
    const targetCompact = normalizeCompact(materiaKey);

    // Também descobre o nome da oferta/matéria para permitir casamento por nome ou slug
    const ofertaObj = (data?.ofertas || []).find(
      (o) => normalizeKey(o.id) === targetNorm || normalizeCompact(o.id) === targetCompact
    );
    const materiaObj = (data?.materias || []).find(
      (m) => normalizeKey(m.id) === targetNorm || normalizeCompact(m.id) === targetCompact
    );
    const candidateNormals = new Set(
      [
        targetNorm,
        ofertaObj && normalizeKey(ofertaObj.id),
        ofertaObj && normalizeKey(ofertaObj.materiaId),
        ofertaObj && normalizeKey(ofertaObj.nome),
        materiaObj && normalizeKey(materiaObj.id),
        materiaObj && normalizeKey(materiaObj.nome)
      ].filter(Boolean)
    );
    const candidateCompacts = new Set(
      [
        targetCompact,
        ofertaObj && normalizeCompact(ofertaObj.id),
        ofertaObj && normalizeCompact(ofertaObj.materiaId),
        ofertaObj && normalizeCompact(ofertaObj.nome),
        materiaObj && normalizeCompact(materiaObj.id),
        materiaObj && normalizeCompact(materiaObj.nome)
      ].filter(Boolean)
    );

    if (Array.isArray(rawMap)) {
      return (
        rawMap.find((entry) => {
          const entryKey = entry?.materiaId || entry?.ofertaId || entry?.materia || entry?.id;
          if (!entryKey) return false;
          return (
            candidateNormals.has(normalizeKey(entryKey)) ||
            candidateCompacts.has(normalizeCompact(entryKey))
          );
        }) || null
      );
    }

    if (typeof rawMap === "object") {
      if (rawMap[materiaKey]) return rawMap[materiaKey];
      for (const [key, val] of Object.entries(rawMap)) {
        if (
          candidateNormals.has(normalizeKey(key)) ||
          candidateCompacts.has(normalizeCompact(key))
        ) {
          return val;
        }
      }
    }

    return null;
  };

  const parseBiografiaValue = (raw) => {
    if (Array.isArray(raw)) {
      const cleaned = raw.map((p) => (p || "").toString().trim()).filter(Boolean);
      return cleaned.length > 0 ? cleaned : null;
    }
    if (typeof raw === "string" && raw.trim()) {
      const cleaned = raw
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      return cleaned.length > 0 ? cleaned : null;
    }
    return null;
  };

  const extractCustomFoto = (obj) => {
    if (!obj || typeof obj !== "object") return null;
    const raw =
      obj.fotoEspecificaUrl ||
      obj.fotoEpecificaUrl ||
      obj.fotoProfessorUrl ||
      obj.fotoUrl ||
      null;
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  };

  const extractCustomBiografia = (obj) => {
    if (!obj || typeof obj !== "object") return null;
    const raw =
      obj.apresentacaoEspecifica ??
      obj.apresentacaoEpecifica ??
      obj.textoEspecifico ??
      obj.textoEpecifico ??
      obj.mensagemEspecifica ??
      obj.mensagemEpecifica ??
      obj.labelApresentacao ??
      obj.biografiaEspecifica ??
      obj.biografiaEpecifica ??
      obj.biografiaProfessor ??
      obj.biografia ??
      null;
    return parseBiografiaValue(raw);
  };

  const extractCustomVersiculo = (obj) => {
    if (!obj || typeof obj !== "object") return null;
    const raw =
      obj.versiculoEspecifico ??
      obj.versiculoEpecifico ??
      obj.versiculoProfessor ??
      obj.versiculo ??
      null;
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  };

  const extractCustomAudio = (obj, defaultDescricao = "") => {
    if (!obj || typeof obj !== "object") return null;
    if (obj.audio && typeof obj.audio.url === "string" && obj.audio.url.trim()) {
      return {
        url: obj.audio.url.trim(),
        descricao: obj.audio.descricao || defaultDescricao
      };
    }
    const rawUrl =
      obj.audioUrl ||
      obj.audioEspecificoUrl ||
      obj.audioEpecificoUrl ||
      null;
    if (typeof rawUrl === "string" && rawUrl.trim()) {
      return {
        url: rawUrl.trim(),
        descricao:
          obj.audioDescricao ||
          obj.audioEspecificoTitulo ||
          obj.audioEpecificoTitulo ||
          obj.audioTitulo ||
          defaultDescricao
      };
    }
    return null;
  };

  const findMatchingTurmas = (professor, materiaKey, currentTurma, data) => {
    const list = [];
    if (currentTurma) list.push(currentTurma);
    if (!professor || !materiaKey) return list;

    const targetNorm = normalizeKey(materiaKey);
    const targetCompact = normalizeCompact(materiaKey);

    (data?.turmas || []).forEach((t) => {
      if (!t || t.professorId !== professor.id || t === currentTurma) return;
      if (
        normalizeKey(t.ofertaId) === targetNorm ||
        normalizeCompact(t.ofertaId) === targetCompact
      ) {
        list.push(t);
      }
    });

    return list;
  };

  const resolveProfessorPresentation = (professor, materiaKey, turma, data) => {
    const especifico = findSubjectPresentation(professor, materiaKey, data) || {};
    const matchingTurmas = findMatchingTurmas(professor, materiaKey, turma, data);
    const sources = [
      ...(turma ? [turma] : []),
      especifico,
      ...matchingTurmas.filter((t) => t !== turma)
    ];

    const defaultFoto = professor.fotoUrl || null;
    const fotoCandidates = sources.map(extractCustomFoto).filter(Boolean);
    const fotoUrl =
      fotoCandidates.find((f) => f !== defaultFoto) ||
      fotoCandidates[0] ||
      defaultFoto;

    const defaultBio = Array.isArray(professor.biografia) ? professor.biografia : [];
    const defaultBioJson = JSON.stringify(defaultBio);
    const bioCandidates = sources.map(extractCustomBiografia).filter(Boolean);
    const biografia =
      bioCandidates.find((b) => JSON.stringify(b) !== defaultBioJson) ||
      bioCandidates[0] ||
      defaultBio;

    const defaultVersiculo = professor.versiculo || "";
    const versiculoCandidates = sources.map(extractCustomVersiculo).filter(Boolean);
    const versiculo =
      versiculoCandidates.find((v) => v !== defaultVersiculo) ||
      versiculoCandidates[0] ||
      defaultVersiculo;

    const defaultAudio = professor.audio || null;
    const defaultAudioUrl = defaultAudio?.url || "";
    const defaultAudioDesc = defaultAudio?.descricao || "";
    const audioCandidates = sources
      .map((s) => extractCustomAudio(s, defaultAudioDesc))
      .filter(Boolean);
    const audio =
      audioCandidates.find((a) => a.url !== defaultAudioUrl) ||
      audioCandidates[0] ||
      defaultAudio;

    let tratamento = especifico.tratamento || turma?.tratamentoProfessor || professor.tratamento;
    if (
      !especifico.tratamento &&
      !turma?.tratamentoProfessor &&
      materiaKey &&
      normalizeKey(materiaKey) !== "ingles" &&
      professor.tratamento === "Teacher"
    ) {
      tratamento = "Professora";
    }

    return {
      id: professor.id,
      nome: especifico.nome || professor.nome,
      tratamento,
      fotoUrl,
      biografia,
      versiculo,
      audio
    };
  };

  const showMessage = (title, message) => {
    document.title = `${title} | Conectados na Verdade`;
    closeBioModal({ restoreFocus: false });
    if (openBtn) {
      openBtn.hidden = true;
      openBtn.disabled = true;
    }
    const target = statusCard || content;
    if (!target) return;
    target.replaceChildren();
    const heading = document.createElement("h1");
    heading.textContent = title;
    const paragraph = document.createElement("p");
    paragraph.textContent = message;
    target.append(heading, paragraph);
    if (statusCard) statusCard.hidden = false;
  };

  if (!professorParam && !turmaParam) {
    const message = window.location.protocol === "file:"
      ? "A prévia por arquivo local não preserva o parâmetro nesta visualização. Abra o site por HTTP e use professor.html?professor=karine-guillem."
      : "Use um link como professor.html?professor=karine-guillem.";
    showMessage("Professor não informado", message);
    return;
  }

  const loadData = typeof window.loadSiteData === "function"
    ? () => window.loadSiteData()
    : () => fetch("api/site-data.php?action=latest&t=" + Date.now(), { cache: "no-store" })
        .then((response) => {
          if (!response.ok) throw new Error("Falha ao carregar os perfis do banco de dados.");
          return response.json();
        })
        .then((payload) => {
          if (!payload || !payload.sucesso || !payload.data) {
            throw new Error((payload && payload.erro) || "Falha ao carregar os perfis.");
          }
          return payload.data;
        });

  loadData()
    .then((data) => {
      const turma = turmaParam
        ? (data.turmas || []).find((item) => item.id === turmaParam && item.ativo)
        : null;
      const professorId = professorParam || turma?.professorId;
      const materiaKey = materiaParam || turma?.ofertaId || null;

      const professor = (data.professores || []).find(
        (item) => item.id === professorId && item.ativo
      );
      if (!professor) {
        showMessage("Professor não encontrado", "Confira o endereço usado para abrir este perfil.");
        return;
      }

      const perfil = resolveProfessorPresentation(professor, materiaKey, turma, data);

      document.title = `${perfil.tratamento} ${perfil.nome} | Conectados na Verdade`;
      topbar.textContent = "Voltar";
      if (perfil.fotoUrl) frame.style.backgroundImage = `url("${encodeURI(perfil.fotoUrl)}")`;
      if (statusCard) statusCard.hidden = true;

      content.replaceChildren();
      const kicker = document.createElement("p");
      kicker.className = "kicker";
      kicker.textContent = perfil.tratamento;
      const heading = document.createElement("h1");
      heading.id = "teacher-bio-title";
      heading.textContent = perfil.nome;
      content.append(kicker, heading);

      (perfil.biografia || []).forEach((texto) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = texto;
        content.append(paragraph);
      });

      if (perfil.versiculo) {
        const verse = document.createElement("p");
        verse.className = "teacher-verse";
        verse.textContent = perfil.versiculo;
        content.append(verse);
      }

      if (perfil.audio && perfil.audio.url) {
        const audioBox = document.createElement("div");
        audioBox.className = "teacher-audio-box";
        audioBox.style.marginTop = "16px";
        audioBox.style.padding = "10px 14px";
        audioBox.style.background = "rgba(255, 255, 255, 0.75)";
        audioBox.style.borderRadius = "12px";
        audioBox.style.border = "1px solid rgba(223, 207, 188, 0.6)";

        const audioTitle = document.createElement("p");
        audioTitle.style.fontWeight = "bold";
        audioTitle.style.fontSize = "14px";
        audioTitle.style.marginBottom = "8px";
        audioTitle.style.color = "#4a3424";
        audioTitle.textContent = "🎙️ Ouça a apresentação:";

        const audioEl = document.createElement("audio");
        audioEl.controls = true;
        audioEl.preload = "metadata";
        audioEl.src = perfil.audio.url;
        audioEl.style.width = "100%";
        audioEl.style.display = "block";

        audioBox.append(audioTitle, audioEl);
        content.append(audioBox);
      }

      if (openBtn) {
        openBtn.hidden = false;
        openBtn.disabled = false;
      }
    })
    .catch(() => {
      const message = window.location.protocol === "file:"
        ? "A leitura do JSON requer que o site seja aberto por HTTP, não diretamente por file://."
        : "Não foi possível carregar os dados do professor agora.";
      showMessage("Perfil indisponível", message);
    });
})();
