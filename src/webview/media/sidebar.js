(function () {
  // @ts-ignore
  const vscode = acquireVsCodeApi();

  // Views & Nav
  const viewRca = document.getElementById('view-rca');
  const viewVault = document.getElementById('view-vault');
  const viewSettings = document.getElementById('view-settings');
  const navLogoBtn = document.getElementById('nav-rca-logo');
  const navVaultBtn = document.getElementById('nav-vault-btn');
  const navSettingsBtn = document.getElementById('nav-settings-btn');
  const navClearBtn = document.getElementById('nav-clear-btn');

  // Header Ollama status
  const headerOllamaWrap = document.getElementById('header-ollama-status');
  const headerOllamaDot = document.getElementById('header-ollama-dot');

  // RCA View elements
  const inputToggle = document.getElementById('input-error-toggle');
  const inputBody = document.getElementById('input-error-body');
  const inputChevron = document.getElementById('input-error-chevron');
  const errorSourceBadge = document.getElementById('error-source-badge');
  const errorInput = document.getElementById('error-input');
  const errorMetaChip = document.getElementById('error-meta-chip');
  const captureBtn = document.getElementById('capture-selection-btn');
  const analyzeBtn = document.getElementById('analyze-btn');
  const analyzeLabel = document.getElementById('analyze-btn-label');

  const rcaErrorBanner = document.getElementById('rca-error-banner');
  const rcaSection = document.getElementById('rca-section');
  const rcaConfidenceBadge = document.getElementById('rca-confidence-badge');
  const rcaLatencyBadge = document.getElementById('rca-latency-badge');
  const rcaMarkdown = document.getElementById('rca-markdown');
  const promptBtn = document.getElementById('prompt-disclosure-btn');
  const promptPanel = document.getElementById('prompt-disclosure-panel');
  const promptChevron = document.getElementById('prompt-disclosure-chevron');

  const fixSection = document.getElementById('fix-section');
  const fixTargetFile = document.getElementById('fix-target-file');
  const inlineTab = document.getElementById('diff-mode-inline');
  const splitTab = document.getElementById('diff-mode-split');
  const inlineView = document.getElementById('diff-view-inline');
  const splitView = document.getElementById('diff-view-split');
  const applyPatchBtn = document.getElementById('apply-patch-btn');
  const applyPatchLabel = document.getElementById('apply-patch-label');
  const exportReportBtn = document.getElementById('export-report-btn');
  const copyDiffBtn = document.getElementById('copy-diff-btn');

  const relatedList = document.getElementById('related-incidents-list');

  // Vault View elements
  const vaultMetricCount = document.getElementById('vault-metric-count');
  const vaultMetricSize = document.getElementById('vault-metric-size');
  const vaultMetricSync = document.getElementById('vault-metric-sync');
  const reindexBtn = document.getElementById('reindex-btn');
  const reindexLabel = document.getElementById('reindex-label');
  const importBundleBtn = document.getElementById('import-bundle-btn');
  const incidentSearch = document.getElementById('incident-search');
  const filterPills = document.querySelectorAll('.bb-filter-pill');
  const visibleCountEl = document.getElementById('visible-count');
  const vaultIncidentList = document.getElementById('vault-incident-list');

  // Settings View elements
  const ollamaStatusPill = document.getElementById('ollama-status-pill');
  const ollamaEndpoint = document.getElementById('ollama-endpoint');
  const pingBtn = document.getElementById('ping-btn');
  const rcaModelSelect = document.getElementById('rca-model');
  const ctxWindowSelect = document.getElementById('ctx-window');
  const tempInput = document.getElementById('temp-input');
  const embedderLabel = document.getElementById('embedder-label');
  const topkSlider = document.getElementById('topk-slider');
  const topkValue = document.getElementById('topk-value');
  const scoreSlider = document.getElementById('score-slider');
  const scoreValue = document.getElementById('score-value');
  const swStrictOffline = document.getElementById('sw-strict-offline');
  const swAutoScrub = document.getElementById('sw-auto-scrub');
  const swAuditLog = document.getElementById('sw-audit-log');
  const saveConfigBtn = document.getElementById('save-config-btn');
  const saveConfigLabel = document.getElementById('save-config-label');
  const resetConfigBtn = document.getElementById('reset-config-btn');
  const purgeCacheBtn = document.getElementById('purge-cache-btn');

  // State
  let activeView = 'rca';
  let currentRawMarkdown = '';
  let currentDiff = '';
  let currentLanguageId = 'text';
  let currentFileName = '';
  let vaultIncidents = [];
  let activeSourceFilter = 'all';

  function setView(viewName) {
    activeView = viewName;
    if (viewRca) viewRca.hidden = viewName !== 'rca';
    if (viewVault) viewVault.hidden = viewName !== 'vault';
    if (viewSettings) viewSettings.hidden = viewName !== 'settings';

    if (navVaultBtn) navVaultBtn.classList.toggle('active', viewName === 'vault');
    if (navSettingsBtn) navSettingsBtn.classList.toggle('active', viewName === 'settings');

    if (viewName === 'vault') {
      vscode.postMessage({ type: 'get-vault' });
    }
  }

  if (navLogoBtn) navLogoBtn.addEventListener('click', () => setView('rca'));
  if (navVaultBtn) navVaultBtn.addEventListener('click', () => setView(activeView === 'vault' ? 'rca' : 'vault'));
  if (navSettingsBtn) navSettingsBtn.addEventListener('click', () => setView(activeView === 'settings' ? 'rca' : 'settings'));

  if (navClearBtn) {
    navClearBtn.addEventListener('click', () => {
      clearRcaOutput();
      if (errorInput) errorInput.value = '';
      if (errorMetaChip) errorMetaChip.textContent = 'Ready · SHA-256 —';
      setView('rca');
    });
  }

  function clearRcaOutput() {
    currentRawMarkdown = '';
    currentDiff = '';
    if (rcaErrorBanner) rcaErrorBanner.hidden = true;
    if (rcaSection) rcaSection.hidden = true;
    if (fixSection) fixSection.hidden = true;
    if (rcaMarkdown) rcaMarkdown.innerHTML = '';
    if (inlineView) inlineView.innerHTML = '';
    if (splitView) splitView.innerHTML = '';
  }

  // Collapsible Input Error
  if (inputToggle && inputBody && inputChevron) {
    inputToggle.addEventListener('click', () => {
      const expanded = inputToggle.getAttribute('aria-expanded') === 'true';
      inputToggle.setAttribute('aria-expanded', String(!expanded));
      inputBody.hidden = expanded;
      inputChevron.style.transform = expanded ? 'rotate(-90deg)' : 'rotate(0deg)';
    });
  }

  // Prompt Disclosure
  if (promptBtn && promptPanel && promptChevron) {
    promptBtn.addEventListener('click', () => {
      const expanded = promptBtn.getAttribute('aria-expanded') === 'true';
      promptBtn.setAttribute('aria-expanded', String(!expanded));
      promptPanel.hidden = expanded;
      promptChevron.style.transform = expanded ? 'rotate(0deg)' : 'rotate(90deg)';
    });
  }

  // Diff Mode Toggle
  function setDiffMode(mode) {
    const isInline = mode === 'inline';
    if (inlineTab) inlineTab.setAttribute('aria-selected', String(isInline));
    if (splitTab) splitTab.setAttribute('aria-selected', String(!isInline));
    if (inlineView) inlineView.hidden = !isInline;
    if (splitView) splitView.hidden = isInline;
  }
  if (inlineTab) inlineTab.addEventListener('click', () => setDiffMode('inline'));
  if (splitTab) splitTab.addEventListener('click', () => setDiffMode('split'));

  // Capture Selection & Analyze
  if (captureBtn) {
    captureBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'capture-selection' });
    });
  }

  if (analyzeBtn) {
    analyzeBtn.addEventListener('click', () => {
      const text = errorInput ? errorInput.value.trim() : '';
      if (!text) return;
      vscode.postMessage({
        type: 'trigger-analysis',
        text,
        languageId: currentLanguageId,
        fileName: currentFileName,
      });
    });
  }

  // Patch & Export Actions
  if (applyPatchBtn) {
    applyPatchBtn.addEventListener('click', () => {
      if (!currentDiff) return;
      vscode.postMessage({ type: 'apply-patch', diff: currentDiff });
    });
  }

  if (exportReportBtn) {
    exportReportBtn.addEventListener('click', () => {
      const report = [
        '# BugBrain AI — Root Cause Analysis Report',
        '',
        '## Captured Error',
        '```',
        errorInput ? errorInput.value : '',
        '```',
        '',
        currentRawMarkdown || '_No RCA generated._',
      ].join('\n');
      vscode.postMessage({ type: 'export-report', markdown: report });
    });
  }

  if (copyDiffBtn) {
    copyDiffBtn.addEventListener('click', () => {
      if (!currentDiff) return;
      vscode.postMessage({ type: 'copy-to-clipboard', text: currentDiff });
      copyDiffBtn.classList.add('copied');
      setTimeout(() => copyDiffBtn.classList.remove('copied'), 1200);
    });
  }

  // Vault Actions
  if (reindexBtn && reindexLabel) {
    reindexBtn.addEventListener('click', () => {
      reindexBtn.setAttribute('disabled', 'true');
      reindexLabel.textContent = 'Indexing…';
      vscode.postMessage({ type: 'reindex-vault' });
    });
  }

  if (importBundleBtn) {
    importBundleBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'import-bundle' });
    });
  }

  if (incidentSearch) {
    incidentSearch.addEventListener('input', renderVaultList);
  }

  filterPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      activeSourceFilter = pill.getAttribute('data-source') || 'all';
      filterPills.forEach((p) => p.setAttribute('aria-selected', String(p === pill)));
      renderVaultList();
    });
  });

  // Settings Actions
  if (topkSlider && topkValue) {
    topkSlider.addEventListener('input', () => {
      topkValue.textContent = topkSlider.value;
    });
  }
  if (scoreSlider && scoreValue) {
    scoreSlider.addEventListener('input', () => {
      scoreValue.textContent = (Number(scoreSlider.value) / 100).toFixed(2);
    });
  }

  document.querySelectorAll('.bb-switch').forEach((sw) => {
    sw.addEventListener('click', () => {
      const checked = sw.getAttribute('aria-checked') === 'true';
      sw.setAttribute('aria-checked', String(!checked));
    });
  });

  if (pingBtn) {
    pingBtn.addEventListener('click', () => {
      pingBtn.textContent = 'Pinging…';
      vscode.postMessage({
        type: 'ping-ollama',
        ollamaUrl: ollamaEndpoint ? ollamaEndpoint.value.trim() : undefined,
      });
    });
  }

  if (saveConfigBtn) {
    saveConfigBtn.addEventListener('click', () => {
      const configPayload = {
        ollamaUrl: ollamaEndpoint ? ollamaEndpoint.value.trim() : 'http://127.0.0.1:11434',
        generativeModel: rcaModelSelect ? rcaModelSelect.value : 'qwen2.5-coder:1.5b',
        contextWindow: ctxWindowSelect ? Number(ctxWindowSelect.value) : 8192,
        temperature: tempInput ? parseFloat(tempInput.value) || 0.15 : 0.15,
        retrievalTopK: topkSlider ? Number(topkSlider.value) : 3,
        minSimilarity: scoreSlider ? Number(scoreSlider.value) / 100 : 0.55,
        strictOfflineMode: swStrictOffline?.getAttribute('aria-checked') === 'true',
        autoScrubPii: swAutoScrub?.getAttribute('aria-checked') === 'true',
        localAuditLogOnly: swAuditLog?.getAttribute('aria-checked') === 'true',
      };
      vscode.postMessage({ type: 'save-config', config: configPayload });
    });
  }

  if (resetConfigBtn) {
    resetConfigBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'reset-config' });
    });
  }

  if (purgeCacheBtn) {
    purgeCacheBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'purge-cache' });
    });
  }

  // Message Handler from Extension Host
  window.addEventListener('message', (event) => {
    const msg = event.data;
    switch (msg.type) {
      case 'ollama-status': {
        updateOllamaStatus(msg.data);
        break;
      }
      case 'config-data': {
        applyConfigToForm(msg.data);
        break;
      }
      case 'config-saved': {
        if (saveConfigBtn && saveConfigLabel) {
          saveConfigLabel.textContent = 'Saved';
          saveConfigBtn.classList.add('success');
          setTimeout(() => {
            saveConfigLabel.textContent = 'Save Config';
            saveConfigBtn.classList.remove('success');
          }, 1400);
        }
        break;
      }
      case 'vault-data': {
        vaultIncidents = msg.data?.incidents || [];
        updateVaultMetrics(msg.data?.stats);
        renderVaultList();
        if (relatedList && relatedList.children.length === 0) {
          renderRelatedIncidents(
            vaultIncidents.slice(0, 3).map((inc) => ({ incident: inc, score: 0.94, matchType: 'local_index' }))
          );
        }
        break;
      }
      case 'reindex-complete': {
        if (reindexBtn && reindexLabel) {
          reindexBtn.removeAttribute('disabled');
          reindexLabel.textContent = 'Re-index Vault';
        }
        break;
      }
      case 'captured-selection': {
        setView('rca');
        const d = msg.data || {};
        currentLanguageId = d.languageId || 'text';
        currentFileName = d.fileName || '';
        if (errorInput) errorInput.value = d.rawError || '';
        if (errorSourceBadge) errorSourceBadge.textContent = d.languageId || 'Editor';
        if (errorMetaChip) {
          const shortFp = d.fingerprint ? `#${d.fingerprint.slice(0, 6)}` : '—';
          errorMetaChip.textContent = `${currentLanguageId} · SHA-256 ${shortFp}`;
        }
        break;
      }
      case 'rca-started': {
        setView('rca');
        clearRcaOutput();
        const d = msg.data || {};
        currentLanguageId = d.languageId || 'text';
        currentFileName = d.fileName || '';
        if (errorInput && d.rawError) errorInput.value = d.rawError;
        if (errorSourceBadge) {
          errorSourceBadge.textContent = currentLanguageId === 'terminal' ? 'Terminal' : currentLanguageId || 'Stderr';
        }
        if (errorMetaChip) {
          const shortFp = d.fingerprint ? `#${d.fingerprint.slice(0, 6)}` : '—';
          errorMetaChip.textContent = `${currentLanguageId} · SHA-256 ${shortFp}`;
        }
        if (promptPanel) {
          promptPanel.innerHTML =
            `<div>fingerprint: sha256:${escapeHtml((d.fingerprint || '').slice(0, 16))}</div>` +
            `<div>normalized: ${escapeHtml((d.normalizedError || '').slice(0, 160))}</div>`;
        }
        if (analyzeBtn && analyzeLabel) {
          analyzeBtn.setAttribute('disabled', 'true');
          analyzeLabel.textContent = 'Analyzing locally…';
        }
        if (rcaSection) rcaSection.hidden = false;
        if (rcaConfidenceBadge) {
          rcaConfidenceBadge.className = 'bb-pill-amber tabular-nums';
          rcaConfidenceBadge.textContent = 'Searching…';
        }
        if (rcaLatencyBadge) rcaLatencyBadge.textContent = '—';
        if (rcaMarkdown) rcaMarkdown.innerHTML = '<span style="color:var(--vscode-muted)">Searching local incident vault…</span>';
        break;
      }
      case 'retrieval-complete': {
        const matches = msg.data?.matches || [];
        const latency = msg.data?.retrievalLatencyMs;
        if (rcaLatencyBadge && typeof latency === 'number') {
          rcaLatencyBadge.textContent = `${latency}ms`;
        }
        if (rcaConfidenceBadge) {
          if (matches.length > 0) {
            const pct = Math.min(99, Math.max(45, Math.round((matches[0].score || 0.7) * 100)));
            rcaConfidenceBadge.className = 'bb-pill-emerald tabular-nums';
            rcaConfidenceBadge.textContent = `${pct}% Match`;
          } else {
            rcaConfidenceBadge.className = 'bb-pill-amber tabular-nums';
            rcaConfidenceBadge.textContent = 'Low Context';
          }
        }
        renderRelatedIncidents(matches);
        if (rcaMarkdown) rcaMarkdown.innerHTML = '<span style="color:var(--vscode-muted)">Streaming local RCA…</span>';
        break;
      }
      case 'rca-chunk': {
        if (!currentRawMarkdown && rcaMarkdown) rcaMarkdown.innerHTML = '';
        currentRawMarkdown += msg.data?.token || '';
        if (rcaMarkdown) {
          rcaMarkdown.innerHTML = renderSimpleMarkdown(currentRawMarkdown);
        }
        break;
      }
      case 'rca-complete': {
        if (analyzeBtn && analyzeLabel) {
          analyzeBtn.removeAttribute('disabled');
          analyzeLabel.textContent = 'Analyze Error';
        }
        const full = msg.data?.fullOutput || currentRawMarkdown;
        currentRawMarkdown = full;
        if (rcaMarkdown) rcaMarkdown.innerHTML = renderSimpleMarkdown(full);

        const extractedDiff = extractDiffBlock(full) || msg.data?.matches?.[0]?.incident?.patch_diff || '';
        if (extractedDiff) {
          renderDiff(extractedDiff, currentFileName || extractTargetFile(extractedDiff));
        }
        break;
      }
      case 'rca-error': {
        if (analyzeBtn && analyzeLabel) {
          analyzeBtn.removeAttribute('disabled');
          analyzeLabel.textContent = 'Analyze Error';
        }
        if (rcaErrorBanner) {
          rcaErrorBanner.hidden = false;
          rcaErrorBanner.textContent = msg.data?.message || 'Local inference failed.';
        }
        if (rcaConfidenceBadge) {
          rcaConfidenceBadge.className = 'bb-pill-amber tabular-nums';
          rcaConfidenceBadge.textContent = 'Error';
        }
        break;
      }
      case 'patch-applied': {
        if (applyPatchBtn && applyPatchLabel) {
          applyPatchLabel.textContent = 'Patch Applied';
          applyPatchBtn.classList.add('success');
          setTimeout(() => {
            applyPatchLabel.textContent = 'Apply Patch';
            applyPatchBtn.classList.remove('success');
          }, 1600);
        }
        break;
      }
      case 'clear-history': {
        clearRcaOutput();
        if (errorInput) errorInput.value = '';
        break;
      }
    }
  });

  function updateOllamaStatus(status) {
    if (pingBtn) pingBtn.textContent = 'Ping';
    const online = Boolean(status?.online);
    if (headerOllamaDot) {
      headerOllamaDot.classList.toggle('offline', !online);
    }
    if (headerOllamaWrap) {
      headerOllamaWrap.title = online
        ? `Ollama connected (${status.latencyMs ?? 0}ms · local)`
        : status?.message || 'Ollama offline';
    }
    if (ollamaStatusPill) {
      if (online) {
        ollamaStatusPill.className = 'bb-pill-emerald';
        ollamaStatusPill.textContent = `Connected · ${status.latencyMs ?? 0}ms`;
      } else {
        ollamaStatusPill.className = 'bb-pill-amber';
        ollamaStatusPill.textContent = 'Offline';
      }
    }
    if (online && Array.isArray(status.models) && status.models.length > 0 && rcaModelSelect) {
      const currentVal = rcaModelSelect.value;
      const existing = new Set(Array.from(rcaModelSelect.options).map((o) => o.value));
      for (const m of status.models) {
        if (!existing.has(m)) {
          const opt = document.createElement('option');
          opt.value = m;
          opt.textContent = `${m} (local)`;
          rcaModelSelect.appendChild(opt);
        }
      }
      if (currentVal) rcaModelSelect.value = currentVal;
    }
  }

  function applyConfigToForm(cfg) {
    if (!cfg) return;
    if (ollamaEndpoint && cfg.ollamaUrl) ollamaEndpoint.value = cfg.ollamaUrl;
    if (rcaModelSelect && cfg.generativeModel) {
      const exists = Array.from(rcaModelSelect.options).some((o) => o.value === cfg.generativeModel);
      if (!exists) {
        const opt = document.createElement('option');
        opt.value = cfg.generativeModel;
        opt.textContent = cfg.generativeModel;
        rcaModelSelect.appendChild(opt);
      }
      rcaModelSelect.value = cfg.generativeModel;
    }
    if (ctxWindowSelect && cfg.contextWindow) ctxWindowSelect.value = String(cfg.contextWindow);
    if (tempInput && cfg.temperature !== undefined) tempInput.value = String(cfg.temperature);
    if (embedderLabel && cfg.embeddingModel) embedderLabel.textContent = `${cfg.embeddingModel} · 768d`;
    if (topkSlider && topkValue && cfg.retrievalTopK !== undefined) {
      topkSlider.value = String(cfg.retrievalTopK);
      topkValue.textContent = String(cfg.retrievalTopK);
    }
    if (scoreSlider && scoreValue && cfg.minSimilarity !== undefined) {
      scoreSlider.value = String(Math.round(cfg.minSimilarity * 100));
      scoreValue.textContent = Number(cfg.minSimilarity).toFixed(2);
    }
    if (swStrictOffline) swStrictOffline.setAttribute('aria-checked', String(Boolean(cfg.strictOfflineMode)));
    if (swAutoScrub) swAutoScrub.setAttribute('aria-checked', String(Boolean(cfg.autoScrubPii)));
    if (swAuditLog) swAuditLog.setAttribute('aria-checked', String(Boolean(cfg.localAuditLogOnly)));
  }

  function updateVaultMetrics(stats) {
    if (!stats) return;
    if (vaultMetricCount) vaultMetricCount.textContent = String(stats.totalIncidents ?? 0);
    if (vaultMetricSize) {
      const bytes = stats.vaultSizeBytes || 0;
      vaultMetricSize.textContent = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }
    if (vaultMetricSync && stats.lastSyncAt) {
      vaultMetricSync.textContent = formatRelativeTime(stats.lastSyncAt);
    }
  }

  function renderVaultList() {
    if (!vaultIncidentList) return;
    const q = (incidentSearch ? incidentSearch.value : '').trim().toLowerCase();
    const filtered = vaultIncidents.filter((inc) => {
      const matchesSource = activeSourceFilter === 'all' || inc.source === activeSourceFilter;
      const hay = `${inc.id} ${inc.title} ${inc.symptoms} ${inc.source} ${inc.fingerprint_sha256 || ''}`.toLowerCase();
      return matchesSource && (!q || hay.includes(q));
    });

    if (visibleCountEl) {
      visibleCountEl.textContent = `${filtered.length} of ${vaultIncidents.length}`;
    }

    vaultIncidentList.innerHTML = '';
    if (filtered.length === 0) {
      const empty = document.createElement('li');
      empty.style.padding = '12px 6px';
      empty.style.color = 'var(--vscode-muted)';
      empty.textContent = 'No matching incidents in local vault.';
      vaultIncidentList.appendChild(empty);
      return;
    }

    filtered.forEach((inc, idx) => {
      const li = document.createElement('li');
      li.className = 'bb-vault-row';
      const statusTag = (inc.tags && inc.tags[0]) || 'Indexed';
      const age = inc.timestamp ? formatRelativeTime(inc.timestamp) : 'local';
      const shortFp = inc.fingerprint_sha256 ? inc.fingerprint_sha256.slice(0, 6) : 'local';
      const expanded = idx === 0 && !q && activeSourceFilter === 'all';

      li.innerHTML = `
        <button type="button" class="bb-vault-toggle" aria-expanded="${expanded}">
          <div class="bb-row-gap" style="min-width:0;">
            <span class="mono" style="font-size:11px; font-weight:500; color:var(--indigo); flex-shrink:0;">${escapeHtml(inc.id)}</span>
            <span class="truncate" style="font-size:11.5px; font-weight:500; color:#e4e4e7;">${escapeHtml(inc.title)}</span>
          </div>
          <div class="bb-row-gap" style="flex-shrink:0;">
            <span class="bb-pill-indigo">${escapeHtml(statusTag)}</span>
            <span class="mono tabular-nums" style="font-size:10px; color:var(--vscode-muted);">${escapeHtml(age)}</span>
          </div>
        </button>
        <div class="bb-row-between" style="margin-top:2px; font-size:10.5px; color:var(--vscode-muted);">
          <span class="mono truncate">${escapeHtml(inc.source)} · #${escapeHtml(shortFp)}</span>
        </div>
        <div class="bb-vault-detail" ${expanded ? '' : 'hidden'}>
          <div class="bb-row-between mono" style="font-size:10px; color:var(--vscode-muted);">
            <span>sha256:${escapeHtml((inc.fingerprint_sha256 || 'n/a').slice(0, 14))}</span>
            <span>${escapeHtml(inc.severity || 'P2')}</span>
          </div>
          <p style="margin:0; font-size:11px; color:#d4d4d8;">${escapeHtml(inc.root_cause)}</p>
          <div class="bb-row-gap">
            <button type="button" class="bb-btn-secondary flex-1 open-in-rca-btn" style="height:24px; font-size:10.5px;">Open in RCA</button>
            <button type="button" class="bb-btn-secondary copy-sha-btn mono" style="height:24px; font-size:10.5px;">Copy SHA</button>
          </div>
        </div>
      `;

      const toggleBtn = li.querySelector('.bb-vault-toggle');
      const detailBox = li.querySelector('.bb-vault-detail');
      if (toggleBtn && detailBox) {
        toggleBtn.addEventListener('click', () => {
          const isExp = toggleBtn.getAttribute('aria-expanded') === 'true';
          toggleBtn.setAttribute('aria-expanded', String(!isExp));
          detailBox.hidden = isExp;
        });
      }

      const openRcaBtn = li.querySelector('.open-in-rca-btn');
      if (openRcaBtn) {
        openRcaBtn.addEventListener('click', () => {
          loadIncidentIntoRca(inc);
        });
      }

      const copyShaBtn = li.querySelector('.copy-sha-btn');
      if (copyShaBtn) {
        copyShaBtn.addEventListener('click', () => {
          const fp = inc.fingerprint_sha256 || inc.id;
          vscode.postMessage({ type: 'copy-to-clipboard', text: fp });
          copyShaBtn.textContent = 'Copied';
          setTimeout(() => {
            copyShaBtn.textContent = 'Copy SHA';
          }, 1200);
        });
      }

      vaultIncidentList.appendChild(li);
    });
  }

  function renderRelatedIncidents(matches) {
    if (!relatedList) return;
    relatedList.innerHTML = '';
    if (!matches || matches.length === 0) {
      const li = document.createElement('li');
      li.style.padding = '6px';
      li.style.color = 'var(--vscode-muted)';
      li.textContent = 'No matching incidents found yet.';
      relatedList.appendChild(li);
      return;
    }

    matches.slice(0, 5).forEach((m) => {
      const inc = m.incident;
      const pct = Math.min(99, Math.max(25, Math.round((m.score <= 1 ? m.score : m.score) * 100)));
      const barClass = pct >= 80 ? '' : pct >= 65 ? 'mid' : 'low';
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bb-incident-link';
      btn.innerHTML = `
        <div class="bb-row-gap" style="min-width:0; font-size:11.5px;">
          <span class="mono" style="font-size:11px; color:var(--indigo); flex-shrink:0;">${escapeHtml(inc.id)}</span>
          <span style="color:var(--vscode-muted);">·</span>
          <span class="truncate" style="color:#e4e4e7;">${escapeHtml(inc.title)}</span>
          <span style="color:var(--vscode-muted);">·</span>
          <span style="color:var(--vscode-muted); font-size:11px; flex-shrink:0;">${escapeHtml(inc.source)}</span>
        </div>
        <div class="bb-row-gap" style="flex-shrink:0;">
          <div class="bb-bar-track"><div class="bb-bar-fill ${barClass}" style="width:${pct}%"></div></div>
          <span class="mono tabular-nums" style="font-size:10.5px; color:${pct >= 80 ? 'var(--emerald)' : 'var(--vscode-muted)'}; width:26px; text-align:right;">${pct}%</span>
        </div>
      `;
      btn.addEventListener('click', () => loadIncidentIntoRca(inc));
      li.appendChild(btn);
      relatedList.appendChild(li);
    });
  }

  function loadIncidentIntoRca(inc) {
    setView('rca');
    if (errorInput) errorInput.value = inc.symptoms || inc.title;
    if (errorMetaChip) {
      const shortFp = inc.fingerprint_sha256 ? `#${inc.fingerprint_sha256.slice(0, 6)}` : 'vault';
      errorMetaChip.textContent = `${inc.source} · SHA-256 ${shortFp}`;
    }
    if (rcaSection) rcaSection.hidden = false;
    if (rcaConfidenceBadge) {
      rcaConfidenceBadge.className = 'bb-pill-emerald tabular-nums';
      rcaConfidenceBadge.textContent = 'Vault Record';
    }
    if (rcaLatencyBadge) rcaLatencyBadge.textContent = 'Local';
    const md = `**${inc.id}** — ${inc.root_cause}\n\n**Remediation:** ${inc.remediation}`;
    currentRawMarkdown = md;
    if (rcaMarkdown) rcaMarkdown.innerHTML = renderSimpleMarkdown(md);
    if (inc.patch_diff) {
      renderDiff(inc.patch_diff, extractTargetFile(inc.patch_diff));
    } else if (fixSection) {
      fixSection.hidden = true;
    }
  }

  function renderDiff(diffText, targetFile) {
    currentDiff = diffText;
    if (fixSection) fixSection.hidden = false;
    if (fixTargetFile) fixTargetFile.textContent = targetFile || '';

    const lines = diffText.split('\n');
    let inlineHtml = '';
    let leftHtml = '';
    let rightHtml = '';
    let oldLn = 1;
    let newLn = 1;

    for (const line of lines) {
      if (line.startsWith('---') || line.startsWith('+++')) continue;
      if (line.startsWith('@@')) {
        const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
        if (m) {
          oldLn = parseInt(m[1], 10);
          newLn = parseInt(m[2], 10);
        }
        continue;
      }

      if (line.startsWith('-')) {
        const code = escapeHtml(line.slice(1));
        inlineHtml += `<div class="bb-diff-line del"><span class="bb-diff-ln tabular-nums">${oldLn}</span><span class="bb-diff-sign">-</span><span class="bb-diff-code">${code}</span></div>`;
        leftHtml += `<div class="bb-diff-line del"><span class="bb-diff-ln tabular-nums">${oldLn}</span><span class="bb-diff-sign">-</span><span class="bb-diff-code truncate">${code}</span></div>`;
        oldLn += 1;
      } else if (line.startsWith('+')) {
        const code = escapeHtml(line.slice(1));
        inlineHtml += `<div class="bb-diff-line add"><span class="bb-diff-ln tabular-nums">${newLn}</span><span class="bb-diff-sign">+</span><span class="bb-diff-code">${code}</span></div>`;
        rightHtml += `<div class="bb-diff-line add"><span class="bb-diff-ln tabular-nums">${newLn}</span><span class="bb-diff-sign">+</span><span class="bb-diff-code truncate">${code}</span></div>`;
        newLn += 1;
      } else {
        const code = escapeHtml(line.startsWith(' ') ? line.slice(1) : line);
        inlineHtml += `<div class="bb-diff-line ctx"><span class="bb-diff-ln tabular-nums">${newLn}</span><span class="bb-diff-sign"> </span><span class="bb-diff-code">${code}</span></div>`;
        leftHtml += `<div class="bb-diff-line ctx"><span class="bb-diff-ln tabular-nums">${oldLn}</span><span class="bb-diff-sign"> </span><span class="bb-diff-code truncate">${code}</span></div>`;
        rightHtml += `<div class="bb-diff-line ctx"><span class="bb-diff-ln tabular-nums">${newLn}</span><span class="bb-diff-sign"> </span><span class="bb-diff-code truncate">${code}</span></div>`;
        oldLn += 1;
        newLn += 1;
      }
    }

    if (inlineView) inlineView.innerHTML = inlineHtml;
    if (splitView) {
      splitView.innerHTML =
        `<div class="bb-diff-split-col">${leftHtml || '<div style="min-height:24px;"></div>'}</div>` +
        `<div class="bb-diff-split-col">${rightHtml || '<div style="min-height:24px;"></div>'}</div>`;
    }
  }

  function extractDiffBlock(md) {
    const match = md.match(/```diff\s*\n([\s\S]*?)```/i);
    return match ? match[1].trim() : '';
  }

  function extractTargetFile(diffText) {
    const match = diffText.match(/^\+\+\+\s+(?:b\/)?(.+)$/m);
    return match ? match[1].trim() : '';
  }

  function renderSimpleMarkdown(md) {
    const withoutDiff = md.replace(/```diff[\s\S]*?```/gi, '').trim();
    const escaped = escapeHtml(withoutDiff);
    return escaped
      .replace(/^### (.+)$/gm, '<div style="font-weight:600; color:#f4f4f5; margin-top:6px;">$1</div>')
      .replace(/^## (.+)$/gm, '<div style="font-weight:600; color:#f4f4f5; margin-top:6px;">$1</div>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n\n/g, '<br><br>')
      .replace(/\n/g, '<br>');
  }

  function formatRelativeTime(iso) {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return `${diffSec}s`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
    return `${Math.floor(diffSec / 86400)}d`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Request initial state on load
  vscode.postMessage({ type: 'init-state' });
})();
