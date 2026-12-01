(() => {
  'use strict';
  // Core Words: a word shows only its part of speech until it is opened. Known choices are kept with the course.
  const data = window.ETHAN_CORE_WORDS || { themes: [], words: [] };
  const state = { known: new Set(), query: '', unchecked: false, open: new Set(), openWords: new Set(), busy: new Set(), ready: false };
  const list = document.getElementById('word-groups');
  const status = document.getElementById('words-status');
  let printSnapshot = null;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const markTarget = s => esc(s).replace('[[', '<strong>').replace(']]', '</strong>');
  const countWords = n => n + (n === 1 ? ' word' : ' words');
  const say = text => { status.textContent = text; };
  const matches = w => (!state.unchecked || !state.known.has(w.id)) &&
    (!state.query || [w.word, w.pos, w.definition, w.example.replace(/\[\[|\]\]/g, ''), w.synonyms, w.contrast, w.senses].join(' ').toLowerCase().includes(state.query));
  const wordsFor = theme => data.words.filter(w => (!theme || w.theme === theme) && matches(w));

  function entry(w) {
    const extra = [['Near-synonyms', w.synonyms], ['Contrast', w.contrast], ['Other meaning', w.senses]]
      .filter(x => x[1]).map(x => '<p><b>' + x[0] + ':</b> ' + esc(x[1]) + '</p>').join('');
    return '<details class="word-entry" data-word="' + esc(w.id) + '"' + (state.openWords.has(w.id) ? ' open' : '') + '><summary>' + esc(w.word) +
      ' <small>' + esc(w.pos) + '</small></summary><p>' + esc(w.definition) + '</p><p class="example">' + markTarget(w.example) + '</p>' + extra + '</details>';
  }

  function row(w) {
    const known = state.known.has(w.id);
    return '<li class="word-row' + (known ? ' is-known' : '') + '"><div class="word-body">' + entry(w) + '</div><label class="known"><input type="checkbox" data-known="' + esc(w.id) +
      '" aria-label="Known: ' + esc(w.word) + '"' + (known ? ' checked' : '') + (!state.ready || state.busy.has(w.id) ? ' disabled' : '') + '> Known</label></li>';
  }

  function render() {
    document.getElementById('words-count').textContent = countWords(data.words.length) + ' · ' + state.known.size + ' marked Known';
    list.innerHTML = data.themes.map(t => {
      const words = wordsFor(t.id);
      if (!words.length) return '';
      return '<details class="word-group" data-theme="' + esc(t.id) + '"' + (state.open.has(t.id) || state.query ? ' open' : '') + '><summary><span>' + esc(t.title) +
        '</span><small>' + countWords(words.length) + '</small></summary><div class="group-actions"><button type="button" data-copy="' + esc(t.id) +
        '">Copy unchecked</button><button type="button" data-download="' + esc(t.id) + '">Download .txt</button></div><ul>' + words.map(row).join('') + '</ul></details>';
    }).join('') || '<p class="empty">No words match this view.</p>';
  }

  const exportWords = theme => wordsFor(theme).filter(w => !state.known.has(w.id)).map(w => w.word).join('\n');

  async function copy(theme) {
    const text = exportWords(theme);
    if (!text) { say('No unchecked words in this view.'); return; }
    try {
      await navigator.clipboard.writeText(text);
      say('Copied ' + countWords(text.split('\n').length) + '.');
    } catch {
      const box = document.getElementById('copy-fallback');
      box.value = text; box.hidden = false; box.focus(); box.select();
      say('Select and copy the words below.');
    }
  }

  function download(theme) {
    const text = exportWords(theme);
    if (!text) { say('No unchecked words in this view.'); return; }
    const url = URL.createObjectURL(new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'Ethan-SAT-unchecked-words.txt'; a.click();
    URL.revokeObjectURL(url);
    say('Downloaded ' + countWords(text.split('\n').length) + '.');
  }

  async function call(payload) {
    const access = window.EthanPortalAccess;
    const endpoint = (window.ETHAN_PORTAL_CONFIG || {}).submissionEndpoint;
    await access.ensureFreshAccess();
    if (!endpoint) throw Error('Unavailable');
    const response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({}, payload, { accessToken: access.getToken() }))
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw Error('Not confirmed');
    return result;
  }

  async function toggle(id, known) {
    if (!state.ready || state.busy.has(id)) return;
    const before = state.known.has(id);
    if (known) state.known.add(id); else state.known.delete(id);
    state.busy.add(id); render(); say('Saving…');
    try {
      const result = await call({ action: 'saveVocabularyState', wordId: id, known, eventId: crypto.randomUUID() });
      if (result.wordId !== id || result.known !== known) throw Error('Not saved');
      say('Saved');
    } catch {
      if (before) state.known.add(id); else state.known.delete(id);
      say('We could not confirm that choice. Please try again.');
    } finally {
      state.busy.delete(id); render();
      const box = list.querySelector('[data-known="' + id + '"]');
      if (box && document.activeElement === document.body) box.focus({ preventScroll: true });
    }
  }

  document.getElementById('word-search').addEventListener('input', e => { state.query = e.target.value.trim().toLowerCase(); render(); });
  document.getElementById('only-unchecked').addEventListener('change', e => { state.unchecked = e.target.checked; render(); });
  list.addEventListener('toggle', e => {
    if (printSnapshot) return;
    const word = e.target.dataset.word;
    if (word) { if (e.target.open) state.openWords.add(word); else state.openWords.delete(word); return; }
    const theme = e.target.dataset.theme;
    // A search opens its topics for the moment; it does not change which topics were open before.
    if (!theme || state.query) return;
    if (e.target.open) state.open.add(theme); else state.open.delete(theme);
  }, true);
  list.addEventListener('change', e => { if (e.target.dataset.known) toggle(e.target.dataset.known, e.target.checked); });
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-copy')) copy(b.dataset.copy);
    if (b.hasAttribute('data-download')) download(b.dataset.download);
    if (b.id === 'print-words') window.print();
  });
  window.addEventListener('beforeprint', () => {
    if (printSnapshot) return;
    printSnapshot = [...document.querySelectorAll('.word-group, .word-entry')].map(node => ({ node, open: node.open }));
    printSnapshot.forEach(({ node }) => { node.open = true; });
  });
  window.addEventListener('afterprint', () => {
    if (!printSnapshot) return;
    const nodes = printSnapshot;
    nodes.forEach(({ node, open }) => { node.open = open; });
    // The browser reports these changes a moment later; they are not the reader's own.
    window.setTimeout(() => { if (printSnapshot === nodes) printSnapshot = null; }, 250);
  });

  render();
  (async () => {
    try {
      await window.EthanPortalAccess.ready;
      const result = await call({ action: 'getVocabularyState' });
      if (!Array.isArray(result.known)) throw Error('Unavailable');
      const ids = new Set(data.words.map(w => w.id));
      state.known = new Set(result.known.filter(id => ids.has(id)));
      state.ready = true; say(''); render();
    } catch {
      say('Your Known choices could not be opened. You can still read and search the words.');
    }
  })();
})();
