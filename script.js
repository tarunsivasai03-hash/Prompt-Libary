(function() {
  'use strict';

  const STORAGE_KEY = 'promptLibrary.items.v2';
  const NOTES_KEY   = 'promptNotes.v1';
  const META_VERSION = 'v1';
  const THEME_KEY   = 'promptLibrary.theme';
  const GIST_ID_KEY = 'promptLibrary.gistId';
  const GIST_FILENAME_KEY = 'promptLibrary.gistFilename';

  /* ── DOM refs ─────────────────────────────────────────────── */
  const form        = document.getElementById('prompt-form');
  const titleInput  = document.getElementById('prompt-title');
  const modelInput  = document.getElementById('model-name');
  const tagsInput   = document.getElementById('prompt-tags');
  const contentInput= document.getElementById('prompt-content');
  const searchInput = document.getElementById('search-prompts');
  const formErrorEl = document.getElementById('form-error');
  const listEl      = document.getElementById('prompts-list');
  const emptyEl     = document.getElementById('prompts-empty');
  const countEl     = document.getElementById('prompt-count');
  const cardTemplate= document.getElementById('prompt-card-template');
  const formHeading = document.getElementById('form-heading');
  const submitBtn   = document.getElementById('save-btn');
  const clearBtn    = document.getElementById('clear-btn');
  const themeToggle = document.getElementById('theme-toggle');
  const toastContainer = document.getElementById('toast-container');

  let currentEditId = null;

  /* ══════════════════════════════════════════════════════════
     INIT
  ══════════════════════════════════════════════════════════ */
  function init() {
    initTheme();
    form.addEventListener('submit', handleSubmit);
    clearBtn.addEventListener('click', exitEditMode);
    searchInput.addEventListener('input', handleSearch);
    listEl.addEventListener('click', handleCardActions);
    if (themeToggle) themeToggle.addEventListener('click', toggleTheme);
    render(loadPrompts());
    setupImportExport();
  }

  /* ══════════════════════════════════════════════════════════
     THEME
  ══════════════════════════════════════════════════════════ */
  function getStoredTheme()    { try { return localStorage.getItem(THEME_KEY); } catch { return null; } }
  function storeTheme(v)       { try { localStorage.setItem(THEME_KEY, v); }    catch {} }
  function detectPreferredTheme() {
    try { return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
    catch { return 'light'; }
  }

  function applyTheme(theme) {
    if (!theme) return;
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
      if (themeToggle) { themeToggle.textContent = '☀️'; themeToggle.setAttribute('aria-pressed', 'true'); themeToggle.setAttribute('aria-label', 'Switch to light mode'); }
    } else {
      document.documentElement.removeAttribute('data-theme');
      if (themeToggle) { themeToggle.textContent = '🌙'; themeToggle.setAttribute('aria-pressed', 'false'); themeToggle.setAttribute('aria-label', 'Switch to dark mode'); }
    }
  }

  function initTheme() {
    const stored = getStoredTheme();
    applyTheme(stored || detectPreferredTheme());
    if (!stored && window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', e => applyTheme(e.matches ? 'dark' : 'light'));
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    storeTheme(next);
  }

  /* ══════════════════════════════════════════════════════════
     DATA LAYER
  ══════════════════════════════════════════════════════════ */
  function loadPrompts() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('promptLibrary.items.v1');
      if (!raw) return [];
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) return [];
      return data
        .filter(p => p && typeof p.id === 'string')
        .map(p => hydrateLegacyPrompt(p))
        .sort((a, b) => new Date(b.metadata?.createdAt || 0) - new Date(a.metadata?.createdAt || 0));
    } catch (e) {
      console.warn('Failed to parse stored prompts', e);
      return [];
    }
  }

  function savePrompts(prompts) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prompts)); }
    catch (e) { console.error('Failed to save prompts', e); }
  }

  function createId() {
    return 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function trim(str) { return (str || '').trim(); }

  /* ══════════════════════════════════════════════════════════
     TOAST NOTIFICATIONS
  ══════════════════════════════════════════════════════════ */
  function showToast(msg, duration = 2500) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      el.addEventListener('animationend', () => el.remove(), { once: true });
    }, duration);
  }

  /* ══════════════════════════════════════════════════════════
     GIST HELPERS
  ══════════════════════════════════════════════════════════ */
  function getStoredGistId() { try { return localStorage.getItem(GIST_ID_KEY); } catch { return null; } }
  function storeGistId(id) { try { id ? localStorage.setItem(GIST_ID_KEY, id) : localStorage.removeItem(GIST_ID_KEY); } catch {} }
  function getStoredGistFilename() { try { return localStorage.getItem(GIST_FILENAME_KEY); } catch { return null; } }
  function storeGistFilename(name) { try { if (name) localStorage.setItem(GIST_FILENAME_KEY, name); } catch {} }

  async function createGist(token, filename, content, description = 'Prompt library backup', publicGist = false) {
    const body = { files: { [filename]: { content } }, description, public: publicGist };
    const res = await fetch('https://api.github.com/gists', {
      method: 'POST',
      headers: { Authorization: `token ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const json = await res.json();
    if (!res.ok) throw json;
    return json;
  }

  async function updateGist(token, gistId, filename, content, description = 'Prompt library backup') {
    const body = { files: { [filename]: { content } }, description };
    const res = await fetch(`https://api.github.com/gists/${gistId}`, {
      method: 'PATCH',
      headers: { Authorization: `token ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const json = await res.json();
    if (!res.ok) throw json;
    return json;
  }

  async function fetchGist(token, gistId) {
    const headers = token ? { Authorization: `token ${token}` } : {};
    const res = await fetch(`https://api.github.com/gists/${gistId}`, { headers });
    const json = await res.json();
    if (!res.ok) throw json;
    return json;
  }

  /* ══════════════════════════════════════════════════════════
     MODAL HELPER
  ══════════════════════════════════════════════════════════ */
  function openModal({ title, placeholder = '', onConfirm }) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);

    overlay.innerHTML = `
      <div class="modal">
        <h3>${escapeHtml(title)}</h3>
        <div class="field-group">
          <textarea id="modal-textarea" rows="4" placeholder="${escapeHtml(placeholder)}" style="min-height:90px;"></textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="primary-btn" id="modal-confirm">Add Note</button>
          <button type="button" class="secondary-btn" id="modal-cancel">Cancel</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const textarea = overlay.querySelector('#modal-textarea');
    const confirmBtn = overlay.querySelector('#modal-confirm');
    const cancelBtn  = overlay.querySelector('#modal-cancel');

    textarea.focus();

    function close() { overlay.remove(); }

    confirmBtn.addEventListener('click', () => {
      const value = textarea.value.trim();
      if (value) { onConfirm(value); close(); }
      else { textarea.focus(); }
    });

    cancelBtn.addEventListener('click', close);

    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

    overlay.addEventListener('keydown', e => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { confirmBtn.click(); }
    });
  }

  /* ══════════════════════════════════════════════════════════
     CONFIRM HELPER (replaces native confirm())
  ══════════════════════════════════════════════════════════ */
  function openConfirm({ title, message, onConfirm }) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);

    overlay.innerHTML = `
      <div class="modal">
        <h3>${escapeHtml(title)}</h3>
        <p style="font-size:0.87rem; color:var(--text-soft); margin-bottom:0.25rem;">${escapeHtml(message)}</p>
        <div class="modal-actions" style="margin-top:1.25rem;">
          <button type="button" class="primary-btn" id="confirm-yes" style="flex:none; padding:0.7rem 1.5rem;">Delete</button>
          <button type="button" class="secondary-btn" id="confirm-no">Cancel</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const yesBtn = overlay.querySelector('#confirm-yes');
    const noBtn  = overlay.querySelector('#confirm-no');

    function close() { overlay.remove(); }

    yesBtn.addEventListener('click', () => { onConfirm(); close(); });
    noBtn.addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

    noBtn.focus();
  }

  /* ══════════════════════════════════════════════════════════
     RENDER
  ══════════════════════════════════════════════════════════ */
  function render(prompts) {
    listEl.innerHTML = '';

    if (!prompts.length) {
      emptyEl.hidden = false;
      countEl.textContent = searchInput.value ? '0 Results' : '0 Prompts';
      return;
    }

    emptyEl.hidden = true;
    countEl.textContent = `${prompts.length} Prompt${prompts.length !== 1 ? 's' : ''}`;

    const frag = document.createDocumentFragment();
    prompts.forEach((p, i) => {
      const node = cardTemplate.content.firstElementChild.cloneNode(true);
      node.dataset.id = p.id;
      node.style.animationDelay = `${i * 40}ms`;

      node.querySelector('.card-title').textContent = p.title;
      node.querySelector('.card-preview').textContent = preview(p.content);

      const metaHost = node.querySelector('[data-role=metadata]');
      if (metaHost) metaHost.replaceChildren(buildMetadataDisplay(p));

      const main = node.querySelector('.card-main');
      main.appendChild(buildRatingElement(p));
      main.appendChild(buildNotesSection(p.id));

      frag.appendChild(node);
    });

    listEl.appendChild(frag);
  }

  function preview(text) {
    const words = trim(text).split(/\s+/).slice(0, 18);
    const joined = words.join(' ');
    return joined + (trim(text).split(/\s+/).length > words.length ? ' …' : '');
  }

  /* ══════════════════════════════════════════════════════════
     FORM HANDLERS
  ══════════════════════════════════════════════════════════ */
  function handleSubmit(e) {
    e.preventDefault();
    formErrorEl.hidden = true;
    formErrorEl.textContent = '';

    const title     = trim(titleInput.value);
    const content   = trim(contentInput.value);
    const modelName = trim(modelInput.value);
    const tags      = tagsInput.value.split(',').map(t => trim(t)).filter(Boolean);

    if (!title || !content || !modelName) {
      showFormError('Title, Model, and Content are required.');
      return;
    }

    let prompts = loadPrompts();

    if (currentEditId) {
      const idx = prompts.findIndex(p => p.id === currentEditId);
      if (idx !== -1) {
        prompts[idx].title    = title;
        prompts[idx].content  = content;
        prompts[idx].tags     = tags;
        prompts[idx].metadata = trackModel(modelName, content, prompts[idx].metadata.createdAt);
      }
      exitEditMode();
      showToast('✓ Prompt updated');
    } else {
      try {
        const metadata = trackModel(modelName, content);
        prompts.unshift({ id: createId(), title, content, tags, metadata });
        showToast('✓ Prompt saved');
      } catch (err) {
        showFormError(err.message || 'Could not create prompt.');
        return;
      }
    }

    savePrompts(prompts);
    if (searchInput.value) searchInput.value = '';
    render(prompts);
    form.reset();
    titleInput.focus();
  }

  function showFormError(msg) {
    formErrorEl.textContent = msg;
    formErrorEl.hidden = false;
  }

  function handleSearch(e) {
    const query = e.target.value.toLowerCase().trim();
    const prompts = loadPrompts();
    if (!query) { render(prompts); return; }
    const filtered = prompts.filter(p => {
      const haystack = `${p.title} ${p.content} ${p.metadata?.model || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
      return haystack.includes(query);
    });
    render(filtered);
  }

  /* ══════════════════════════════════════════════════════════
     CARD ACTIONS
  ══════════════════════════════════════════════════════════ */
  function handleCardActions(e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    const card = btn.closest('.card');
    if (!card) return;
    const id = card.dataset.id;

    if (btn.classList.contains('delete-btn')) {
      openConfirm({
        title: 'Delete Prompt',
        message: 'This action cannot be undone.',
        onConfirm: () => deletePrompt(id)
      });
    } else if (btn.classList.contains('copy-btn')) {
      copyPrompt(id, btn);
    } else if (btn.classList.contains('edit-btn')) {
      enterEditMode(id);
    }
  }

  function deletePrompt(id) {
    let prompts = loadPrompts().filter(p => p.id !== id);
    savePrompts(prompts);
    showToast('Prompt deleted');
    searchInput.value ? handleSearch({ target: searchInput }) : render(prompts);
  }

  async function copyPrompt(id, btn) {
    const p = loadPrompts().find(p => p.id === id);
    if (!p) return;
    try {
      await navigator.clipboard.writeText(p.content);
      btn.textContent = '✓ Copied';
      btn.classList.add('copied');
      setTimeout(() => {
        btn.textContent = 'Copy';
        btn.classList.remove('copied');
      }, 2000);
      showToast('Copied to clipboard');
    } catch {
      showToast('Copy failed — try selecting text manually');
    }
  }

  function enterEditMode(id) {
    const p = loadPrompts().find(p => p.id === id);
    if (!p) return;
    currentEditId = id;
    formHeading.textContent = 'Edit Prompt';
    submitBtn.textContent   = 'Update Prompt';
    titleInput.value   = p.title;
    modelInput.value   = p.metadata?.model || '';
    tagsInput.value    = (p.tags || []).join(', ');
    contentInput.value = p.content;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => titleInput.focus(), 350);
  }

  function exitEditMode() {
    currentEditId = null;
    formHeading.textContent = 'Add New Prompt';
    submitBtn.textContent   = 'Save Prompt';
    formErrorEl.hidden = true;
  }

  /* ══════════════════════════════════════════════════════════
     METADATA
  ══════════════════════════════════════════════════════════ */
  function hydrateLegacyPrompt(p) {
    if (!p.tags) p.tags = [];
    if (p.metadata?.model && p.metadata?.createdAt) return p;
    try {
      const model = typeof p.model === 'string' ? p.model : 'unknown';
      p.metadata = trackModel(model, p.content || '');
    } catch {
      p.metadata = {
        model: 'unknown',
        createdAt: new Date(p.createdAt || Date.now()).toISOString(),
        updatedAt:  new Date(p.createdAt || Date.now()).toISOString(),
        tokenEstimate: estimateTokens(p.content || '', false)
      };
    }
    return p;
  }

  function trackModel(modelName, content, existingCreatedAt = null) {
    const model      = modelName.trim() || 'unknown';
    const createdAt  = existingCreatedAt || new Date().toISOString();
    const tokenEstimate = estimateTokens(content, looksLikeCode(content));
    return { model, createdAt, updatedAt: new Date().toISOString(), tokenEstimate, _v: META_VERSION };
  }

  function estimateTokens(text, isCode) {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const chars = text.length;
    let min = Math.round(0.75 * words);
    let max = Math.round(0.25 * chars);
    if (isCode) { min = Math.round(min * 1.3); max = Math.round(max * 1.3); }
    if (min > max) { const t = min; min = max; max = t; }
    const span = Math.max(min, max);
    const confidence = span >= 1000 && span <= 5000 ? 'medium' : span > 5000 ? 'low' : 'high';
    return { min, max, confidence };
  }

  function looksLikeCode(text) {
    return /[;{}<>]|\b(function|const|let|var|class|def|return|if|for|while)\b/.test(text);
  }

  function buildMetadataDisplay(prompt) {
    const frag = document.createDocumentFragment();
    const meta  = prompt.metadata;

    if (meta?.model) {
      const s = document.createElement('span');
      s.title = 'Target AI Model';
      s.textContent = `🤖 ${meta.model}`;
      frag.appendChild(s);
    }

    if (Array.isArray(prompt.tags)) {
      prompt.tags.forEach(tag => {
        const s = document.createElement('span');
        s.textContent = `#${tag}`;
        frag.appendChild(s);
      });
    }

    if (meta?.tokenEstimate) {
      const s = document.createElement('span');
      s.title = `Estimated tokens (${meta.tokenEstimate.confidence} confidence)`;
      s.textContent = `📊 ~${Math.round((meta.tokenEstimate.min + meta.tokenEstimate.max) / 2)} tokens`;
      frag.appendChild(s);
    }

    return frag;
  }

  /* ══════════════════════════════════════════════════════════
     RATING
  ══════════════════════════════════════════════════════════ */
  const MAX_STARS = 5;

  function setRating(promptId, value) {
    const prompts = loadPrompts();
    const p = prompts.find(p => p.id === promptId);
    if (!p) return;
    const next = Number(value);
    p.userRating = p.userRating === next ? null : next;
    savePrompts(prompts);

    const card = listEl.querySelector(`[data-id="${promptId}"]`);
    if (card) {
      card.querySelectorAll('button.star').forEach(btn => {
        const val = Number(btn.dataset.value);
        const filled = p.userRating != null && p.userRating >= val;
        btn.classList.toggle('filled', filled);
        btn.textContent = filled ? '★' : '☆';
        btn.setAttribute('aria-checked', String(p.userRating === val));
      });
    }
  }

  function buildRatingElement(prompt) {
    if (!('userRating' in prompt)) prompt.userRating = null;
    const wrap = document.createElement('div');
    wrap.className = 'rating';
    wrap.setAttribute('role', 'radiogroup');
    wrap.setAttribute('aria-label', `Rate ${prompt.title}`);
    for (let i = 1; i <= MAX_STARS; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'star' + (prompt.userRating >= i ? ' filled' : '');
      btn.dataset.value = String(i);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(prompt.userRating === i));
      btn.textContent = prompt.userRating >= i ? '★' : '☆';
      btn.addEventListener('click', () => setRating(prompt.id, i));
      wrap.appendChild(btn);
    }
    return wrap;
  }

  /* ══════════════════════════════════════════════════════════
     NOTES — modal-based (no prompt() dialogs)
  ══════════════════════════════════════════════════════════ */
  function loadNotesStore() {
    try { const r = localStorage.getItem(NOTES_KEY); return r ? JSON.parse(r) : {}; }
    catch { return {}; }
  }

  function saveNotesStore(store) {
    try { localStorage.setItem(NOTES_KEY, JSON.stringify(store)); }
    catch (e) { console.error('Failed to persist notes', e); }
  }

  function getNotes(promptId) {
    const store = loadNotesStore();
    return (Array.isArray(store[promptId]) ? store[promptId] : [])
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  function buildNotesSection(promptId) {
    const wrap = document.createElement('section');
    wrap.className = 'notes';
    wrap.dataset.promptId = promptId;
    wrap.innerHTML = `
      <div class="notes-header">
        <h4 class="notes-title">Notes</h4>
        <button type="button" class="tool-btn add-note-btn" data-action="add-note">+ Add</button>
      </div>
      <ul class="notes-list" role="list"></ul>
    `;

    const listRoot = wrap.querySelector('.notes-list');
    renderNotesList(promptId, listRoot);

    wrap.addEventListener('click', e => {
      const target = e.target;
      const action = target.dataset.action;
      if (!action) return;

      if (action === 'add-note') {
        openModal({
          title: 'Add Note',
          placeholder: 'Write your note here… (Ctrl+Enter to save)',
          onConfirm(content) {
            const store = loadNotesStore();
            if (!Array.isArray(store[promptId])) store[promptId] = [];
            store[promptId].unshift({ id: 'n_' + Date.now(), content, createdAt: Date.now() });
            saveNotesStore(store);
            renderNotesList(promptId, listRoot);
            showToast('Note added');
          }
        });

      } else if (action === 'delete-note') {
        const noteId = target.closest('.note')?.dataset.noteId;
        if (!noteId) return;
        openConfirm({
          title: 'Delete Note',
          message: 'Remove this note permanently?',
          onConfirm() {
            const store = loadNotesStore();
            store[promptId] = (store[promptId] || []).filter(n => n.id !== noteId);
            saveNotesStore(store);
            renderNotesList(promptId, listRoot);
            showToast('Note removed');
          }
        });
      }
    });

    return wrap;
  }

  function renderNotesList(promptId, listRoot) {
    listRoot.innerHTML = '';
    const notes = getNotes(promptId);

    if (!notes.length) {
      const p = document.createElement('p');
      p.className = 'note-content';
      p.style.cssText = 'color:var(--text-muted); font-size:0.75rem; padding:0.2rem 0;';
      p.textContent = 'No notes yet.';
      listRoot.appendChild(p);
      return;
    }

    notes.forEach(note => {
      const li = document.createElement('li');
      li.className = 'note';
      li.dataset.noteId = note.id;

      const d = new Date(note.createdAt);
      const dateStr = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

      li.innerHTML = `
        <p class="note-content">${escapeHtml(note.content)}</p>
        <div class="note-meta">
          <time>${dateStr}</time>
          <button type="button" class="action-btn" data-action="delete-note" aria-label="Delete note">✕</button>
        </div>
      `;
      listRoot.appendChild(li);
    });
  }

  function escapeHtml(str) {
    return (str || '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
    );
  }

  /* ══════════════════════════════════════════════════════════
     IMPORT / EXPORT
  ══════════════════════════════════════════════════════════ */
  function setupImportExport() {
    const exportBtn = document.getElementById('export-btn');
    const importBtn = document.getElementById('import-btn');
    const gistSaveBtn = document.getElementById('gist-save-btn');
    const gistLoadBtn = document.getElementById('gist-load-btn');
    const fileInput = document.getElementById('import-file');
    const msgEl     = document.getElementById('import-export-messages');

    function showMsg(text) {
      msgEl.textContent = text;
      msgEl.hidden = false;
      setTimeout(() => { msgEl.hidden = true; }, 4000);
    }

    function buildExportPayload() {
      return {
        prompts: loadPrompts(),
        notes: loadNotesStore(),
        exportedAt: new Date().toISOString()
      };
    }

    function applyImportedData(imported) {
      if (!imported || !Array.isArray(imported.prompts)) {
        throw new Error('Import data is missing prompts.');
      }
      const existing = loadPrompts();
      const existingIds = new Set(existing.map(p => p.id));
      const normalized = imported.prompts
        .filter(p => p && typeof p.id === 'string')
        .map(p => hydrateLegacyPrompt(p));
      const toAdd = normalized.filter(p => !existingIds.has(p.id));
      savePrompts([...toAdd, ...existing]);
      if (imported.notes) {
        const currentNotes = loadNotesStore();
        saveNotesStore({ ...imported.notes, ...currentNotes });
      }
      render(loadPrompts());
      return toAdd.length;
    }

    function getErrorMessage(err, fallback) {
      if (!err) return fallback;
      if (typeof err === 'string') return err;
      if (err.message) return err.message;
      if (Array.isArray(err.errors) && err.errors[0]?.message) return err.errors[0].message;
      if (err.reason) return err.reason;
      return fallback;
    }

    if (exportBtn) exportBtn.addEventListener('click', () => {
      const data = buildExportPayload();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `prompt-library-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      showToast('Export downloaded');
    });

    if (importBtn) importBtn.addEventListener('click', () => fileInput.click());

    if (fileInput) fileInput.addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = event => {
        try {
          const imported = JSON.parse(event.target.result);
          const added = applyImportedData(imported);
          showMsg(`✓ Imported ${added} new prompt${added !== 1 ? 's' : ''}`);
          showToast(`Imported ${added} prompts`);
        } catch (err) {
          showMsg(`✗ ${getErrorMessage(err, 'Invalid import file')}`);
        }
        fileInput.value = '';
      };
      reader.readAsText(file);
    });

    if (gistSaveBtn) gistSaveBtn.addEventListener('click', async () => {
      const token = prompt('Paste GitHub token (scope: gist)');
      if (!token) return;
      const filename = getStoredGistFilename() || 'prompt-library.json';
      const content = JSON.stringify(buildExportPayload(), null, 2);

      try {
        const gistId = getStoredGistId();
        if (!gistId) {
          const g = await createGist(token.trim(), filename, content);
          storeGistId(g.id);
          storeGistFilename(filename);
          showMsg('✓ Saved to new Gist');
          showToast('Saved to Gist');
        } else {
          await updateGist(token.trim(), gistId, filename, content);
          showMsg('✓ Updated existing Gist');
          showToast('Gist updated');
        }
      } catch (err) {
        showMsg(`✗ ${getErrorMessage(err, 'Gist save failed')}`);
        showToast('Gist save failed');
      }
    });

    if (gistLoadBtn) gistLoadBtn.addEventListener('click', async () => {
      const storedId = getStoredGistId();
      const gistId = prompt('Enter Gist ID', storedId || '');
      if (!gistId) return;
      const token = prompt('Paste GitHub token if the Gist is private (optional)') || '';
      const filename = getStoredGistFilename() || 'prompt-library.json';

      try {
        const gist = await fetchGist(token.trim(), gistId.trim());
        const file = gist?.files?.[filename] || Object.values(gist?.files || {})[0];
        if (!file?.content) throw new Error('Gist file content not found.');
        const imported = JSON.parse(file.content);
        const added = applyImportedData(imported);
        storeGistId(gistId.trim());
        storeGistFilename(filename);
        showMsg(`✓ Imported ${added} new prompt${added !== 1 ? 's' : ''} from Gist`);
        showToast('Gist imported');
      } catch (err) {
        showMsg(`✗ ${getErrorMessage(err, 'Gist load failed')}`);
        showToast('Gist load failed');
      }
    });
  }

  /* Boot */
  document.addEventListener('DOMContentLoaded', init);

})();
