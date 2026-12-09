(() => {
  'use strict';

  // ==================== ESTADO GLOBAL ====================
  const state = {
    fileName: '',
    filePath: '',
    fileId: '',
    headers: [],
    rows: [], // { id, index, cells: string[], rawObj: {} }
    notaColIdx: -1,
    valorColIdx: -1,
    itemColIdx: -1,
    numericCols: new Set(),
    confirmedIds: new Set(),
    confirmedTimestamps: {},
    activeTab: 'all', // 'all' | 'pending' | 'confirmed'
    tableFilter: '',
    lastLookupMatches: [],
    activeReportTab: 'all', // 'all' | 'unconfirmed'
    showStatusInAllReport: true,
    config: {
      extraSearchDirs: [],
      reportHeader: {
        company: 'COAMO Agroindustrial Cooperativa',
        title: 'PROJETOS-RELAÇÃO DE DOCUMENTOS DIGITADOS',
        subtitle: 'Tipo de Análise: Imobilização',
        code: '(APROR005-S3320)',
      },
    },
  };

  // ==================== ELEMENTOS DOM ====================
  const $ = (id) => document.getElementById(id);

  const el = {
    viewStart: $('view-start'),
    viewMain: $('view-main'),

    // Tela inicial
    resumeBanner: $('resume-banner'),
    resumeFileName: $('resume-file-name'),
    resumeMetaText: $('resume-meta-text'),
    btnResumeSession: $('btn-resume-session'),
    formAutoSearch: $('form-auto-search'),
    inputAutoFilename: $('input-auto-filename'),
    btnAutoSearch: $('btn-auto-search'),
    inputCustomDir: $('input-custom-dir'),
    btnSaveDir: $('btn-save-dir'),
    autoSearchStatus: $('auto-search-status'),
    autoSearchResults: $('auto-search-results'),

    dropzoneManual: $('dropzone-manual'),
    inputManualFile: $('input-manual-file'),
    btnOpenManual: $('btn-open-manual'),

    quickFilesSection: $('quick-files-section'),
    quickFilesList: $('quick-files-list'),
    btnRefreshQuick: $('btn-refresh-quick'),

    // Topbar
    currentFilePill: $('current-file-pill'),
    currentFileName: $('current-file-name'),
    btnColumnsModal: $('btn-columns-modal'),
    btnChangeFile: $('btn-change-file'),
    btnToggleTheme: $('btn-toggle-theme'),
    themeIcon: $('theme-icon'),
    btnOpenReports: $('btn-open-reports'),
    btnShutdownApp: $('btn-shutdown-app'),

    // KPIs
    statTotalCount: $('stat-total-count'),
    statTotalValue: $('stat-total-value'),
    statConfirmedCount: $('stat-confirmed-count'),
    statConfirmedValue: $('stat-confirmed-value'),
    statPendingCount: $('stat-pending-count'),
    statPendingValue: $('stat-pending-value'),
    statPercent: $('stat-percent'),
    progressBarFill: $('progress-bar-fill'),
    statSaveStatus: $('stat-save-status'),

    // Busca NF
    badgeNotaCol: $('badge-nota-col'),
    badgeValorCol: $('badge-valor-col'),
    formLookup: $('form-lookup'),
    inputNf: $('input-nf'),
    inputValor: $('input-valor'),
    btnClearLookup: $('btn-clear-lookup'),
    lookupResultsArea: $('lookup-results-area'),

    // Tabela geral
    tabCountAll: $('tab-count-all'),
    tabCountPending: $('tab-count-pending'),
    tabCountConfirmed: $('tab-count-confirmed'),
    inputTableFilter: $('input-table-filter'),
    btnResetConfirmations: $('btn-reset-confirmations'),
    mainTableHead: $('main-table-head'),
    mainTableBody: $('main-table-body'),

    // Modal Colunas
    modalColumns: $('modal-columns'),
    selectNotaCol: $('select-nota-col'),
    selectValorCol: $('select-valor-col'),
    btnApplyColumns: $('btn-apply-columns'),

    // Modal Relatórios
    modalReports: $('modal-reports'),
    repCountAll: $('rep-count-all'),
    repCountUnconfirmed: $('rep-count-unconfirmed'),
    btnToggleHeaderEdit: $('btn-toggle-header-edit'),
    reportHeaderEditor: $('report-header-editor'),
    repCfgCompany: $('rep-cfg-company'),
    repCfgTitle: $('rep-cfg-title'),
    repCfgSubtitle: $('rep-cfg-subtitle'),
    repCfgCode: $('rep-cfg-code'),
    repCfgShowStatus: $('rep-cfg-show-status'),
    btnSaveReportHeader: $('btn-save-report-header'),
    btnExportUnconfirmedCsv: $('btn-export-unconfirmed-csv'),
    btnPrintCurrent: $('btn-print-current'),
    btnPrintBoth: $('btn-print-both'),
    reportPreviewSheet: $('report-preview-sheet'),
    printArea: $('print-area'),

    toastContainer: $('toast-container'),
  };

  // ==================== UTILITÁRIOS ====================
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeText(str) {
    return String(str ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function parseBrNumber(val) {
    if (val === null || val === undefined) return NaN;
    let s = String(val).trim();
    if (!s) return NaN;
    // Remove símbolos como R$, *, espaços
    s = s.replace(/[R$\s*]/g, '');
    if (!s) return NaN;

    const hasComma = s.includes(',');
    const hasDot = s.includes('.');

    if (hasComma && hasDot) {
      // Decide qual é decimal pelo último separador
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (hasComma) {
      s = s.replace(',', '.');
    } else if (hasDot) {
      // Se tiver padrão de milhar tipo 1.234.567 (3 dígitos após ponto)
      const parts = s.split('.');
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3)) {
        // Mantém como decimal apenas se não tiver múltiplos pontos
        if (parts.length > 2) s = s.replace(/\./g, '');
      }
    }

    const num = Number(s);
    return Number.isFinite(num) ? num : NaN;
  }

  function formatMoney(num) {
    if (!Number.isFinite(num)) return 'R$ 0,00';
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function formatNumberBr(num) {
    if (!Number.isFinite(num)) return '0,00';
    return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatNowDateTime() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  }

  function showToast(msg, type = 'info') {
    const div = document.createElement('div');
    div.className = `toast ${type}`;
    div.textContent = msg;
    el.toastContainer.appendChild(div);
    setTimeout(() => {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.25s ease';
      setTimeout(() => div.remove(), 260);
    }, 3000);
  }

  // ==================== PARSER CSV ROBUSTO ====================
  function detectDelimiter(text) {
    const sampleLines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 10);

    const candidates = [';', ',', '\t', '|'];
    let best = ';';
    let bestScore = -1;

    for (const sep of candidates) {
      const counts = sampleLines.map((line) => {
        let count = 0;
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') inQuotes = !inQuotes;
          else if (ch === sep && !inQuotes) count++;
        }
        return count;
      });
      const first = counts[0] || 0;
      if (first === 0) continue;
      const consistent = counts.filter((c) => c === first).length;
      const score = first * 10 + consistent * 5;
      if (score > bestScore) {
        bestScore = score;
        best = sep;
      }
    }
    return best;
  }

  function parseCsv(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const delimiter = detectDelimiter(clean);
    const matrix = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          row.push(field.trim());
          field = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(field.trim());
          matrix.push(row);
          row = [];
          field = '';
          i++;
        } else if (ch === '\n' || ch === '\r') {
          row.push(field.trim());
          matrix.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field.trim());
      matrix.push(row);
    }

    // Filtra linhas totalmente vazias
    const nonEmpty = matrix.filter((r) => r.some((cell) => cell !== ''));
    if (nonEmpty.length === 0) {
      return { headers: [], rows: [], delimiter };
    }

    const headers = nonEmpty[0].map((h, idx) => h || `Coluna ${idx + 1}`);
    const dataRows = nonEmpty.slice(1).map((cells, idx) => {
      const padded = headers.map((_, cIdx) => (cells[cIdx] !== undefined ? cells[cIdx] : ''));
      return {
        id: `row_${idx + 1}`,
        index: idx + 1,
        cells: padded,
      };
    });

    return { headers, rows: dataRows, delimiter };
  }

  function detectColumns(headers, rows) {
    const normHeaders = headers.map((h) => normalizeText(h));

    // Detecção coluna de Nota
    const notaPatterns = [
      /^nota\/sr$/,
      /^nota$/,
      /^nf$/,
      /^n\.?f\.?$/,
      /^numero.*nota/,
      /^num.*nota/,
      /nota\/sr/,
      /nota/,
      /\bnf\b/,
      /documento/,
      /\bdoc\b/,
    ];

    let notaIdx = -1;
    for (const pat of notaPatterns) {
      const found = normHeaders.findIndex((h) => pat.test(h) && !h.includes('vlr') && !h.includes('valor'));
      if (found !== -1) {
        notaIdx = found;
        break;
      }
    }
    if (notaIdx === -1) notaIdx = 0;

    // Detecção coluna de Valor
    const valorPatterns = [
      /^vlr.*nota$/,
      /^valor.*nota$/,
      /^vl.*nota$/,
      /^vlr$/,
      /^valor$/,
      /vlr.*nota/,
      /valor.*nota/,
      /valor/,
      /vlr/,
      /total/,
    ];

    let valorIdx = -1;
    for (const pat of valorPatterns) {
      const found = normHeaders.findIndex((h) => pat.test(h) && !h.includes('icms') && !h.includes('difer'));
      if (found !== -1) {
        valorIdx = found;
        break;
      }
    }

    // Detecção coluna de Item (para espaçamento entre grupos de itens no relatório)
    const itemPatterns = [/^item$/, /^cod.*item$/, /^nr.*item$/, /\bitem\b/];
    let itemIdx = -1;
    for (const pat of itemPatterns) {
      const found = normHeaders.findIndex((h) => pat.test(h));
      if (found !== -1) {
        itemIdx = found;
        break;
      }
    }

    // Identifica colunas numéricas para alinhamento à direita nos relatórios
    const numericCols = new Set();
    headers.forEach((h, cIdx) => {
      const nh = normHeaders[cIdx];
      if (nh.includes('vlr') || nh.includes('valor') || nh.includes('vl ') || nh.includes('icms') || nh.includes('difer') || nh.includes('total')) {
        numericCols.add(cIdx);
        return;
      }
      // Amostra das primeiras 15 linhas
      const sample = rows.slice(0, 15).map((r) => r.cells[cIdx]).filter(Boolean);
      if (sample.length > 0) {
        const numericCount = sample.filter((v) => /^\d{1,3}(\.\d{3})*,\d{2}(\s*\*)?$/.test(v) || /^\d+\.\d{2}$/.test(v)).length;
        if (numericCount >= Math.ceil(sample.length * 0.7)) {
          numericCols.add(cIdx);
        }
      }
    });

    return { notaIdx, valorIdx, itemIdx, numericCols };
  }

  // ==================== CORRESPONDÊNCIA DE NOTA E VALOR ====================
  function normalizeNotaToken(val) {
    return String(val ?? '').trim().replace(/\s+/g, '').toLowerCase();
  }

  function stripLeadingZeros(str) {
    const stripped = str.replace(/^0+/, '');
    return stripped || '0';
  }

  function matchesNota(cellValue, queryNota) {
    const q = normalizeNotaToken(queryNota);
    if (!q) return false;

    const raw = normalizeNotaToken(cellValue);
    if (!raw) return false;

    // Exato
    if (raw === q) return true;

    // Sem zeros à esquerda
    if (stripLeadingZeros(raw) === stripLeadingZeros(q)) return true;

    // Parte antes da barra (ex: célula "572698/1", usuário digitou "572698")
    if (!q.includes('/') && raw.includes('/')) {
      const mainPart = raw.split('/')[0];
      if (mainPart === q || stripLeadingZeros(mainPart) === stripLeadingZeros(q)) {
        return true;
      }
    }

    // Se usuário digitou com barra (ex: "572698/1") e célula tem zeros à esquerda ("00572698/1")
    if (q.includes('/') && raw.includes('/')) {
      const [qNum, qSr] = q.split('/');
      const [rNum, rSr] = raw.split('/');
      if (stripLeadingZeros(qNum) === stripLeadingZeros(rNum) && stripLeadingZeros(qSr) === stripLeadingZeros(rSr)) {
        return true;
      }
    }

    return false;
  }

  function matchesValor(cellValue, queryValor) {
    const qStr = String(queryValor ?? '').trim();
    if (!qStr) return true;
    const qNum = parseBrNumber(qStr);
    const cNum = parseBrNumber(cellValue);
    if (Number.isFinite(qNum) && Number.isFinite(cNum)) {
      return Math.abs(qNum - cNum) < 0.015;
    }
    return normalizeText(cellValue).includes(normalizeText(qStr));
  }

  // ==================== API & PERSISTÊNCIA ====================
  async function loadServerConfig() {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const cfg = await res.json();
        state.config = cfg;
        if (cfg.extraSearchDirs && cfg.extraSearchDirs.length > 0) {
          el.inputCustomDir.value = cfg.extraSearchDirs[0];
        }
        syncReportHeaderInputs();
      }
    } catch (_) {}
  }

  async function saveServerConfig(partial) {
    state.config = {
      ...state.config,
      ...partial,
      reportHeader: {
        ...state.config.reportHeader,
        ...(partial.reportHeader || {}),
      },
    };
    try {
      await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.config),
      });
    } catch (_) {}
  }

  function computeFileId(fileName, rowCount, headers) {
    return `${fileName}__${rowCount}__${headers.join('_').slice(0, 40)}`;
  }

  function normalizeIdsList(val) {
    if (Array.isArray(val)) return val.filter(Boolean);
    if (typeof val === 'string' && val.trim()) return [val.trim()];
    return [];
  }

  async function loadSession(fileId) {
    let serverIds = [];
    let serverTs = {};

    // Tenta servidor local primeiro (disco)
    try {
      const res = await fetch(`/api/session?fileId=${encodeURIComponent(fileId)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.found) {
          serverIds = normalizeIdsList(data.confirmedIds);
          serverTs = data.confirmedTimestamps || {};
        }
      }
    } catch (_) {}

    // Tambem verifica localStorage e usa o que tiver dados salvos
    let localIds = [];
    let localTs = {};
    try {
      const raw = localStorage.getItem(`conferente_session_${fileId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        localIds = normalizeIdsList(parsed.confirmedIds);
        localTs = parsed.confirmedTimestamps || {};
      }
    } catch (_) {}

    const useServer = serverIds.length >= localIds.length;
    state.confirmedIds = new Set(useServer ? serverIds : localIds);
    state.confirmedTimestamps = useServer ? serverTs : localTs;
  }

  function buildSessionPayload() {
    return {
      fileId: state.fileId,
      fileName: state.fileName,
      filePath: state.filePath,
      totalRows: state.rows.length,
      confirmedIds: Array.from(state.confirmedIds),
      confirmedTimestamps: state.confirmedTimestamps,
    };
  }

  let saveTimer = null;
  function scheduleSaveSession(immediate = false) {
    if (!state.fileId) return;
    el.statSaveStatus.textContent = 'Salvando...';
    const payload = buildSessionPayload();

    try {
      localStorage.setItem(`conferente_session_${state.fileId}`, JSON.stringify(payload));
    } catch (_) {}

    const doSave = async () => {
      try {
        await fetch('/api/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        el.statSaveStatus.textContent = 'Progresso salvo em disco';
      } catch (_) {
        el.statSaveStatus.textContent = 'Salvo localmente no navegador';
      }
    };

    clearTimeout(saveTimer);
    if (immediate) {
      doSave();
    } else {
      saveTimer = setTimeout(doSave, 180);
    }
  }

  function flushSessionOnClose(notifyTabClose = false) {
    if (state.fileId) {
      const payload = buildSessionPayload();
      try {
        localStorage.setItem(`conferente_session_${state.fileId}`, JSON.stringify(payload));
      } catch (_) {}
      try {
        if (navigator.sendBeacon) {
          const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
          navigator.sendBeacon('/api/session', blob);
        }
      } catch (_) {}
    }
    if (notifyTabClose) {
      try {
        if (navigator.sendBeacon) {
          navigator.sendBeacon('/api/tab-closing', new Blob(['{}'], { type: 'application/json' }));
        }
      } catch (_) {}
    }
  }

  function startServerHeartbeat() {
    const sendPing = () => {
      fetch('/api/ping', { method: 'POST', keepalive: true }).catch(() => {});
    };
    sendPing();
    setInterval(sendPing, 2000);
  }

  async function cacheLastCsvOnServer(content) {
    try {
      await fetch('/api/last-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId: state.fileId,
          fileName: state.fileName,
          filePath: state.filePath,
          totalRows: state.rows.length,
          confirmedCount: state.confirmedIds.size,
          content,
        }),
      });
    } catch (_) {}
  }

  async function checkLastSession() {
    try {
      const res = await fetch('/api/last-session');
      if (!res.ok) return;
      const data = await res.json();
      if (!data.found || !data.canResume) {
        el.resumeBanner.classList.add('hidden');
        return;
      }
      el.resumeFileName.textContent = data.fileName;
      el.resumeMetaText.textContent = `${data.confirmedCount} de ${data.totalRows} nota(s) confirmada(s) — salvo em ${data.updatedAt}`;
      el.resumeBanner.classList.remove('hidden');
    } catch (_) {}
  }

  async function resumeLastSession() {
    try {
      const res = await fetch('/api/last-session/read');
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Não foi possível retomar a sessão anterior.', 'error');
        return;
      }
      await loadCsvContent(data);
    } catch (_) {
      showToast('Erro ao retomar a sessão anterior.', 'error');
    }
  }

  // ==================== CARREGAMENTO DE CSV ====================
  async function loadCsvContent({ name, path: filePath, content }) {
    const parsed = parseCsv(content);
    if (!parsed.headers.length || !parsed.rows.length) {
      showToast('O arquivo CSV está vazio ou não possui linhas válidas.', 'error');
      return;
    }

    state.fileName = name;
    state.filePath = filePath || name;
    state.headers = parsed.headers;
    state.rows = parsed.rows;
    state.fileId = computeFileId(name, parsed.rows.length, parsed.headers);

    const detected = detectColumns(parsed.headers, parsed.rows);
    state.notaColIdx = detected.notaIdx;
    state.valorColIdx = detected.valorIdx;
    state.itemColIdx = detected.itemIdx;
    state.numericCols = detected.numericCols;

    await loadSession(state.fileId);
    cacheLastCsvOnServer(content);
    scheduleSaveSession(true);

    // Atualiza interface
    el.currentFileName.textContent = state.fileName;
    el.currentFilePill.title = state.filePath;
    updateColumnBadges();
    updateStats();
    renderMainTable();
    clearLookup(false);

    // Alterna para tela principal
    el.viewStart.classList.add('hidden');
    el.viewMain.classList.remove('hidden');

    const prevCount = state.confirmedIds.size;
    if (prevCount > 0) {
      showToast(`Arquivo carregado! ${prevCount} nota(s) já estavam confirmadas anteriormente.`, 'success');
    } else {
      showToast(`Arquivo "${name}" carregado com ${state.rows.length} linhas.`, 'success');
    }

    setTimeout(() => el.inputNf.focus(), 100);
  }

  async function openServerCsvPath(filePath) {
    try {
      const res = await fetch(`/api/read-csv?path=${encodeURIComponent(filePath)}`);
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro ao ler o arquivo CSV.', 'error');
        return;
      }
      await loadCsvContent(data);
    } catch (err) {
      showToast('Erro de comunicação com o servidor local.', 'error');
    }
  }

  function openManualFileObject(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const buf = ev.target.result;
      // Decodifica UTF-8 e se tiver caractere inválido usa Windows-1252
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('\uFFFD')) {
        text = new TextDecoder('windows-1252').decode(buf);
      }
      await loadCsvContent({
        name: file.name,
        path: file.name,
        content: text,
      });
    };
    reader.onerror = () => showToast('Não foi possível ler o arquivo selecionado.', 'error');
    reader.readAsArrayBuffer(file);
  }

  // ==================== BUSCA AUTOMÁTICA DE ARQUIVOS ====================
  async function runAutoSearch(query, openIfExactSingle = true) {
    const customDir = el.inputCustomDir.value.trim();
    el.autoSearchStatus.classList.remove('hidden');
    el.autoSearchStatus.textContent = 'Buscando arquivo CSV nas pastas...';
    el.autoSearchResults.classList.add('hidden');
    el.autoSearchResults.innerHTML = '';

    try {
      const url = `/api/search-csv?name=${encodeURIComponent(query)}&dir=${encodeURIComponent(customDir)}`;
      const res = await fetch(url);
      const data = await res.json();

      if (!data.files || data.files.length === 0) {
        el.autoSearchStatus.textContent = query
          ? `Nenhum arquivo CSV encontrado com "${query}" (${data.elapsedMs}ms). Tente outro nome ou use a Busca Manual.`
          : 'Nenhum arquivo CSV encontrado nas pastas padrão.';
        return;
      }

      // Se encontrou exatamente 1 arquivo (ou 1 correspondência exata com score >= 450) e o usuário digitou nome, já abre!
      const exactMatches = data.files.filter((f) => f.score >= 450);
      if (openIfExactSingle && query.trim() && (data.files.length === 1 || exactMatches.length === 1)) {
        const target = exactMatches.length === 1 ? exactMatches[0] : data.files[0];
        el.autoSearchStatus.textContent = `Arquivo encontrado: ${target.name}. Abrindo...`;
        await openServerCsvPath(target.path);
        return;
      }

      el.autoSearchStatus.textContent = `${data.files.length} arquivo(s) encontrado(s) em ${data.elapsedMs}ms. Clique para abrir:`;
      el.autoSearchResults.classList.remove('hidden');
      el.autoSearchResults.innerHTML = data.files
        .map(
          (f) => `
          <button type="button" class="auto-result-item" data-path="${escapeHtml(f.path)}">
            <div>
              <div class="auto-result-name">${escapeHtml(f.name)}</div>
              <div class="auto-result-path">${escapeHtml(f.dir)}</div>
            </div>
            <span class="chip">${formatFileSize(f.size)}</span>
          </button>
        `
        )
        .join('');

      el.autoSearchResults.querySelectorAll('.auto-result-item').forEach((btn) => {
        btn.addEventListener('click', () => openServerCsvPath(btn.dataset.path));
      });
    } catch (_) {
      el.autoSearchStatus.textContent = 'Não foi possível executar a busca automática. Verifique se o servidor local está ativo.';
    }
  }

  async function loadQuickFiles() {
    try {
      const res = await fetch('/api/search-csv?name=');
      if (!res.ok) return;
      const data = await res.json();
      if (!data.files || data.files.length === 0) {
        el.quickFilesSection.classList.add('hidden');
        return;
      }
      el.quickFilesSection.classList.remove('hidden');
      el.quickFilesList.innerHTML = data.files
        .slice(0, 8)
        .map(
          (f) => `
          <button type="button" class="quick-file-chip" data-path="${escapeHtml(f.path)}" title="${escapeHtml(f.path)}">
            <span>📄</span>
            <span>${escapeHtml(f.name)}</span>
          </button>
        `
        )
        .join('');

      el.quickFilesList.querySelectorAll('.quick-file-chip').forEach((chip) => {
        chip.addEventListener('click', () => openServerCsvPath(chip.dataset.path));
      });
    } catch (_) {}
  }

  // ==================== CONFERÊNCIA DE NOTAS ====================
  function updateColumnBadges() {
    el.badgeNotaCol.textContent = state.headers[state.notaColIdx] || '-';
    el.badgeValorCol.textContent = state.valorColIdx >= 0 ? state.headers[state.valorColIdx] : 'Não definida';
  }

  function getRowValorNum(row) {
    if (state.valorColIdx < 0) return 0;
    const n = parseBrNumber(row.cells[state.valorColIdx]);
    return Number.isFinite(n) ? n : 0;
  }

  function updateStats() {
    const total = state.rows.length;
    let confirmedCount = 0;
    let totalVal = 0;
    let confirmedVal = 0;

    for (const r of state.rows) {
      const v = getRowValorNum(r);
      totalVal += v;
      if (state.confirmedIds.has(r.id)) {
        confirmedCount++;
        confirmedVal += v;
      }
    }

    const pendingCount = total - confirmedCount;
    const pendingVal = totalVal - confirmedVal;
    const pct = total > 0 ? Math.round((confirmedCount / total) * 100) : 0;

    el.statTotalCount.textContent = total;
    el.statTotalValue.textContent = state.valorColIdx >= 0 ? formatMoney(totalVal) : `${total} registro(s)`;

    el.statConfirmedCount.textContent = confirmedCount;
    el.statConfirmedValue.textContent = state.valorColIdx >= 0 ? formatMoney(confirmedVal) : `${pct}% concluído`;

    el.statPendingCount.textContent = pendingCount;
    el.statPendingValue.textContent = state.valorColIdx >= 0 ? formatMoney(pendingVal) : `${pendingCount} restante(s)`;

    el.statPercent.textContent = `${pct}%`;
    el.progressBarFill.style.width = `${pct}%`;

    el.tabCountAll.textContent = total;
    el.tabCountPending.textContent = pendingCount;
    el.tabCountConfirmed.textContent = confirmedCount;

    el.repCountAll.textContent = total;
    el.repCountUnconfirmed.textContent = pendingCount;
  }

  function toggleConfirmRow(rowId, fromLookup = false) {
    const isNowConfirmed = !state.confirmedIds.has(rowId);
    if (isNowConfirmed) {
      state.confirmedIds.add(rowId);
      state.confirmedTimestamps[rowId] = formatNowDateTime();
    } else {
      state.confirmedIds.delete(rowId);
      delete state.confirmedTimestamps[rowId];
    }

    scheduleSaveSession(true);
    updateStats();
    renderMainTable();

    const rowObj = state.rows.find((r) => r.id === rowId);
    const notaLabel = rowObj ? rowObj.cells[state.notaColIdx] : '';

    if (isNowConfirmed) {
      showToast(`Nota ${notaLabel} confirmada!`, 'success');
      if (fromLookup && state.lastLookupMatches.length === 1) {
        // Re-renderiza o cartão confirmando visualmente e prepara o campo para a próxima nota
        performLookup(false);
        el.inputNf.select();
        el.inputNf.focus();
      } else if (fromLookup) {
        performLookup(false);
      }
    } else {
      showToast(`Confirmação da nota ${notaLabel} desfeita.`, 'warning');
      if (fromLookup) performLookup(false);
    }
  }

  function performLookup(allowQuickConfirm = false) {
    const qNota = el.inputNf.value.trim();
    const qValor = el.inputValor.value.trim();

    if (!qNota) {
      state.lastLookupMatches = [];
      el.lookupResultsArea.innerHTML = `
        <div class="empty-lookup">
          Digite o número da NF acima para buscar instantaneamente no arquivo CSV.
          <br /><small>Dica: pressione <strong>Enter</strong> quando houver 1 resultado pendente para confirmar rapidamente.</small>
        </div>
      `;
      return;
    }

    const matches = state.rows.filter((row) => {
      const okNota = matchesNota(row.cells[state.notaColIdx], qNota);
      if (!okNota) return false;
      if (qValor && state.valorColIdx >= 0) {
        return matchesValor(row.cells[state.valorColIdx], qValor);
      }
      return true;
    });

    state.lastLookupMatches = matches;

    // Se o usuário apertou Enter (submit) e existe 1 único resultado pendente já exibido, confirma direto!
    if (allowQuickConfirm && matches.length === 1 && !state.confirmedIds.has(matches[0].id)) {
      toggleConfirmRow(matches[0].id, true);
      return;
    }

    if (matches.length === 0) {
      el.lookupResultsArea.innerHTML = `
        <div class="lookup-not-found">
          <span>⚠️</span>
          <span>Nenhuma linha encontrada na coluna <strong>${escapeHtml(state.headers[state.notaColIdx])}</strong> para o número <strong>${escapeHtml(qNota)}</strong>${qValor ? ` com valor <strong>${escapeHtml(qValor)}</strong>` : ''}.</span>
        </div>
      `;
      return;
    }

    // Caso tenha apenas 1 linha, mostra toda a linha em destaque completo com botão Confirmar
    if (matches.length === 1) {
      const row = matches[0];
      const confirmed = state.confirmedIds.has(row.id);
      const tilesHtml = state.headers
        .map(
          (h, idx) => `
          <div class="field-tile">
            <div class="field-tile-label">${escapeHtml(h)}</div>
            <div class="field-tile-value">${escapeHtml(row.cells[idx] || '—')}</div>
          </div>
        `
        )
        .join('');

      el.lookupResultsArea.innerHTML = `
        <div class="lookup-summary-bar">
          <span>1 linha encontrada na planilha (Linha #${row.index})</span>
          <span class="status-pill ${confirmed ? 'ok' : 'pending'}">
            ${confirmed ? '✓ Nota Confirmada' : '● Aguardando Confirmação'}
          </span>
        </div>
        <div class="single-match-card ${confirmed ? 'is-confirmed' : ''}">
          <div class="single-match-top">
            <div class="single-match-title">
              <span>NF: ${escapeHtml(row.cells[state.notaColIdx])}</span>
              ${state.valorColIdx >= 0 ? `<span class="chip">Valor: <strong>${escapeHtml(row.cells[state.valorColIdx])}</strong></span>` : ''}
            </div>
            <button
              type="button"
              class="btn ${confirmed ? 'btn-confirmed-state' : 'btn-confirm'}"
              data-confirm-lookup="${row.id}"
            >
              ${confirmed ? '✓ Confirmada (Desfazer)' : '✓ Confirmar Nota'}
            </button>
          </div>
          <div class="single-match-fields">${tilesHtml}</div>
        </div>
      `;
    } else {
      // Múltiplas linhas com esse número de nota: mostra tabela completa com todas as colunas + botão Confirmar
      const headCols = state.headers
        .map((h, i) => `<th class="${state.numericCols.has(i) ? 'col-num' : ''}">${escapeHtml(h)}</th>`)
        .join('');

      const bodyRows = matches
        .map((row) => {
          const confirmed = state.confirmedIds.has(row.id);
          const tds = row.cells
            .map((c, i) => `<td class="${state.numericCols.has(i) ? 'col-num' : ''}">${escapeHtml(c)}</td>`)
            .join('');
          return `
            <tr class="${confirmed ? 'row-confirmed' : ''}">
              <td>#${row.index}</td>
              ${tds}
              <td class="col-action">
                <button
                  type="button"
                  class="btn ${confirmed ? 'btn-confirmed-state' : 'btn-confirm'} btn-sm"
                  data-confirm-lookup="${row.id}"
                >
                  ${confirmed ? '✓ Confirmada' : 'Confirmar'}
                </button>
              </td>
            </tr>
          `;
        })
        .join('');

      el.lookupResultsArea.innerHTML = `
        <div class="lookup-summary-bar">
          <span>${matches.length} linhas encontradas com o número "${escapeHtml(qNota)}"</span>
          <span style="color: var(--text-muted); font-weight: 500;">Clique em Confirmar ao lado da linha correspondente</span>
        </div>
        <div class="results-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Linha</th>
                ${headCols}
                <th class="col-action">Ação</th>
              </tr>
            </thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
      `;
    }

    el.lookupResultsArea.querySelectorAll('[data-confirm-lookup]').forEach((btn) => {
      btn.addEventListener('click', () => toggleConfirmRow(btn.dataset.confirmLookup, true));
    });
  }

  function clearLookup(focusInput = true) {
    el.inputNf.value = '';
    el.inputValor.value = '';
    performLookup(false);
    if (focusInput) el.inputNf.focus();
  }

  // ==================== TABELA GERAL ====================
  function renderMainTable() {
    const headHtml = `
      <tr>
        <th>Status</th>
        ${state.headers
          .map((h, i) => `<th class="${state.numericCols.has(i) ? 'col-num' : ''}">${escapeHtml(h)}</th>`)
          .join('')}
        <th class="col-action">Conferência</th>
      </tr>
    `;
    el.mainTableHead.innerHTML = headHtml;

    const filterNorm = normalizeText(state.tableFilter);
    const filtered = state.rows.filter((row) => {
      const confirmed = state.confirmedIds.has(row.id);
      if (state.activeTab === 'confirmed' && !confirmed) return false;
      if (state.activeTab === 'pending' && confirmed) return false;
      if (filterNorm) {
        return row.cells.some((c) => normalizeText(c).includes(filterNorm));
      }
      return true;
    });

    if (filtered.length === 0) {
      el.mainTableBody.innerHTML = `
        <tr>
          <td colspan="${state.headers.length + 2}" style="text-align:center; padding: 28px; color: var(--text-muted);">
            Nenhum registro encontrado para este filtro.
          </td>
        </tr>
      `;
      return;
    }

    // Limita renderização direta a 1500 linhas para manter fluidez instantânea
    const visibleRows = filtered.slice(0, 1500);
    el.mainTableBody.innerHTML = visibleRows
      .map((row) => {
        const confirmed = state.confirmedIds.has(row.id);
        const tds = row.cells
          .map((c, i) => `<td class="${state.numericCols.has(i) ? 'col-num' : ''}">${escapeHtml(c)}</td>`)
          .join('');
        return `
          <tr class="${confirmed ? 'row-confirmed' : ''}">
            <td>
              <span class="status-pill ${confirmed ? 'ok' : 'pending'}">
                ${confirmed ? '✓ OK' : 'Pendente'}
              </span>
            </td>
            ${tds}
            <td class="col-action">
              <button
                type="button"
                class="btn ${confirmed ? 'btn-confirmed-state' : 'btn-confirm'} btn-sm"
                data-confirm-table="${row.id}"
              >
                ${confirmed ? '✓ Confirmada' : 'Confirmar'}
              </button>
            </td>
          </tr>
        `;
      })
      .join('');

    el.mainTableBody.querySelectorAll('[data-confirm-table]').forEach((btn) => {
      btn.addEventListener('click', () => toggleConfirmRow(btn.dataset.confirmTable, false));
    });
  }

  // ==================== RELATÓRIOS & IMPRESSÃO ====================
  function syncReportHeaderInputs() {
    const h = state.config.reportHeader || {};
    el.repCfgCompany.value = h.company || '';
    el.repCfgTitle.value = h.title || '';
    el.repCfgSubtitle.value = h.subtitle || '';
    el.repCfgCode.value = h.code || '';
    el.repCfgShowStatus.checked = state.showStatusInAllReport;
  }

  function buildReportHtml(type) {
    // type: 'all' | 'unconfirmed'
    const isUnconfirmed = type === 'unconfirmed';
    const rowsToPrint = isUnconfirmed
      ? state.rows.filter((r) => !state.confirmedIds.has(r.id))
      : state.rows;

    const h = state.config.reportHeader || {};
    const emissionStr = formatNowDateTime();
    const reportTypeLabel = isUnconfirmed
      ? 'RELATÓRIO DE NOTAS NÃO CONFIRMADAS (PENDÊNCIAS)'
      : 'RELATÓRIO GERAL — TODAS AS NOTAS DO ARQUIVO CSV';

    const showStatusCol = !isUnconfirmed && state.showStatusInAllReport;

    // Soma de valores
    let sumValor = 0;
    let confirmedInList = 0;
    for (const r of rowsToPrint) {
      sumValor += getRowValorNum(r);
      if (state.confirmedIds.has(r.id)) confirmedInList++;
    }

    const theadCells = state.headers
      .map((col, idx) => `<th class="${state.numericCols.has(idx) ? 'r-num' : ''}">${escapeHtml(col)}</th>`)
      .join('');

    const statusHead = showStatusCol ? `<th class="r-center">Conf</th>` : '';

    let tableContent = '';
    if (rowsToPrint.length === 0) {
      tableContent = `
        <div class="rep-empty-msg">
          ${isUnconfirmed
            ? 'TODAS AS NOTAS DO ARQUIVO FORAM CONFIRMADAS! NENHUMA PENDÊNCIA ENCONTRADA.'
            : 'NENHUM REGISTRO ENCONTRADO NO ARQUIVO.'}
        </div>
      `;
    } else {
      const totalCols = state.headers.length + (showStatusCol ? 1 : 0);
      const itemIdx =
        state.itemColIdx >= 0
          ? state.itemColIdx
          : state.headers.findIndex((col) => normalizeText(col) === 'item' || /\bitem\b/.test(normalizeText(col)));

      const bodyParts = [];
      let prevItem = null;

      rowsToPrint.forEach((row, idx) => {
        const currItem = itemIdx >= 0 ? String(row.cells[itemIdx] ?? '').trim() : '';
        // Quando mudar o Item (ex: 101 -> 105, 109 -> 110), pula uma linha em branco entre os grupos
        if (idx > 0 && itemIdx >= 0 && currItem !== prevItem) {
          bodyParts.push(`<tr class="rep-item-spacer" aria-hidden="true"><td colspan="${totalCols}">&nbsp;</td></tr>`);
        }
        prevItem = currItem;

        const isOk = state.confirmedIds.has(row.id);
        const cellsHtml = row.cells
          .map((c, cIdx) => `<td class="${state.numericCols.has(cIdx) ? 'r-num' : ''}">${escapeHtml(c)}</td>`)
          .join('');
        const statusTd = showStatusCol
          ? `<td class="r-center">${isOk ? '[OK]' : '[  ]'}</td>`
          : '';
        bodyParts.push(`<tr>${cellsHtml}${statusTd}</tr>`);
      });

      const bodyHtml = bodyParts.join('');

      tableContent = `
        <table class="rep-table">
          <thead>
            <tr>${theadCells}${statusHead}</tr>
          </thead>
          <tbody>
            ${bodyHtml}
          </tbody>
        </table>
      `;
    }

    const totalValorText =
      state.valorColIdx >= 0 ? `TOTAL ${escapeHtml(state.headers[state.valorColIdx]).toUpperCase()}: ${formatNumberBr(sumValor)}` : '';

    const summaryRight = isUnconfirmed
      ? `TOTAL NÃO CONFIRMADAS: ${rowsToPrint.length} de ${state.rows.length} nota(s)`
      : `TOTAL: ${rowsToPrint.length} nota(s)  |  CONFIRMADAS: ${confirmedInList}  |  NÃO CONFIRMADAS: ${rowsToPrint.length - confirmedInList}`;

    return `
      <div class="rep-doc">
        <div class="rep-top">
          <div class="rep-top-left">
            <div class="rep-company">${escapeHtml(h.company || 'COAMO Agroindustrial Cooperativa')}</div>
            <div class="rep-title-line">
              <span class="rep-title">${escapeHtml(h.title || 'PROJETOS-RELAÇÃO DE DOCUMENTOS DIGITADOS')}</span>
              <span>${escapeHtml(h.subtitle || 'Tipo de Análise: Imobilização')}</span>
            </div>
            <div class="rep-badge-type">${reportTypeLabel} — Arquivo: ${escapeHtml(state.fileName)}</div>
          </div>
          <div class="rep-top-right">
            <div>${escapeHtml(h.code || '(APROR005-S3320)')}</div>
            <div>Emissão ${emissionStr}</div>
          </div>
        </div>
        <hr class="rep-divider" />
        ${tableContent}
        <div class="rep-summary">
          <span>${summaryRight}</span>
          <span>${totalValorText}</span>
        </div>
      </div>
    `;
  }

  function renderReportPreview() {
    el.reportPreviewSheet.innerHTML = buildReportHtml(state.activeReportTab);
  }

  function printReports(mode) {
    // mode: 'all' | 'unconfirmed' | 'both'
    if (mode === 'both') {
      el.printArea.innerHTML = `
        <div>${buildReportHtml('all')}</div>
        <div class="rep-page-break">${buildReportHtml('unconfirmed')}</div>
      `;
    } else {
      el.printArea.innerHTML = buildReportHtml(mode);
    }

    // Aguarda um frame para garantir renderização antes de chamar o diálogo de impressão
    requestAnimationFrame(() => {
      fetch('/api/printing?active=1', { method: 'POST' }).catch(() => {});
      window.print();
    });
  }

  function exportUnconfirmedCsv() {
    const unconfirmed = state.rows.filter((r) => !state.confirmedIds.has(r.id));
    if (unconfirmed.length === 0) {
      showToast('Não há notas não confirmadas para exportar!', 'success');
      return;
    }

    const esc = (v) => {
      const s = String(v ?? '');
      if (s.includes(';') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const lines = [
      state.headers.map(esc).join(';'),
      ...unconfirmed.map((r) => r.cells.map(esc).join(';')),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const baseName = state.fileName.replace(/\.csv$/i, '');
    a.href = url;
    a.download = `${baseName}_nao_confirmadas.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exportadas ${unconfirmed.length} nota(s) não confirmada(s).`, 'success');
  }

  // ==================== MODAIS & TEMA ====================
  function openModal(modalEl) {
    modalEl.classList.remove('hidden');
  }

  function closeModal(modalEl) {
    modalEl.classList.add('hidden');
  }

  function openColumnsModal() {
    el.selectNotaCol.innerHTML = state.headers
      .map((h, i) => `<option value="${i}" ${i === state.notaColIdx ? 'selected' : ''}>${escapeHtml(h)}</option>`)
      .join('');

    el.selectValorCol.innerHTML =
      `<option value="-1" ${state.valorColIdx === -1 ? 'selected' : ''}>(Nenhuma coluna de valor)</option>` +
      state.headers
        .map((h, i) => `<option value="${i}" ${i === state.valorColIdx ? 'selected' : ''}>${escapeHtml(h)}</option>`)
        .join('');

    openModal(el.modalColumns);
  }

  function initTheme() {
    const saved = localStorage.getItem('conferente_theme');
    if (saved === 'dark') {
      document.body.classList.add('dark');
      el.themeIcon.textContent = '☀️';
    }
  }

  function toggleTheme() {
    const isDark = document.body.classList.toggle('dark');
    el.themeIcon.textContent = isDark ? '☀️' : '🌙';
    localStorage.setItem('conferente_theme', isDark ? 'dark' : 'light');
  }

  // ==================== EVENTOS ====================
  function bindEvents() {
    // Retomar sessão anterior
    el.btnResumeSession.addEventListener('click', resumeLastSession);

    // Garante salvamento imediato e encerra o PowerShell quando a aba/navegador fechar
    window.addEventListener('pagehide', () => flushSessionOnClose(true));
    window.addEventListener('beforeunload', () => flushSessionOnClose(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushSessionOnClose(false);
    });
    window.addEventListener('afterprint', () => {
      fetch('/api/printing?active=0', { method: 'POST' }).catch(() => {});
    });

    // Busca automática
    el.formAutoSearch.addEventListener('submit', (e) => {
      e.preventDefault();
      runAutoSearch(el.inputAutoFilename.value.trim(), true);
    });

    el.btnSaveDir.addEventListener('click', async () => {
      const dir = el.inputCustomDir.value.trim();
      await saveServerConfig({ extraSearchDirs: dir ? [dir] : [] });
      showToast(dir ? 'Pasta personalizada salva!' : 'Pasta personalizada removida.', 'success');
      loadQuickFiles();
    });

    // Busca manual (janela nativa do Windows)
    el.btnOpenManual.addEventListener('click', () => {
      el.inputManualFile.value = '';
      el.inputManualFile.click();
    });

    el.inputManualFile.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) openManualFileObject(file);
    });

    // Drag & Drop
    ['dragenter', 'dragover'].forEach((evt) => {
      el.dropzoneManual.addEventListener(evt, (e) => {
        e.preventDefault();
        el.dropzoneManual.classList.add('drag-over');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      el.dropzoneManual.addEventListener(evt, (e) => {
        e.preventDefault();
        el.dropzoneManual.classList.remove('drag-over');
      });
    });

    el.dropzoneManual.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) openManualFileObject(file);
    });

    el.btnRefreshQuick.addEventListener('click', loadQuickFiles);

    // Topbar
    el.btnChangeFile.addEventListener('click', () => {
      scheduleSaveSession(true);
      el.viewMain.classList.add('hidden');
      el.viewStart.classList.remove('hidden');
      checkLastSession();
      loadQuickFiles();
      el.inputAutoFilename.focus();
    });

    el.btnToggleTheme.addEventListener('click', toggleTheme);
    el.btnColumnsModal.addEventListener('click', openColumnsModal);

    el.btnShutdownApp.addEventListener('click', async () => {
      if (!confirm('Salvar o progresso atual e encerrar o sistema Conferente?')) return;
      flushSessionOnClose();
      try {
        await fetch('/api/shutdown');
      } catch (_) {}
      document.body.innerHTML = `
        <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:'Segoe UI',sans-serif;background:#0f172a;color:#f8fafc;padding:24px;text-align:center;">
          <div style="max-width:440px;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:32px;">
            <div style="font-size:2.2rem;margin-bottom:10px;">✓</div>
            <h2 style="margin-bottom:8px;">Conferente encerrado com segurança</h2>
            <p style="color:#94a3b8;font-size:0.95rem;line-height:1.5;">
              Todo o seu progresso foi salvo em disco. Você já pode fechar esta aba do navegador.
            </p>
          </div>
        </div>
      `;
    });

    el.btnApplyColumns.addEventListener('click', () => {
      state.notaColIdx = parseInt(el.selectNotaCol.value, 10);
      state.valorColIdx = parseInt(el.selectValorCol.value, 10);
      updateColumnBadges();
      updateStats();
      performLookup(false);
      closeModal(el.modalColumns);
      showToast('Colunas atualizadas!', 'success');
    });

    // Busca de NF (dinâmica ao digitar + Enter para confirmar se único)
    el.formLookup.addEventListener('submit', (e) => {
      e.preventDefault();
      performLookup(true);
    });

    el.inputNf.addEventListener('input', () => performLookup(false));
    el.inputValor.addEventListener('input', () => performLookup(false));
    el.btnClearLookup.addEventListener('click', () => clearLookup(true));

    // Abas da tabela geral
    document.querySelectorAll('.table-panel .tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        document.querySelectorAll('.table-panel .tab').forEach((b) => b.classList.remove('active'));
        tabBtn.classList.add('active');
        state.activeTab = tabBtn.dataset.tab;
        renderMainTable();
      });
    });

    el.inputTableFilter.addEventListener('input', (e) => {
      state.tableFilter = e.target.value;
      renderMainTable();
    });

    el.btnResetConfirmations.addEventListener('click', () => {
      if (state.confirmedIds.size === 0) return;
      if (!confirm('Deseja realmente desmarcar TODAS as notas confirmadas deste arquivo?')) return;
      state.confirmedIds.clear();
      state.confirmedTimestamps = {};
      scheduleSaveSession();
      updateStats();
      renderMainTable();
      performLookup(false);
      showToast('Conferência zerada.', 'warning');
    });

    // Modal de relatórios
    el.btnOpenReports.addEventListener('click', () => {
      syncReportHeaderInputs();
      renderReportPreview();
      openModal(el.modalReports);
    });

    document.querySelectorAll('.report-switcher .tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.report-switcher .tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.activeReportTab = btn.dataset.report;
        renderReportPreview();
      });
    });

    el.btnToggleHeaderEdit.addEventListener('click', () => {
      el.reportHeaderEditor.classList.toggle('hidden');
    });

    el.btnSaveReportHeader.addEventListener('click', async () => {
      state.showStatusInAllReport = el.repCfgShowStatus.checked;
      await saveServerConfig({
        reportHeader: {
          company: el.repCfgCompany.value.trim(),
          title: el.repCfgTitle.value.trim(),
          subtitle: el.repCfgSubtitle.value.trim(),
          code: el.repCfgCode.value.trim(),
        },
      });
      renderReportPreview();
      el.reportHeaderEditor.classList.add('hidden');
      showToast('Cabeçalho do relatório atualizado!', 'success');
    });

    el.repCfgShowStatus.addEventListener('change', () => {
      state.showStatusInAllReport = el.repCfgShowStatus.checked;
      renderReportPreview();
    });

    el.btnPrintCurrent.addEventListener('click', () => printReports(state.activeReportTab));
    el.btnPrintBoth.addEventListener('click', () => printReports('both'));
    el.btnExportUnconfirmedCsv.addEventListener('click', exportUnconfirmedCsv);

    // Fechar modais
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = $(btn.dataset.closeModal);
        if (target) closeModal(target);
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop);
      });
    });

    // Tecla ESC fecha modais
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeModal(el.modalColumns);
        closeModal(el.modalReports);
      }
    });
  }

  // ==================== INICIALIZAÇÃO ====================
  async function init() {
    initTheme();
    bindEvents();
    startServerHeartbeat();
    await loadServerConfig();
    await checkLastSession();
    await loadQuickFiles();
    el.inputAutoFilename.focus();
  }

  init();
})();
