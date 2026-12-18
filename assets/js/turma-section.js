(() => {
  const content = document.querySelector(".teacher-bio");
  const turmaId = new URLSearchParams(window.location.search).get("turma");
  const sectionType = document.body.getAttribute("data-section");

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
    showMessage("Turma não informada", "Use um link com o parâmetro turma.");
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
        showMessage("Turma não encontrada", "Turma inválida.");
        return;
      }

      const professor = data.professores.find((item) => item.id === turma.professorId && item.ativo);
      content.replaceChildren();

      const kicker = document.createElement("p");
      kicker.className = "kicker";
      
      const heading = document.createElement("h1");

      const normalizeHref = (val) => {
        const clean = String(val || "").trim();
        if (!clean) return "";
        if (/^(https?:\/\/|mailto:|tel:)/i.test(clean)) return clean;
        if (/^(\.?\.?\/)?assets\//i.test(clean) || clean.startsWith("/")) return clean;
        return `https://${clean}`;
      };

      const getLinkHost = (href) => {
        try {
          return new URL(href).hostname.replace(/^www\./i, "");
        } catch (e) {
          return "";
        }
      };

      const createCardBox = () => {
        const box = document.createElement("div");
        box.className = "turma-audio-box";
        box.style.background = "rgba(255, 255, 255, 0.78)";
        box.style.border = "1px solid rgba(223, 207, 188, 0.7)";
        box.style.borderRadius = "14px";
        box.style.padding = "12px 14px";
        box.style.boxShadow = "0 3px 10px rgba(35, 20, 10, 0.05)";
        box.style.transition = "box-shadow 0.3s ease, border-color 0.3s ease";
        return box;
      };

      const appendCardTitle = (box, text) => {
        const titleEl = document.createElement("p");
        titleEl.style.fontWeight = "bold";
        titleEl.style.fontSize = "13.5px";
        titleEl.style.color = "#4a3424";
        titleEl.style.marginBottom = "8px";
        titleEl.style.lineHeight = "1.35";
        titleEl.textContent = text;
        box.append(titleEl);
      };

      if (sectionType === "detalhes") {
        kicker.textContent = "Detalhes da Turma";
        heading.textContent = `${professor ? professor.tratamento + ' ' + professor.nome : 'Professor'}`;
        
        const diasNomes = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
        const diasStr = turma.dias ? turma.dias.map(d => diasNomes[d]).join(", ") : "";
        
        let publicoStr = turma.publico?.rotulo || "";
        if (!publicoStr && turma.publico?.idadeMin && turma.publico?.idadeMax) {
            publicoStr = `${turma.publico.idadeMin} a ${turma.publico.idadeMax} anos`;
        }

        const info = document.createElement("p");
        info.innerHTML = `
          <strong>Público:</strong> ${publicoStr} - ${turma.publico?.nivel || ""}<br/>
          <strong>Horário:</strong> ${turma.horaInicio} (${turma.duracaoMinutos} min)<br/>
          <strong>Dias:</strong> ${diasStr}
        `;
        content.append(kicker, heading, info);
      } 
      else if (sectionType === "mensagem") {
        const isInfoHash = ["#informacoes-adicionais", "#trilha", "#trilha-curricular"].includes(window.location.hash);
        kicker.textContent = isInfoHash ? "Informações" : "Mensagem";
        heading.textContent = "Para a Turma";
        content.append(kicker, heading);

        const isAudioResource = (val) => {
          const clean = String(val || "").trim();
          if (!clean) return false;
          if (/\.(ogg|opus|mp3|m4a|wav|aac|webm|mp4)(\?|#|$)/i.test(clean)) return true;
          if (/^(\.?\/)?assets\/audio\//i.test(clean)) return true;
          return false;
        };

        const extractYouTubeId = (val) => {
          const clean = String(val || "").trim();
          const match = clean.match(
            /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/i
          );
          return match ? match[1] : null;
        };

        const appendRichText = (parentEl, rawText) => {
          const paragraphs = String(rawText || "")
            .replace(/\r\n/g, "\n")
            .split(/\n\s*\n/)
            .map((p) => p.trim())
            .filter(Boolean);

          const urlRegex = /(https?:\/\/[^\s<>"']+)/gi;

          paragraphs.forEach((para, idx) => {
            const pEl = document.createElement("p");
            pEl.style.fontSize = "13.5px";
            pEl.style.color = "#4a3424";
            pEl.style.lineHeight = "1.55";
            pEl.style.margin = idx === paragraphs.length - 1 ? "0" : "0 0 10px 0";
            pEl.style.wordBreak = "break-word";

            const lines = para.split("\n");
            lines.forEach((line, lineIdx) => {
              if (lineIdx > 0) pEl.append(document.createElement("br"));
              let lastIndex = 0;
              line.replace(urlRegex, (match, _p1, offset) => {
                if (offset > lastIndex) {
                  pEl.append(document.createTextNode(line.slice(lastIndex, offset)));
                }
                const a = document.createElement("a");
                a.href = match;
                a.target = "_blank";
                a.rel = "noopener noreferrer";
                a.textContent = match;
                a.style.color = "#9b4d16";
                a.style.textDecoration = "underline";
                a.style.fontWeight = "600";
                pEl.append(a);
                lastIndex = offset + match.length;
                return match;
              });
              if (lastIndex < line.length) {
                pEl.append(document.createTextNode(line.slice(lastIndex)));
              }
            });

            parentEl.append(pEl);
          });
        };

        // Coleta áudios de apresentação disponíveis para a turma
        const audios = [];

        // 1. Array de áudios explícito no JSON (caso exista)
        if (Array.isArray(turma.audios)) {
          turma.audios.forEach((item) => {
            if (typeof item === "string" && item.trim()) {
              audios.push({ url: item.trim(), titulo: "Áudio", icon: "🎙️" });
            } else if (item && item.url) {
              audios.push({
                url: item.url.trim(),
                titulo: item.titulo || item.descricao || "Áudio",
                icon: "🎙️"
              });
            }
          });
        }

        // 2. Áudio principal / específico da turma ou apresentação do professor
        const materiaCfg =
          professor &&
          professor.apresentacoesPorMateria &&
          turma.ofertaId
            ? professor.apresentacoesPorMateria[turma.ofertaId]
            : null;
        const audioPrincipalUrl =
          turma.audioEpecificoUrl ||
          turma.audioEspecificoUrl ||
          (materiaCfg && ((materiaCfg.audio && materiaCfg.audio.url) || materiaCfg.audioUrl)) ||
          (professor && professor.audio && professor.audio.url);
        if (audioPrincipalUrl && !audios.some(a => a.url === audioPrincipalUrl)) {
          let tituloPrincipal =
            turma.audioEpecificoTitulo ||
            turma.audioEspecificoTitulo ||
            turma.audioTitulo ||
            (materiaCfg && ((materiaCfg.audio && materiaCfg.audio.descricao) || materiaCfg.audioDescricao));
          if (!tituloPrincipal) {
            if (professor && professor.nome) {
              const trat = professor.tratamento ? professor.tratamento + " " : "";
              tituloPrincipal = `Áudio de Apresentação – ${trat}${professor.nome}`;
            } else {
              tituloPrincipal = "Áudio de Apresentação";
            }
          }
          audios.push({
            url: audioPrincipalUrl,
            titulo: tituloPrincipal,
            icon: "🎙️",
            tipo: "apresentacao"
          });
        } else if (!audioPrincipalUrl && audios.length === 0) {
          const trat = (professor && professor.tratamento) ? professor.tratamento + " " : "";
          const profNome = professor ? `${trat}${professor.nome}` : "";
          audios.push({
            url: null,
            titulo: profNome ? `Áudio de Apresentação – ${profNome}` : "Áudio de Apresentação",
            icon: "🎙️",
            tipo: "apresentacao"
          });
        }

        const container = document.createElement("div");
        container.className = "turma-audios-container";
        container.style.display = "flex";
        container.style.flexDirection = "column";
        container.style.gap = "14px";
        container.style.marginTop = "18px";
        container.style.width = "100%";

        const bindExclusiveAudioPlay = (audioEl) => {
          audioEl.addEventListener("play", () => {
            container.querySelectorAll("audio").forEach((other) => {
              if (other !== audioEl && !other.paused) {
                other.pause();
              }
            });
          });
        };

        // Renderiza áudios de apresentação
        audios.forEach((audioItem) => {
          const box = createCardBox();
          if (audioItem.titulo) {
            appendCardTitle(box, `${audioItem.icon || "🎙️"} ${audioItem.titulo}`);
          }

          if (audioItem.url) {
            const audioEl = document.createElement("audio");
            audioEl.controls = true;
            audioEl.preload = "metadata";
            audioEl.src = audioItem.url;
            audioEl.style.width = "100%";
            audioEl.style.display = "block";
            bindExclusiveAudioPlay(audioEl);
            box.append(audioEl);
          } else {
            const pendingBox = document.createElement("div");
            pendingBox.style.padding = "10px 12px";
            pendingBox.style.background = "rgba(246, 237, 224, 0.6)";
            pendingBox.style.border = "1px dashed rgba(143, 95, 53, 0.35)";
            pendingBox.style.borderRadius = "10px";
            pendingBox.style.fontSize = "12.5px";
            pendingBox.style.color = "#7a583e";
            pendingBox.style.lineHeight = "1.4";
            pendingBox.style.display = "flex";
            pendingBox.style.alignItems = "center";
            pendingBox.style.gap = "8px";
            pendingBox.innerHTML = `<span>⏳</span><span>Áudio de apresentação em gravação. Em breve disponível aqui!</span>`;
            box.append(pendingBox);
          }

          container.append(box);
        });

        // 3. Seção de Informações Adicionais (Texto + Link/Áudio 1 + Link/Áudio 2)
        const infoTexto = String(turma.infoAdicionalTexto || "").trim();
        const info1Url = String(
          turma.audioExtraUrl ||
          turma.audioTrilhaCurricularUrl ||
          turma.audioCurriculoUrl ||
          turma.audioSegundoUrl ||
          turma.audioIaUrl ||
          ""
        ).trim();
        const info1Titulo = String(
          turma.audioExtraTitulo ||
          turma.audioTrilhaCurricularTitulo ||
          turma.audioCurriculoTitulo ||
          turma.audioSegundoTitulo ||
          turma.audioIaTitulo ||
          ""
        ).trim();
        const info2Url = String(turma.infoAdicional2Url || "").trim();
        const info2Titulo = String(turma.infoAdicional2Titulo || "").trim();

        const renderResourceCard = (rawUrl, customTitle, fallbackTitle) => {
          const box = createCardBox();
          const isAudio = isAudioResource(rawUrl);
          const ytId = !isAudio ? extractYouTubeId(rawUrl) : null;
          const isPdf = !isAudio && !ytId && /\.pdf(\?|#|$)/i.test(rawUrl);
          const icon = isAudio ? "🎧" : (ytId ? "🎬" : (isPdf ? "📄" : "🔗"));
          const defaultLabel = fallbackTitle || (
            isAudio
              ? "Informações adicionais"
              : (ytId ? "Vídeo — Informações adicionais" : (isPdf ? "Documento — Informações adicionais" : "Link — Informações adicionais"))
          );
          appendCardTitle(box, `${icon} ${customTitle || defaultLabel}`);

          if (isAudio) {
            const audioEl = document.createElement("audio");
            audioEl.controls = true;
            audioEl.preload = "metadata";
            audioEl.src = rawUrl;
            audioEl.style.width = "100%";
            audioEl.style.display = "block";
            bindExclusiveAudioPlay(audioEl);
            box.append(audioEl);
          } else if (ytId) {
            const href = normalizeHref(rawUrl);
            const embedWrap = document.createElement("div");
            embedWrap.style.position = "relative";
            embedWrap.style.width = "100%";
            embedWrap.style.paddingBottom = "56.25%";
            embedWrap.style.height = "0";
            embedWrap.style.overflow = "hidden";
            embedWrap.style.borderRadius = "10px";
            embedWrap.style.background = "#1a120c";
            embedWrap.style.marginBottom = "10px";

            const iframe = document.createElement("iframe");
            iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(ytId)}`;
            iframe.title = customTitle || "Vídeo — Informações adicionais";
            iframe.loading = "lazy";
            iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
            iframe.allowFullscreen = true;
            iframe.style.position = "absolute";
            iframe.style.top = "0";
            iframe.style.left = "0";
            iframe.style.width = "100%";
            iframe.style.height = "100%";
            iframe.style.border = "0";
            embedWrap.append(iframe);
            box.append(embedWrap);

            const linkBtn = document.createElement("a");
            linkBtn.className = "cta";
            linkBtn.href = href;
            linkBtn.target = "_blank";
            linkBtn.rel = "noopener noreferrer";
            linkBtn.style.display = "flex";
            linkBtn.style.alignItems = "center";
            linkBtn.style.justifyContent = "center";
            linkBtn.style.textAlign = "center";
            linkBtn.style.marginTop = "4px";
            linkBtn.textContent = "▶️ Abrir vídeo no YouTube";
            box.append(linkBtn);
          } else {
            const href = normalizeHref(rawUrl);
            const host = getLinkHost(href);
            const linkBtn = document.createElement("a");
            linkBtn.className = "cta";
            linkBtn.href = href;
            linkBtn.target = "_blank";
            linkBtn.rel = "noopener noreferrer";
            linkBtn.style.display = "flex";
            linkBtn.style.alignItems = "center";
            linkBtn.style.justifyContent = "center";
            linkBtn.style.textAlign = "center";
            linkBtn.style.marginTop = "4px";
            linkBtn.textContent = isPdf ? "📄 Abrir documento (PDF)" : "🔗 Acessar link";
            box.append(linkBtn);

            if (host) {
              const hostHint = document.createElement("p");
              hostHint.style.fontSize = "11.5px";
              hostHint.style.color = "#85674f";
              hostHint.style.margin = "6px 0 0 0";
              hostHint.style.textAlign = "center";
              hostHint.textContent = host;
              box.append(hostHint);
            }
          }

          return box;
        };

        const infoSection = document.createElement("div");
        infoSection.id = "informacoes-adicionais";
        infoSection.style.display = "flex";
        infoSection.style.flexDirection = "column";
        infoSection.style.gap = "14px";
        infoSection.style.borderRadius = "16px";

        const infoBoxes = [];

        if (infoTexto) {
          const textBox = createCardBox();
          appendCardTitle(textBox, "📝 Informações adicionais");
          appendRichText(textBox, infoTexto);
          infoSection.append(textBox);
          infoBoxes.push(textBox);
        }

        if (info1Url) {
          const fallback1 = infoTexto ? "" : "Informações adicionais";
          const box1 = renderResourceCard(info1Url, info1Titulo, fallback1);
          infoSection.append(box1);
          infoBoxes.push(box1);
        }

        if (info2Url) {
          const box2 = renderResourceCard(info2Url, info2Titulo, "Informações adicionais (2)");
          infoSection.append(box2);
          infoBoxes.push(box2);
        }

        if (infoBoxes.length === 0) {
          const emptyBox = createCardBox();
          appendCardTitle(emptyBox, "ℹ️ Informações adicionais");
          const pendingBox = document.createElement("div");
          pendingBox.style.padding = "10px 12px";
          pendingBox.style.background = "rgba(246, 237, 224, 0.6)";
          pendingBox.style.border = "1px dashed rgba(143, 95, 53, 0.35)";
          pendingBox.style.borderRadius = "10px";
          pendingBox.style.fontSize = "12.5px";
          pendingBox.style.color = "#7a583e";
          pendingBox.style.lineHeight = "1.4";
          pendingBox.style.display = "flex";
          pendingBox.style.alignItems = "center";
          pendingBox.style.gap = "8px";
          pendingBox.innerHTML = `<span>⏳</span><span>Em breve informações adicionais estarão disponíveis aqui!</span>`;
          emptyBox.append(pendingBox);
          infoSection.append(emptyBox);
          infoBoxes.push(emptyBox);
        }

        container.append(infoSection);
        content.append(container);

        // Botão para voltar para a página da turma
        const backBtn = document.createElement("a");
        backBtn.className = "cta";
        backBtn.href = `professor-turma.html?turma=${encodeURIComponent(turma.id)}`;
        backBtn.style.marginTop = "20px";
        backBtn.style.display = "flex";
        backBtn.style.alignItems = "center";
        backBtn.style.justifyContent = "center";
        backBtn.style.textAlign = "center";
        backBtn.textContent = "Voltar para Opções da Turma";
        content.append(backBtn);

        // Efeito de rolagem suave e destaque se veio pelo hash #informacoes-adicionais (ou legado #trilha / #trilha-curricular)
        if (isInfoHash) {
          setTimeout(() => {
            const target = document.getElementById("informacoes-adicionais");
            if (target) {
              target.scrollIntoView({ behavior: "smooth", block: "center" });
              infoBoxes.forEach((b) => {
                b.style.borderColor = "#b3541e";
                b.style.boxShadow = "0 0 0 3px rgba(179, 84, 30, 0.25)";
              });
            }
          }, 150);
        }
      }
      else if (sectionType === "material") {
        kicker.textContent = "Material Recomendado";
        content.append(kicker);

        const getMaterialItems = (mat) => {
          const links = mat && mat.links && typeof mat.links === "object" ? mat.links : null;
          if (!links) return [];

          if (Array.isArray(links.itens) && links.itens.length > 0) {
            return links.itens
              .filter((it) => it && typeof it === "object" && typeof it.url === "string" && it.url.trim())
              .map((it) => {
                const href = normalizeHref(it.url);
                const isPdf = it.tipo === "pdf" || /\.pdf(\?|#|$)/i.test(href);
                return {
                  tipo: isPdf ? "pdf" : "link",
                  url: href,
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

          const href = normalizeHref(rawUrl);
          const isPdf =
            links.tipo === "pdf" ||
            Boolean(links.pdfUrl) ||
            /\.pdf(\?|#|$)/i.test(href);
          return [{ tipo: isPdf ? "pdf" : "link", url: href, titulo: "" }];
        };

        const getPdfDisplayName = (url) => {
          const clean = String(url || "").split(/[?#]/)[0];
          const base = clean.split("/").pop() || "Material.pdf";
          try {
            return decodeURIComponent(base);
          } catch (e) {
            return base;
          }
        };

        const material = (data.materiais || []).find((m) => m.id === turma.materialId);
        const items = getMaterialItems(material);
        if (turma.materialUrl) {
          const directHref = normalizeHref(turma.materialUrl);
          if (directHref && !items.some((it) => it.url === directHref)) {
            items.unshift({
              tipo: /\.pdf(\?|#|$)/i.test(directHref) ? "pdf" : "link",
              url: directHref,
              titulo: "",
            });
          }
        }

        if (material) {
          document.title = `${material.nome} | Conectados na Verdade`;
          heading.textContent = material.nome;
          content.append(heading);

          const formatBrl = (centavos) =>
            (centavos / 100).toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            });
          const hasPreco = material.precoCentavos != null;
          const hasPrecoParcelado = material.precoParceladoCentavos != null;
          const parcelasTxt = material.maxParcelas > 1 ? ` (até ${material.maxParcelas}x)` : "";

          if (hasPreco && hasPrecoParcelado) {
            const infoVista = document.createElement("p");
            infoVista.textContent = `Valor à vista: ${formatBrl(material.precoCentavos)}`;
            content.append(infoVista);

            const infoParcelado = document.createElement("p");
            infoParcelado.textContent = `Valor parcelado: ${formatBrl(material.precoParceladoCentavos)}${parcelasTxt}`;
            content.append(infoParcelado);
          } else if (hasPreco) {
            const info = document.createElement("p");
            info.textContent = `Valor: ${formatBrl(material.precoCentavos)}${parcelasTxt}`;
            content.append(info);
          } else if (hasPrecoParcelado) {
            const infoParcelado = document.createElement("p");
            infoParcelado.textContent = `Valor parcelado: ${formatBrl(material.precoParceladoCentavos)}${parcelasTxt}`;
            content.append(infoParcelado);
          }
        } else {
          heading.textContent = turma.materialId || (items.length > 0 ? "Material da Turma" : "Material não especificado");
          content.append(heading);
        }

        if (items.length === 1 && !items[0].titulo) {
          const item = items[0];
          const isPdf = item.tipo === "pdf";
          const linkBtn = document.createElement("a");
          linkBtn.className = "cta";
          linkBtn.href = item.url;
          linkBtn.target = "_blank";
          linkBtn.rel = "noopener noreferrer";
          linkBtn.style.marginTop = "16px";
          linkBtn.style.display = "flex";
          linkBtn.style.alignItems = "center";
          linkBtn.style.justifyContent = "center";
          linkBtn.style.textAlign = "center";
          linkBtn.textContent = isPdf ? "📄 Abrir Material (PDF)" : "🔗 Acessar Material";
          content.append(linkBtn);
        } else if (items.length > 0) {
          const listWrap = document.createElement("div");
          listWrap.style.display = "flex";
          listWrap.style.flexDirection = "column";
          listWrap.style.gap = "12px";
          listWrap.style.marginTop = "16px";
          listWrap.style.width = "100%";

          items.forEach((item, idx) => {
            const isPdf = item.tipo === "pdf";
            const box = createCardBox();
            const host = !isPdf ? getLinkHost(item.url) : "";
            const fallbackLabel = isPdf
              ? getPdfDisplayName(item.url)
              : (host || `Material ${idx + 1}`);
            const titleText = item.titulo || fallbackLabel;
            const icon = isPdf ? "📄" : "🔗";
            appendCardTitle(box, `${icon} ${titleText}`);

            const linkBtn = document.createElement("a");
            linkBtn.className = "cta";
            linkBtn.href = item.url;
            linkBtn.target = "_blank";
            linkBtn.rel = "noopener noreferrer";
            linkBtn.style.display = "flex";
            linkBtn.style.alignItems = "center";
            linkBtn.style.justifyContent = "center";
            linkBtn.style.textAlign = "center";
            linkBtn.style.marginTop = "4px";
            linkBtn.textContent = isPdf ? "📄 Abrir PDF" : "🔗 Acessar Material";
            box.append(linkBtn);

            if (!isPdf && host && host !== titleText) {
              const hostHint = document.createElement("p");
              hostHint.style.fontSize = "11.5px";
              hostHint.style.color = "#85674f";
              hostHint.style.margin = "6px 0 0 0";
              hostHint.style.textAlign = "center";
              hostHint.textContent = host;
              box.append(hostHint);
            }

            listWrap.append(box);
          });

          content.append(listWrap);
        } else {
          const emptyMsg = document.createElement("p");
          emptyMsg.style.marginTop = "12px";
          emptyMsg.textContent = "Nenhum arquivo ou link disponível para este material no momento.";
          content.append(emptyMsg);
        }

        const backBtn = document.createElement("a");
        backBtn.className = "cta ghost";
        backBtn.href = `professor-turma.html?turma=${encodeURIComponent(turma.id)}`;
        backBtn.style.marginTop = "18px";
        backBtn.style.display = "flex";
        backBtn.style.alignItems = "center";
        backBtn.style.justifyContent = "center";
        backBtn.style.textAlign = "center";
        backBtn.textContent = "Voltar para Opções da Turma";
        content.append(backBtn);
      }
    })
    .catch((err) => {
      console.error(err);
      showMessage("Erro", "Não foi possível carregar os dados.");
    });
})();
