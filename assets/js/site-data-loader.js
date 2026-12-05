/**
 * site-data-loader.js
 * Carregador centralizado dos dados do site diretamente do MySQL via API PHP (api/site-data.php).
 *
 * Sem fallback para arquivos JSON estáticos.
 */
(() => {
  const scriptEl =
    document.currentScript ||
    document.querySelector('script[src*="site-data-loader.js"]');

  let detectedApiUrl = "api/site-data.php";
  if (scriptEl && scriptEl.src) {
    try {
      detectedApiUrl = new URL("../../api/site-data.php", scriptEl.src).href;
    } catch (e) {
      detectedApiUrl = "api/site-data.php";
    }
  }

  let cachedPromise = null;

  function resolveApiUrl(customApiUrl) {
    if (typeof customApiUrl === "string" && /\.php(\?|$)/i.test(customApiUrl.trim())) {
      return customApiUrl.trim();
    }
    return detectedApiUrl;
  }

  async function loadLatestSiteData(customApiUrl) {
    const apiUrl = resolveApiUrl(customApiUrl);
    const sep = apiUrl.includes("?") ? "&" : "?";
    const res = await fetch(`${apiUrl}${sep}action=latest&t=${Date.now()}`, {
      cache: "no-store",
    });

    if (!res.ok) {
      let errMsg = `HTTP ${res.status} ao carregar dados do banco de dados.`;
      try {
        const errPayload = await res.json();
        if (errPayload && errPayload.erro) {
          errMsg = errPayload.erro;
        }
      } catch (e) {}
      throw new Error(errMsg);
    }

    const payload = await res.json();
    if (!payload || !payload.sucesso || !payload.data || typeof payload.data !== "object") {
      throw new Error(
        (payload && payload.erro) || "Resposta inválida da API do banco de dados."
      );
    }

    window.__siteDataMeta = {
      source: payload.source || "mysql",
      version: payload.version || null,
      file: payload.filename || payload.file || null,
      updatedAt: payload.updatedAt || null,
    };

    return payload.data;
  }

  window.loadSiteData = function (customApiUrl, options = {}) {
    const explicitApi =
      typeof customApiUrl === "string" && /\.php(\?|$)/i.test(customApiUrl.trim())
        ? customApiUrl.trim()
        : null;

    if (!options.forceReload && !explicitApi && cachedPromise) {
      return cachedPromise;
    }

    const promise = loadLatestSiteData(explicitApi).catch((err) => {
      if (!explicitApi && cachedPromise === promise) {
        cachedPromise = null;
      }
      throw err;
    });

    if (!explicitApi && !options.forceReload) {
      cachedPromise = promise;
    }

    return promise;
  };
})();
