/**
 * site-data-loader.js
 * Carregador centralizado da última versão publicada do JSON do site.
 *
 * Fluxo:
 * 1. Busca assets/data/latest.json sem cache (?t=...) para descobrir o arquivo da última versão.
 * 2. Carrega o arquivo imutável da versão (ex.: assets/data/versions/site-data.v0002_....json).
 * 3. Caso latest.json não exista, faz fallback para site-data.json e site-data.example.json.
 */
(() => {
  const scriptEl =
    document.currentScript ||
    document.querySelector('script[src*="site-data-loader.js"]');

  let detectedDataDir = "assets/data/";
  if (scriptEl && scriptEl.src) {
    try {
      detectedDataDir = new URL("../data/", scriptEl.src).href;
    } catch (e) {
      detectedDataDir = "assets/data/";
    }
  }

  let cachedPromise = null;

  async function fetchJsonNoCache(url) {
    const sep = url.includes("?") ? "&" : "?";
    const res = await fetch(`${url}${sep}t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ao carregar ${url}`);
    }
    return res.json();
  }

  async function fetchVersionedFile(url) {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ao carregar ${url}`);
    }
    return res.json();
  }

  function resolveDataDir(customBasePath) {
    if (!customBasePath) return detectedDataDir;
    return customBasePath.endsWith("/") ? customBasePath : `${customBasePath}/`;
  }

  async function loadLatestSiteData(customBasePath) {
    const dataDir = resolveDataDir(customBasePath);

    // 1. Tenta ler o manifesto latest.json (sem cache) e abrir a última versão imutável
    try {
      const manifest = await fetchJsonNoCache(`${dataDir}latest.json`);
      if (manifest && typeof manifest.file === "string" && manifest.file.trim()) {
        const versionPath = manifest.file.replace(/^\/+/, "");
        const data = await fetchVersionedFile(`${dataDir}${versionPath}`);
        if (data && typeof data === "object") {
          window.__siteDataMeta = {
            version: manifest.version || null,
            file: versionPath,
            updatedAt: manifest.updatedAt || null,
          };
          return data;
        }
      }
    } catch (err) {
      // Prossegue para os fallbacks locais
    }

    // 2. Fallback para site-data.json e site-data.example.json
    const fallbacks = [`${dataDir}site-data.json`, `${dataDir}site-data.example.json`];
    let lastError = null;
    for (const url of fallbacks) {
      try {
        const data = await fetchJsonNoCache(url);
        if (data && typeof data === "object") {
          return data;
        }
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error("Não foi possível carregar os dados do site.");
  }

  window.loadSiteData = function (customBasePath, options = {}) {
    if (!options.forceReload && !customBasePath && cachedPromise) {
      return cachedPromise;
    }
    const promise = loadLatestSiteData(customBasePath).catch((err) => {
      if (!customBasePath && cachedPromise === promise) {
        cachedPromise = null;
      }
      throw err;
    });
    if (!customBasePath && !options.forceReload) {
      cachedPromise = promise;
    }
    return promise;
  };
})();
