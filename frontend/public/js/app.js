/* CodeArena front-end: a tiny hash-routed SPA in vanilla JS (no build step). */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const app = $('#app');

  const state = {
    token: localStorage.getItem('ca_token') || '',
    user: JSON.parse(localStorage.getItem('ca_user') || 'null'),
    socket: null,
    wsServedBy: null,
    cleanups: [],
    monaco: null,
    routeSeq: 0,
    problems: null,
  };

  // ---------------------------------------------------------------- helpers
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hue = (str) => [...String(str)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;
  const colorOf = (id) => `hsl(${hue(id)} 55% 42%)`;
  const shortId = (id) => (id ? String(id).slice(0, 19) : '-');
  const instance = (id) => (id
    ? `<span class="instance"><span class="dot" style="background:${colorOf(id)}"></span>${esc(shortId(id))}</span>`
    : '<span class="muted">-</span>');
  const pad2 = (n) => String(n).padStart(2, '0');

  function timeAgo(date) {
    const s = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return new Date(date).toLocaleDateString();
  }

  // label, tag class, stamp text
  const VERDICTS = {
    AC: ['Accepted', 'pass', 'Accepted'],
    WA: ['Wrong answer', 'fail', 'Wrong'],
    TLE: ['Too slow', 'warn', 'Too slow'],
    MLE: ['Too much memory', 'warn', 'Over memory'],
    RE: ['Crashed', 'fail', 'Crashed'],
    CE: ['Compile error', 'fail', 'No compile'],
    SE: ['System error', 'fail', 'Error'],
    QUEUED: ['In queue', 'wait', 'In queue'],
    RUNNING: ['Marking', 'wait', 'Marking'],
  };
  const FINAL = ['AC', 'WA', 'TLE', 'MLE', 'RE', 'CE', 'SE'];
  const verdictOf = (s) => VERDICTS[s] || [s, 'wait', s];
  const tag = (s) => `<span class="tag ${verdictOf(s)[1]}" title="${esc(s)}">${esc(verdictOf(s)[0])}</span>`;
  const LANG_LABEL = { python: 'Python', cpp: 'C++17', javascript: 'JavaScript' };

  // The grader's handwritten comment under the stamp.
  function graderNote(s) {
    const failed = (s.results || []).find((r) => r.verdict !== 'AC');
    const at = failed ? ` on test ${failed.index + 1}` : '';
    switch (s.status) {
      case 'AC': return ['Well done!', 'Excellent work.', 'Clean solution!', 'Full marks!'][s.id % 4];
      case 'WA': return `Not quite${at}: check your output.`;
      case 'TLE': return `Too slow${at}: think of a faster algorithm.`;
      case 'MLE': return 'Uses too much memory.';
      case 'RE': return `Your program crashed${at}.`;
      case 'CE': return "Doesn't compile: read the compiler notes.";
      default: return 'Not your fault. Please submit again.';
    }
  }

  let toastTimer;
  function toast(msg, isError = false) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = `toast show${isError ? ' error' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 3600);
  }

  // Run on route change: remove socket listeners, timers... of the previous page.
  const onCleanup = (fn) => state.cleanups.push(fn);
  function runCleanups() {
    state.cleanups.splice(0).forEach((fn) => { try { fn(); } catch { /* ignore */ } });
  }

  // ---------------------------------------------------------------- event bus (socket events -> pages)
  const listeners = {};
  function on(event, fn) {
    (listeners[event] ||= new Set()).add(fn);
    onCleanup(() => listeners[event].delete(fn));
  }
  const emit = (event, data) => listeners[event]?.forEach((fn) => fn(data));

  // ---------------------------------------------------------------- API client
  function setServedBy(id) {
    const el = $('#served-by');
    el.innerHTML = instance(id);
    el.classList.remove('blink');
    void el.offsetWidth; // restart the animation
    el.classList.add('blink');
  }

  async function api(path, { method = 'GET', body } = {}) {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const servedBy = res.headers.get('X-Served-By');
    if (servedBy) setServedBy(servedBy);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && state.token && !path.startsWith('/auth/login')) logout(false);
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function loadProblems(force = false) {
    if (!state.problems || force) state.problems = (await api('/problems')).problems;
    return state.problems;
  }

  // ---------------------------------------------------------------- auth
  function setSession(token, user) {
    state.token = token;
    state.user = user;
    state.problems = null;
    localStorage.setItem('ca_token', token);
    localStorage.setItem('ca_user', JSON.stringify(user));
    renderUserBox();
    connectSocket();
  }

  function logout(redirect = true) {
    state.token = '';
    state.user = null;
    state.problems = null;
    localStorage.removeItem('ca_token');
    localStorage.removeItem('ca_user');
    renderUserBox();
    connectSocket();
    if (redirect) location.hash = '#/';
  }

  function renderUserBox() {
    const box = $('#user-box');
    if (state.user) {
      box.innerHTML = `<span class="row" style="gap:12px">
        <span class="candidate">Candidate <b>${esc(state.user.username)}</b>${state.user.role === 'admin' ? ' <span class="tag wait">admin</span>' : ''}</span>
        <button class="btn btn-sm" id="logout-btn" type="button">Log out</button></span>`;
      $('#logout-btn').onclick = () => logout();
    } else {
      box.innerHTML = '<a class="btn btn-sm btn-ink" href="#/login">Log in</a>';
    }
  }

  // ---------------------------------------------------------------- realtime (Socket.IO)
  function connectSocket() {
    if (state.socket) state.socket.disconnect();
    const ws = $('#ws-status');
    if (typeof io === 'undefined') {
      ws.innerHTML = '<span class="off">unavailable</span>';
      return;
    }
    // WebSocket only: no long-polling, so no sticky sessions are needed behind the load balancer.
    const socket = io({ transports: ['websocket'], auth: { token: state.token } });
    state.socket = socket;
    socket.on('hello', ({ servedBy }) => {
      state.wsServedBy = servedBy;
      ws.innerHTML = instance(servedBy);
      emit('ws', servedBy);
    });
    socket.on('disconnect', () => { ws.innerHTML = '<span class="off">reconnecting...</span>'; });
    socket.on('submission:update', (ev) => emit('submission:update', ev));
    socket.on('submission:feed', (ev) => emit('feed', ev));
    socket.on('leaderboard:update', (ev) => emit('leaderboard', ev));
  }

  // ---------------------------------------------------------------- tiny markdown renderer for statements
  function inline(text) {
    return esc(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }
  function renderMarkdown(md) {
    return md.split(/\n{2,}/).map((block) => {
      if (block.startsWith('### ')) {
        const [head, ...rest] = block.split('\n');
        return `<h4>${inline(head.slice(4))}</h4>${rest.length ? `<p>${inline(rest.join(' '))}</p>` : ''}`;
      }
      return `<p>${inline(block.replace(/\n/g, ' '))}</p>`;
    }).join('');
  }

  // ---------------------------------------------------------------- code editor (Monaco from CDN, textarea fallback)
  const MONACO_BASE = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min';
  function loadMonaco() {
    if (state.monaco) return state.monaco;
    state.monaco = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 8000);
      const done = (m) => { clearTimeout(timer); resolve(m); };
      window.MonacoEnvironment = {
        getWorkerUrl: () => `data:text/javascript;charset=utf-8,${encodeURIComponent(
          `self.MonacoEnvironment={baseUrl:'${MONACO_BASE}/'};importScripts('${MONACO_BASE}/vs/base/worker/workerMain.js');`,
        )}`,
      };
      const s = document.createElement('script');
      s.src = `${MONACO_BASE}/vs/loader.js`;
      s.onload = () => {
        window.require.config({ paths: { vs: `${MONACO_BASE}/vs` } });
        window.require(['vs/editor/editor.main'], () => {
          // "Paper" theme: ink on ivory, red pen for keywords.
          window.monaco.editor.defineTheme('paper', {
            base: 'vs',
            inherit: true,
            rules: [
              { token: 'comment', foreground: '8a8370', fontStyle: 'italic' },
              { token: 'keyword', foreground: 'b83a28' },
              { token: 'string', foreground: '2c6a3d' },
              { token: 'number', foreground: '1d4f91' },
              { token: 'type', foreground: '7a4a12' },
            ],
            colors: {
              'editor.background': '#fbf8f0',
              'editor.foreground': '#1c1b18',
              'editor.lineHighlightBackground': '#f3eddf',
              'editorLineNumber.foreground': '#bdb39b',
              'editorLineNumber.activeForeground': '#1c1b18',
              'editor.selectionBackground': '#f7e48aaa',
              'editorCursor.foreground': '#b83a28',
              'editorIndentGuide.background1': '#e9e2d2',
              'editorWidget.background': '#fbf8f0',
            },
          });
          done(window.monaco);
        }, () => done(null));
      };
      s.onerror = () => done(null);
      document.head.appendChild(s);
    });
    return state.monaco;
  }

  const MONACO_LANG = { python: 'python', cpp: 'cpp', javascript: 'javascript' };

  async function createEditor(container, language, value, onSubmit) {
    const monaco = await loadMonaco();
    if (monaco && container.isConnected) {
      const editor = monaco.editor.create(container, {
        value, language: MONACO_LANG[language], theme: 'paper', fontSize: 13.5, lineHeight: 22,
        fontFamily: 'IBM Plex Mono, Consolas, monospace', minimap: { enabled: false },
        automaticLayout: true, scrollBeyondLastLine: false, tabSize: 4, padding: { top: 12 },
        renderLineHighlight: 'line', overviewRulerBorder: false,
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, onSubmit);
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, () => openPalette());
      onCleanup(() => editor.dispose());
      return {
        getValue: () => editor.getValue(),
        setValue: (v) => editor.setValue(v),
        setLanguage: (l) => monaco.editor.setModelLanguage(editor.getModel(), MONACO_LANG[l]),
        onChange: (fn) => editor.onDidChangeModelContent(fn),
        focus: () => editor.focus(),
      };
    }
    // Offline fallback: plain textarea with Tab support.
    container.innerHTML = '<textarea spellcheck="false" aria-label="Code editor"></textarea>';
    const ta = container.querySelector('textarea');
    ta.value = value;
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSubmit(); return; }
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const { selectionStart: s, selectionEnd: end } = ta;
      ta.value = `${ta.value.slice(0, s)}    ${ta.value.slice(end)}`;
      ta.selectionStart = ta.selectionEnd = s + 4;
    });
    return {
      getValue: () => ta.value,
      setValue: (v) => { ta.value = v; },
      setLanguage: () => {},
      onChange: (fn) => ta.addEventListener('input', fn),
      focus: () => ta.focus(),
    };
  }

  const STARTER = {
    python: `import sys

def main():
    data = sys.stdin.read().split()
    # TODO: solve the problem and print the answer
    print(data)

main()
`,
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    // TODO: read the input with cin and print the answer with cout
    return 0;
}
`,
    javascript: `// Read the whole input from stdin
const input = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/);

// TODO: solve the problem and print the answer
console.log(input);
`,
  };

  // "Sandbox lab": malicious / broken programs that show how Docker isolates user code.
  const SANDBOX_DEMOS = {
    inspect: {
      label: 'Look inside the sandbox',
      code: `import os, socket

def read(path):
    try:
        return open(path).read().strip()
    except Exception as e:
        return f"n/a ({e.__class__.__name__})"

print("hostname       :", socket.gethostname())
print("uid / gid      :", os.getuid(), os.getgid())
print("pid of me      :", os.getpid())
print("memory.max     :", read("/sys/fs/cgroup/memory.max"))
print("pids.max       :", read("/sys/fs/cgroup/pids.max"))
print("cpu.max        :", read("/sys/fs/cgroup/cpu.max"))
print("net interfaces :", os.listdir("/sys/class/net"))
print("processes      :", [p for p in os.listdir("/proc") if p.isdigit()])
`,
    },
    tle: { label: 'Infinite loop (time limit)', code: 'while True:\n    pass\n' },
    mle: { label: 'Memory bomb (cgroup memory)', code: "data = []\nwhile True:\n    data.append(' ' * 10_000_000)\n" },
    fork: { label: 'Fork bomb (pids limit)', code: 'import os\nwhile True:\n    os.fork()\n' },
    net: {
      label: 'Reach the Internet (no network)',
      code: `import os, socket

print("network interfaces:", os.listdir("/sys/class/net"))  # only "lo"
# Try to reach Cloudflare DNS directly by IP (no DNS lookup needed)
s = socket.create_connection(("1.1.1.1", 80), timeout=3)
print("connected?!", s)
`,
    },
    fs: {
      label: 'Edit system files (read-only)',
      code: "with open('/etc/passwd', 'a') as f:\n    f.write('hacker::0:0::/root:/bin/sh\\n')\nprint('pwned')\n",
    },
  };

  const isTyping = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.closest?.('.monaco-editor'));

  // ---------------------------------------------------------------- pages
  async function problemsPage() {
    const filter = sessionStorage.getItem('ca_filter') || 'All';
    app.innerHTML = `
      <section class="intro">
        <div>
          <div class="eyebrow">Practice examination &middot; marked in Docker sandboxes</div>
          <h1>Write code. Hand it in.<br><em>Get it marked</em> in seconds.</h1>
          <p class="lede">Every answer is run in its own sealed container: no network, a read-only disk and strict
            limits on time, memory and processes. Then it is compared with hidden tests and stamped.</p>
        </div>
        <aside class="instructions">
          <h3>Instructions to candidates</h3>
          <ol>
            <li>Choose a problem from the contents below.</li>
            <li>Write your answer in Python, C++ or JavaScript.</li>
            <li>Press <kbd>Ctrl</kbd> + <kbd>Enter</kbd> to hand it in and watch it being marked live.</li>
          </ol>
        </aside>
      </section>
      <section class="sheet">
        <div class="toc-head">
          <h2>Contents</h2>
          <span class="muted small" id="toc-count"></span>
          <span class="spacer"></span>
          <div class="chips" role="group" aria-label="Filter by difficulty">
            ${['All', 'Easy', 'Medium', 'Hard'].map((d) => `<button class="chip" type="button" data-filter="${d}" aria-pressed="${d === filter}">${d}</button>`).join('')}
          </div>
        </div>
        <ul class="toc" id="toc"><li class="empty muted">Loading...</li></ul>
      </section>`;

    const problems = await loadProblems(true);
    const render = (f) => {
      const list = problems.filter((p) => f === 'All' || p.difficulty === f);
      const solved = problems.filter((p) => p.solved).length;
      $('#toc-count').textContent = state.user ? `${solved} of ${problems.length} solved` : `${problems.length} problems`;
      $('#toc').innerHTML = list.map((p) => `
        <li><a href="#/problems/${esc(p.slug)}">
          <span class="toc-no">No. ${pad2(p.id)}</span>
          <span class="toc-title">${esc(p.title)}</span>
          <span class="toc-leader"></span>
          <span class="diff diff-${esc(p.difficulty)}">${esc(p.difficulty)}</span>
          <span class="toc-rate" title="Acceptance rate">${p.attempts ? `${Math.round((100 * p.accepted) / p.attempts)}% pass` : 'no tries'}</span>
          <span class="toc-tick" title="${p.solved ? 'Solved' : ''}">${p.solved ? '&#10003;' : ''}</span>
        </a></li>`).join('') || '<li class="empty"><span class="hand">Nothing here.</span></li>';
    };
    render(filter);
    app.querySelectorAll('[data-filter]').forEach((b) => {
      b.onclick = () => {
        sessionStorage.setItem('ca_filter', b.dataset.filter);
        app.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        render(b.dataset.filter);
      };
    });
  }

  async function problemPage(slug) {
    app.innerHTML = '<div class="empty muted">Loading problem...</div>';
    const { problem: p } = await api(`/problems/${encodeURIComponent(slug)}`);
    loadProblems().catch(() => {}); // for the "Next problem" button after an accepted answer
    const savedLang = localStorage.getItem('ca_lang') || 'python';
    const draftKey = (lang) => `ca_draft_${p.slug}_${lang}`;
    const draftOf = (lang) => localStorage.getItem(draftKey(lang)) || STARTER[lang];

    app.innerHTML = `
      <div class="problem-layout">
        <article class="sheet margin">
          <div class="eyebrow">No. ${pad2(p.id)} &middot; <span class="diff diff-${esc(p.difficulty)}">${esc(p.difficulty)}</span></div>
          <h1>${esc(p.title)}</h1>
          <div class="problem-meta">
            <span>Time limit ${p.time_limit_ms / 1000} s</span>
            <span>Memory ${p.memory_limit_mb} MB</span>
            <span>${p.testCount} tests (${p.samples.length} shown)</span>
          </div>
          <div class="statement">${renderMarkdown(p.statement)}</div>
          ${p.samples.map((s, i) => `
            <div class="example">
              <div class="example-title">Example ${i + 1}</div>
              <div class="io">
                <div><div class="io-label">Input <button class="copy" type="button" data-copy="${esc(s.input)}">copy</button></div><pre>${esc(s.input)}</pre></div>
                <div><div class="io-label">Output</div><pre>${esc(s.expected_output)}</pre></div>
              </div>
            </div>`).join('')}
        </article>

        <div class="answer">
          <section class="sheet">
            <div class="answer-bar">
              <div class="segmented" role="group" aria-label="Language">
                ${Object.entries(LANG_LABEL).map(([v, l]) => `<button type="button" data-lang="${v}" aria-pressed="${v === savedLang}">${l}</button>`).join('')}
              </div>
              <span class="spacer"></span>
              <select id="demo" aria-label="Sandbox lab demos">
                <option value="">Sandbox lab...</option>
                ${Object.entries(SANDBOX_DEMOS).map(([k, d]) => `<option value="${k}">${esc(d.label)}</option>`).join('')}
              </select>
            </div>
            <div id="editor"></div>
            <div class="answer-foot">
              <button class="link-btn small" id="reset" type="button">Reset to template</button>
              <span class="muted small" id="draft-state">Draft saved on this device</span>
              <span class="spacer"></span>
              <button class="btn btn-ink" id="submit" type="button">Hand in <kbd>Ctrl &#8629;</kbd></button>
            </div>
          </section>
          <section class="sheet" id="verdict" hidden></section>
        </div>
      </div>`;

    app.querySelectorAll('[data-copy]').forEach((b) => {
      b.onclick = async () => {
        try {
          await navigator.clipboard.writeText(b.dataset.copy);
          b.textContent = 'copied';
          setTimeout(() => { b.textContent = 'copy'; }, 1200);
        } catch { toast('Copy failed: select the text manually.', true); }
      };
    });

    let lang = savedLang;
    let currentId = null;
    let busy = false;
    const verdictBox = $('#verdict');

    async function submit() {
      if (busy) return;
      if (!state.user) {
        toast('Please log in to hand in your answer.', true);
        location.hash = '#/login';
        return;
      }
      busy = true;
      $('#submit').disabled = true;
      try {
        const { submission } = await api('/submissions', {
          method: 'POST',
          body: { problemSlug: p.slug, language: lang, code: editor.getValue() },
        });
        currentId = submission.id;
        renderPending(verdictBox, submission.id, 'QUEUED');
        verdictBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        watchSubmission(submission.id, (final) => {
          renderResult(verdictBox, final, { nextAfter: p.id });
          if (final.status === 'AC') state.problems = null;
        });
      } catch (err) {
        toast(err.message, true);
      } finally {
        busy = false;
        const btn = $('#submit');
        if (btn) btn.disabled = false;
      }
    }

    const editorEl = $('#editor');
    const editor = await createEditor(editorEl, lang, draftOf(lang), submit);
    if (!editorEl.isConnected) return; // user left the page while Monaco was loading
    editor.onChange(() => localStorage.setItem(draftKey(lang), editor.getValue()));

    const setLang = (l) => {
      lang = l;
      localStorage.setItem('ca_lang', l);
      app.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === l)));
      editor.setLanguage(l);
    };
    app.querySelectorAll('[data-lang]').forEach((b) => {
      b.onclick = () => { setLang(b.dataset.lang); editor.setValue(draftOf(b.dataset.lang)); editor.focus(); };
    });
    $('#reset').onclick = () => {
      editor.setValue(STARTER[lang]);
      localStorage.removeItem(draftKey(lang));
      editor.focus();
    };
    $('#demo').onchange = (e) => {
      const demo = SANDBOX_DEMOS[e.target.value];
      if (!demo) return;
      setLang('python');
      editor.setValue(demo.code);
      e.target.value = '';
      toast(`"${demo.label}" loaded. Hand it in to see how the sandbox reacts.`);
    };
    $('#submit').onclick = submit;

    on('submission:update', (ev) => {
      if (ev.id === currentId && !FINAL.includes(ev.status)) renderPending(verdictBox, ev.id, ev.status, ev.judgedBy);
    });
  }

  // Wait for the final verdict: pushed via WebSocket, with HTTP polling as a safety net.
  function watchSubmission(id, onFinal) {
    let finished = false;
    const finish = async () => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      const { submission } = await api(`/submissions/${id}`);
      onFinal(submission);
    };
    on('submission:update', (ev) => { if (ev.id === id && FINAL.includes(ev.status)) finish(); });
    const timer = setInterval(async () => {
      try {
        const { submission } = await api(`/submissions/${id}`);
        if (FINAL.includes(submission.status)) finish();
      } catch { /* keep trying */ }
    }, 3000);
    onCleanup(() => clearInterval(timer));
  }

  function renderPending(box, id, status, judgedBy) {
    box.hidden = false;
    box.innerHTML = `
      <div class="verdict">
        <span class="stamp wait">${status === 'QUEUED' ? 'In queue' : 'Marking'}</span>
        <div class="verdict-body">
          <div style="font:600 18px var(--serif)">${status === 'QUEUED' ? 'Waiting for a free examiner...' : 'Running your code against the tests...'}</div>
          <div class="sub">Submission <a href="#/submissions/${id}">#${id}</a>${judgedBy ? ` &middot; examiner ${instance(judgedBy)}` : ' &middot; queued in RabbitMQ'}</div>
        </div>
        <span></span>
      </div>
      <div class="pencil"><div></div></div>`;
  }

  function testsTable(s) {
    if (s.status === 'CE') return `<div class="tests"><div class="io-label">Compiler notes</div><pre>${esc(s.compile_output)}</pre></div>`;
    if (!s.results || !s.results.length) return '';
    return `
      <div class="tests scroll-x"><table>
        <thead><tr><th>Test</th><th>Result</th><th>Time</th><th>Details</th></tr></thead>
        <tbody>${s.results.map((r) => `
          <tr>
            <td class="num">${pad2(r.index + 1)}${r.sample ? ' <span class="muted">sample</span>' : ''}</td>
            <td>${tag(r.verdict)}</td>
            <td class="num">${r.timeMs ?? '-'} ms</td>
            <td>${r.sample || r.stderr ? `
              <details><summary>${r.sample ? 'compare output' : 'error output'}</summary>
                ${r.sample ? `<div class="test-io">
                  <div><div class="io-label">Input</div><pre>${esc(r.input)}</pre></div>
                  <div><div class="io-label">Expected</div><pre>${esc(r.expected)}</pre></div>
                  <div><div class="io-label">Yours</div><pre>${esc(r.actual)}</pre></div>
                </div>` : ''}
                ${r.stderr ? `<div class="io-label" style="margin-top:8px">stderr</div><pre>${esc(r.stderr)}</pre>` : ''}
              </details>` : '<span class="muted small">hidden test</span>'}
            </td>
          </tr>`).join('')}
        </tbody>
      </table></div>`;
  }

  function renderResult(box, s, { nextAfter } = {}) {
    box.hidden = false;
    const [, cls, stampText] = verdictOf(s.status);
    const next = nextAfter && s.status === 'AC' ? (state.problems || []).find((p) => p.id > nextAfter) : null;
    box.innerHTML = `
      <div class="verdict">
        <span class="stamp ${cls === 'pass' ? 'pass' : cls === 'warn' ? 'warn' : ''}">${esc(stampText)}</span>
        <div class="verdict-body">
          <div class="note">${esc(graderNote(s))}</div>
          <div class="sub">${esc(LANG_LABEL[s.language] || s.language)} &middot; slowest test ${s.time_ms ?? 0} ms &middot; examiner ${instance(s.judged_by)}</div>
        </div>
        <span class="mark" title="Tests passed">${s.passed ?? 0}/${s.total ?? 0}</span>
      </div>
      ${testsTable(s)}
      ${next ? `<div class="row" style="margin-top:16px"><span class="spacer"></span><a class="btn" href="#/problems/${esc(next.slug)}">Next: ${esc(next.title)} &rarr;</a></div>` : ''}`;
  }

  async function submissionsPage() {
    const mine = new URLSearchParams(location.hash.split('?')[1] || '').get('mine') === '1';
    app.innerHTML = `
      <section class="sheet">
        <div class="sheet-title">
          <h2>Register of submissions</h2>
          <span class="muted small">updates live</span>
          <span class="spacer"></span>
          ${state.user ? `<div class="chips">
            <a class="chip" href="#/submissions" aria-pressed="${!mine}" style="text-decoration:none">Everyone</a>
            <a class="chip" href="#/submissions?mine=1" aria-pressed="${mine}" style="text-decoration:none">Only mine</a></div>` : ''}
        </div>
        <div class="scroll-x"><table>
          <thead><tr><th>#</th><th>When</th><th>Candidate</th><th>Problem</th><th>Lang</th><th>Result</th><th>Time</th><th>Enqueued by</th><th>Examiner</th></tr></thead>
          <tbody id="subs"><tr><td colspan="9" class="empty muted">Loading...</td></tr></tbody>
        </table></div>
      </section>`;

    const rowHtml = (s) => `
      <td class="num"><a href="#/submissions/${s.id}">${s.id}</a></td>
      <td class="muted small">${s.created_at ? timeAgo(s.created_at) : 'now'}</td>
      <td>${esc(s.username)}</td>
      <td><a href="#/problems/${esc(s.problem_slug)}">${esc(s.problem_title)}</a></td>
      <td class="small">${esc(LANG_LABEL[s.language] || s.language)}</td>
      <td>${tag(s.status)}${s.total ? ` <span class="num muted">${s.passed}/${s.total}</span>` : ''}</td>
      <td class="num">${s.time_ms != null ? `${s.time_ms} ms` : '-'}</td>
      <td>${instance(s.served_by)}</td>
      <td>${instance(s.judged_by)}</td>`;

    const { submissions } = await api(`/submissions?limit=50${mine ? '&mine=1' : ''}`);
    const tbody = $('#subs');
    tbody.innerHTML = submissions.length
      ? submissions.map((s) => `<tr id="sub-${s.id}">${rowHtml(s)}</tr>`).join('')
      : '<tr><td colspan="9" class="empty"><span class="hand">No submissions yet.</span><span class="muted small">Pick a problem and hand in your first answer.</span></td></tr>';
    const cache = new Map(submissions.map((s) => [s.id, s]));

    on('feed', (ev) => {
      if (mine && ev.username !== state.user?.username) return;
      const prev = cache.get(ev.id) || {};
      const s = {
        ...prev,
        id: ev.id,
        username: ev.username,
        problem_slug: ev.problemSlug,
        problem_title: ev.problemTitle,
        language: ev.language,
        status: ev.status,
        passed: ev.passed ?? prev.passed,
        total: ev.total ?? prev.total,
        time_ms: ev.timeMs ?? prev.time_ms,
        served_by: ev.servedBy || prev.served_by,
        judged_by: ev.judgedBy || prev.judged_by,
        created_at: prev.created_at || new Date().toISOString(),
      };
      cache.set(ev.id, s);
      let row = document.getElementById(`sub-${ev.id}`);
      if (!row) {
        $('.empty', tbody)?.parentElement.remove();
        row = document.createElement('tr');
        row.id = `sub-${ev.id}`;
        row.className = 'fresh';
        tbody.prepend(row);
        while (tbody.children.length > 100) tbody.lastElementChild.remove();
      }
      row.innerHTML = rowHtml(s);
    });
  }

  async function submissionPage(id) {
    app.innerHTML = '<div class="empty muted">Loading submission...</div>';
    const render = (s) => {
      app.innerHTML = `
        <div class="eyebrow">Submission #${s.id}</div>
        <h1 style="margin-bottom:6px"><a href="#/problems/${esc(s.problem_slug)}" style="color:inherit;text-decoration:none">${esc(s.problem_title)}</a></h1>
        <p class="muted" style="margin-bottom:22px">by <b>${esc(s.username)}</b> &middot; ${esc(LANG_LABEL[s.language] || s.language)} &middot; ${timeAgo(s.created_at)}
          &middot; enqueued by ${instance(s.served_by)} &middot; marked by ${instance(s.judged_by)}</p>
        <div class="grid grid-2" style="align-items:start">
          <section class="sheet" id="result-box"></section>
          <section class="sheet">
            <div class="sheet-title"><h2>Answer</h2></div>
            ${s.code != null ? `<pre style="max-height:none">${esc(s.code)}</pre>` : '<p class="muted">Only the candidate and the examiners can read this answer.</p>'}
          </section>
        </div>`;
      const box = $('#result-box');
      if (FINAL.includes(s.status)) {
        if (s.results !== undefined) renderResult(box, s);
        else box.innerHTML = `<div class="row">${tag(s.status)} <span class="num muted">${s.passed ?? 0}/${s.total ?? 0} tests</span></div>`;
      } else {
        renderPending(box, s.id, s.status, s.judged_by);
        watchSubmission(s.id, render);
      }
    };
    const { submission } = await api(`/submissions/${Number(id)}`);
    render(submission);
  }

  async function leaderboardPage() {
    app.innerHTML = `
      <section class="sheet margin" style="max-width:900px;margin:0 auto">
        <div class="eyebrow">Leaderboard</div>
        <h1>Honour roll</h1>
        <p class="muted">Ranked by problems solved. Kept in a Redis sorted set and updated the moment an answer is accepted.</p>
        <ol class="honor" id="lb"><li class="empty muted">Loading...</li></ol>
      </section>`;
    const load = async () => {
      const [{ leaderboard }, problems] = await Promise.all([api('/leaderboard'), loadProblems()]);
      const total = problems.length;
      $('#lb').innerHTML = leaderboard.length ? leaderboard.map((r) => `
        <li>
          <span class="rank">${r.rank}</span>
          <span class="name">${esc(r.username)}${r.username === state.user?.username ? ' <span class="hand" style="font-size:22px">&larr; you</span>' : ''}</span>
          <span class="ticks" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<span class="${i < r.solved ? 'on' : ''}"></span>`).join('')}</span>
          <span class="solved">${r.solved}/${total}</span>
        </li>`).join('') : '<li class="empty"><span class="hand">The roll is empty.</span><span class="muted small">Solve a problem to be the first name here.</span></li>';
    };
    await load();
    on('leaderboard', (ev) => {
      load();
      toast(`${ev.username} just solved a new problem!`);
    });
  }

  async function systemPage() {
    const isAdmin = state.user?.role === 'admin';
    app.innerHTML = `
      <div class="eyebrow">System</div>
      <h1>Lab report</h1>
      <p class="muted" style="max-width:760px;margin-bottom:22px">A live look at the containers: requests spread over the API replicas, jobs waiting in RabbitMQ and the pool of judge workers marking them.</p>
      <div class="grid grid-4">
        <div class="sheet figure"><div class="label">Fig. 1 &middot; Queue depth</div><div class="value" id="k-queue">-</div><div class="caption">jobs waiting in RabbitMQ</div></div>
        <div class="sheet figure"><div class="label">Fig. 2 &middot; Examiners</div><div class="value" id="k-workers">-</div><div class="caption">judge workers connected</div></div>
        <div class="sheet figure"><div class="label">Fig. 3 &middot; Marking now</div><div class="value" id="k-running">-</div><div class="caption">sandbox containers running</div></div>
        <div class="sheet figure"><div class="label">Fig. 4 &middot; Throughput</div><div class="value" id="k-rate">-</div><div class="caption" id="k-auto">answers marked in the last 60 s</div></div>
      </div>
      <div class="grid grid-2" style="margin-top:18px">
        <section class="sheet">
          <div class="sheet-title"><h2>Load balancing</h2></div>
          <p class="small muted">Which API replica answered each request from this page (one every second, through the Nginx gateway).
            Your live connection is held by <span id="ws-holder">${instance(state.wsServedBy)}</span>.</p>
          <div class="bars" id="served-bars"></div>
        </section>
        <section class="sheet">
          <div class="sheet-title"><h2>Examiners</h2><span class="muted small">jobs in the last 5 minutes</span></div>
          <p class="small muted">RabbitMQ hands each job to the next free worker. Scale the workers and new names appear here.</p>
          <div class="bars" id="judge-bars"><span class="muted small">No answers marked yet.</span></div>
        </section>
      </div>
      <div class="grid grid-2" style="margin-top:18px">
        <section class="sheet">
          <div class="sheet-title"><h2>Queue over time</h2><span class="spacer"></span>
            <span class="legend"><span><i style="background:#1c1b18"></i>queue</span><span><i style="background:#1d4f91"></i>marking</span><span><i style="background:#b83a28"></i>examiners</span></span>
          </div>
          <div class="graph"><canvas id="chart" width="600" height="190"></canvas></div>
        </section>
        <section class="sheet">
          <div class="sheet-title"><h2>Event log</h2><span class="spacer"></span>
            ${isAdmin ? `<input id="burst-count" type="number" min="1" max="300" value="60" aria-label="Number of submissions"
                style="width:80px;padding:6px 8px;border:1.5px solid var(--rule-2);background:var(--sheet);border-radius:3px">
              <button class="btn btn-sm btn-ink" id="burst" type="button">Send burst</button>` : '<span class="small muted">log in as admin to send load</span>'}
          </div>
          <div class="feed" id="feed"><span class="muted">Waiting for events...</span></div>
        </section>
      </div>`;

    const servedCounts = new Map();
    const history = [];
    const barsHtml = (entries, total) => entries.map(([id, n]) => `
      <div class="bar-row">
        ${instance(id)}
        <div class="bar-track"><div class="bar-fill" style="width:${total ? (100 * n) / total : 0}%"></div></div>
        <span class="muted">${n}</span>
      </div>`).join('');

    function drawChart() {
      const canvas = $('#chart');
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);
      const max = Math.max(5, ...history.flatMap((p) => [p.queue, p.running, p.workers]));
      ctx.fillStyle = '#8a8370';
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.fillText(String(max), 6, 14);
      ctx.fillText('0', 6, h - 6);
      const series = [['queue', '#1c1b18', 2.2], ['running', '#1d4f91', 1.6], ['workers', '#b83a28', 1.6]];
      for (const [key, color, width] of series) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        history.forEach((p, i) => {
          const x = 30 + ((w - 36) * i) / 119;
          const y = 10 + (h - 22) * (1 - p[key] / max);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
    }

    async function poll() {
      try {
        const s = await api('/system/stats');
        servedCounts.set(s.servedBy, (servedCounts.get(s.servedBy) || 0) + 1);
        const totalServed = [...servedCounts.values()].reduce((a, b) => a + b, 0);
        $('#served-bars').innerHTML = barsHtml([...servedCounts.entries()].sort(), totalServed);

        $('#k-queue').textContent = s.queue.messages;
        $('#k-workers').textContent = s.queue.consumers;
        $('#k-running').textContent = s.submissions.running;
        $('#k-rate').textContent = s.submissions.judged_last_minute;
        if (s.autoscaler && Date.now() - s.autoscaler.updatedAt < 20000) {
          $('#k-auto').textContent = `autoscaler: ${s.autoscaler.current} -> ${s.autoscaler.desired} workers`;
        }

        const judges = s.judgesLast5Min.map((j) => [j.judged_by, j.n]);
        const totalJudged = judges.reduce((a, [, n]) => a + n, 0);
        if (judges.length) $('#judge-bars').innerHTML = barsHtml(judges, totalJudged);

        history.push({ queue: s.queue.messages, running: s.submissions.running, workers: s.queue.consumers });
        if (history.length > 120) history.shift();
        drawChart();
      } catch { /* the gateway may be restarting, keep polling */ }
    }
    await poll();
    const timer = setInterval(poll, 1000);
    onCleanup(() => clearInterval(timer));

    on('ws', (id) => { const el = $('#ws-holder'); if (el) el.innerHTML = instance(id); });

    const feed = $('#feed');
    let feedStarted = false;
    on('feed', (ev) => {
      if (!feedStarted) { feed.innerHTML = ''; feedStarted = true; }
      const line = document.createElement('div');
      const who = ev.status === 'QUEUED' ? `enqueued by ${instance(ev.servedBy)}` : `examiner ${instance(ev.judgedBy)}`;
      line.innerHTML = `<span class="muted">${new Date().toLocaleTimeString()}</span> #${ev.id} ${esc(ev.username)} ${esc(ev.problemSlug)}
        ${tag(ev.status)} ${who}${ev.judgeMs ? ` <span class="muted">${ev.judgeMs} ms</span>` : ''}`;
      feed.prepend(line);
      while (feed.children.length > 80) feed.lastElementChild.remove();
    });

    if (isAdmin) {
      $('#burst').onclick = async () => {
        const count = Number($('#burst-count').value) || 60;
        $('#burst').disabled = true;
        try {
          const r = await api('/system/burst', { method: 'POST', body: { count } });
          toast(`Enqueued ${r.created} answers (#${r.firstId} to #${r.lastId}). Watch the queue.`);
        } catch (err) {
          toast(err.message, true);
        } finally {
          $('#burst').disabled = false;
        }
      };
    }
  }

  function loginPage() {
    app.innerHTML = `
      <div class="signin">
        <form class="sheet margin" id="login-form">
          <div class="eyebrow">Candidate sign-in</div>
          <h1>Welcome back</h1>
          <p class="muted" style="margin-bottom:24px">Sign in to hand in answers and appear on the honour roll.</p>
          <div class="field"><label for="li-user">Username or e-mail</label><input id="li-user" name="username" required autocomplete="username"></div>
          <div class="field"><label for="li-pass">Password</label><input id="li-pass" name="password" type="password" required autocomplete="current-password"></div>
          <div class="row">
            <button class="btn btn-ink" type="submit">Sign in</button>
            <span class="spacer"></span>
            <a href="#/forgot" class="small">Forgot your password?</a>
          </div>
          <div style="margin-top:28px">
            <div class="io-label" style="margin-bottom:6px">Demo accounts (click to fill)</div>
            <table class="key">
              <tr><td>admin</td><td>Admin@123</td><td><button type="button" class="link-btn" data-fill="admin|Admin@123">use</button></td></tr>
              <tr><td>alice</td><td>Student@123</td><td><button type="button" class="link-btn" data-fill="alice|Student@123">use</button></td></tr>
              <tr><td>bob</td><td>Student@123</td><td><button type="button" class="link-btn" data-fill="bob|Student@123">use</button></td></tr>
            </table>
          </div>
        </form>
        <form class="sheet" id="register-form">
          <div class="eyebrow">New candidate</div>
          <h1>Register</h1>
          <p class="muted" style="margin-bottom:24px">It takes ten seconds. A welcome note lands in your inbox.</p>
          <div class="field"><label for="rg-user">Username</label><input id="rg-user" name="username" required pattern="[A-Za-z0-9_]{3,32}" autocomplete="username">
            <div class="hint">3 to 32 letters, digits or _</div></div>
          <div class="field"><label for="rg-email">E-mail</label><input id="rg-email" name="email" type="email" required autocomplete="email">
            <div class="hint">for your welcome note and password resets</div></div>
          <div class="field"><label for="rg-pass">Password</label><input id="rg-pass" name="password" type="password" required minlength="6" autocomplete="new-password">
            <div class="hint">at least 6 characters</div></div>
          <button class="btn" type="submit">Create account</button>
        </form>
      </div>`;

    const submitForm = (formId, path) => {
      $(formId).onsubmit = async (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.target));
        try {
          const { token, user } = await api(path, { method: 'POST', body: data });
          setSession(token, user);
          toast(`Welcome, ${user.username}! Good luck.`);
          location.hash = '#/';
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
    submitForm('#login-form', '/auth/login');
    submitForm('#register-form', '/auth/register');
    app.querySelectorAll('[data-fill]').forEach((b) => {
      b.onclick = () => {
        const [u, pw] = b.dataset.fill.split('|');
        $('#li-user').value = u;
        $('#li-pass').value = pw;
        $('#login-form button[type=submit]').focus();
      };
    });
    $('#li-user').focus();
  }

  // Password reset in two steps: e-mail -> 6-digit code + new password.
  function forgotPage() {
    const inboxUrl = `${location.protocol}//${location.hostname}:8025`;
    let email = '';
    let timers = [];
    const clearTimers = () => { timers.forEach(clearInterval); timers = []; };
    onCleanup(clearTimers);

    const countdown = (el, seconds, render, onDone) => {
      let left = seconds;
      let t = null;
      const tick = () => {
        if (!el.isConnected) return;
        render(left);
        if (left-- <= 0) { clearInterval(t); onDone?.(); }
      };
      t = setInterval(tick, 1000);
      timers.push(t);
      tick();
    };

    const demoHint = `
      <div class="instructions" style="margin-top:26px">
        <h3>Running the demo locally?</h3>
        <p class="small" style="margin:0">E-mails are caught by Mailpit. Open the demo inbox at
          <a href="${inboxUrl}" target="_blank" rel="noopener">${esc(inboxUrl)}</a>.</p>
      </div>`;

    function stepEmail() {
      clearTimers();
      app.innerHTML = `
        <section class="sheet margin" style="max-width:620px;margin:0 auto">
          <div class="eyebrow">Password reset &middot; step 1 of 2</div>
          <h1>Forgot your password?</h1>
          <p class="muted" style="margin-bottom:24px">Enter the e-mail of your account. We will send you a 6-digit code to choose a new password.</p>
          <form id="forgot-form">
            <div class="field"><label for="fp-email">E-mail</label>
              <input id="fp-email" name="email" type="email" required autocomplete="email" value="${esc(email)}"></div>
            <div class="row">
              <button class="btn btn-ink" type="submit">Send me a code</button>
              <span class="spacer"></span>
              <a href="#/login" class="small">Back to sign in</a>
            </div>
          </form>
          ${demoHint}
        </section>`;
      $('#fp-email').focus();
      $('#forgot-form').onsubmit = async (e) => {
        e.preventDefault();
        email = $('#fp-email').value.trim();
        const btn = e.target.querySelector('button');
        btn.disabled = true;
        try {
          const r = await api('/auth/forgot-password', { method: 'POST', body: { email } });
          stepCode(r.cooldownSec, r.expiresInSec);
        } catch (err) {
          // 429 = a code was sent less than a minute ago: it is still valid, go on.
          if (/wait/i.test(err.message)) { toast(err.message, true); stepCode(60, null); } else toast(err.message, true);
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      };
    }

    function stepCode(cooldownSec, expiresInSec) {
      clearTimers();
      app.innerHTML = `
        <section class="sheet margin" style="max-width:620px;margin:0 auto">
          <div class="eyebrow">Password reset &middot; step 2 of 2</div>
          <h1>Check your inbox</h1>
          <p class="muted" style="margin-bottom:24px">If an account exists for <b style="color:var(--ink)">${esc(email)}</b>, a 6-digit code is on its way.
            <span id="fp-expiry"></span></p>
          <form id="reset-form" autocomplete="off">
            <div class="field"><label for="fp-code">6-digit code</label>
              <input id="fp-code" name="code" class="otp-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required placeholder="------"></div>
            <div class="field"><label for="fp-pass">New password</label>
              <input id="fp-pass" name="password" type="password" minlength="6" required autocomplete="new-password">
              <div class="hint">at least 6 characters</div></div>
            <div class="field"><label for="fp-pass2">Repeat new password</label>
              <input id="fp-pass2" type="password" minlength="6" required autocomplete="new-password"></div>
            <div class="row">
              <button class="btn btn-ink" type="submit">Change password</button>
              <span class="spacer"></span>
              <button class="link-btn small" type="button" id="fp-resend" disabled>Send a new code</button>
              <span class="muted small">&middot;</span>
              <button class="link-btn small" type="button" id="fp-back">Use another e-mail</button>
            </div>
          </form>
          ${demoHint}
        </section>`;

      const codeInput = $('#fp-code');
      codeInput.focus();
      codeInput.addEventListener('input', () => {
        codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6);
        if (codeInput.value.length === 6) $('#fp-pass').focus();
      });

      const resend = $('#fp-resend');
      countdown(resend, cooldownSec, (s) => { resend.textContent = s > 0 ? `Send a new code (${s}s)` : 'Send a new code'; }, () => { resend.disabled = false; });
      if (expiresInSec) {
        const exp = $('#fp-expiry');
        countdown(exp, expiresInSec, (s) => {
          exp.textContent = s > 0 ? `It expires in ${Math.floor(s / 60)}:${pad2(s % 60)}.` : 'The code has expired: ask for a new one.';
        });
      }

      resend.onclick = async () => {
        resend.disabled = true;
        try {
          const r = await api('/auth/forgot-password', { method: 'POST', body: { email } });
          toast('A new code is on its way. The previous one no longer works.');
          stepCode(r.cooldownSec, r.expiresInSec);
        } catch (err) {
          toast(err.message, true);
          resend.disabled = false;
        }
      };
      $('#fp-back').onclick = stepEmail;

      $('#reset-form').onsubmit = async (e) => {
        e.preventDefault();
        if ($('#fp-pass').value !== $('#fp-pass2').value) {
          toast('The two passwords are different.', true);
          $('#fp-pass2').focus();
          return;
        }
        const btn = e.target.querySelector('button[type=submit]');
        btn.disabled = true;
        try {
          const { token, user } = await api('/auth/reset-password', {
            method: 'POST',
            body: { email, code: codeInput.value, password: $('#fp-pass').value },
          });
          setSession(token, user);
          toast(`Password changed. Welcome back, ${user.username}!`);
          location.hash = '#/';
        } catch (err) {
          toast(err.message, true);
          if (/expired|Too many/.test(err.message)) codeInput.value = '';
          codeInput.focus();
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      };
    }

    stepEmail();
  }

  // ---------------------------------------------------------------- command palette (Ctrl+K)
  async function openPalette() {
    if ($('.palette-backdrop')) return;
    const pages = [
      { kind: 'Page', title: 'Problems', href: '#/' },
      { kind: 'Page', title: 'Submissions', href: '#/submissions' },
      { kind: 'Page', title: 'My submissions', href: '#/submissions?mine=1' },
      { kind: 'Page', title: 'Leaderboard', href: '#/leaderboard' },
      { kind: 'Page', title: 'System dashboard', href: '#/system' },
      ...(state.user ? [] : [{ kind: 'Page', title: 'Log in / Register', href: '#/login' }]),
    ];
    const wrap = document.createElement('div');
    wrap.className = 'palette-backdrop';
    wrap.innerHTML = `
      <div class="palette" role="dialog" aria-label="Jump to">
        <input placeholder="Jump to a problem or page..." aria-label="Search">
        <ul role="listbox"></ul>
        <div class="palette-foot"><span><kbd>&uarr;</kbd> <kbd>&darr;</kbd> move</span><span><kbd>&#8629;</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
      </div>`;
    document.body.appendChild(wrap);
    const input = $('input', wrap);
    const list = $('ul', wrap);
    let items = pages;
    let selected = 0;
    let problemItems = [];

    const close = () => wrap.remove();
    const go = (item) => { close(); location.hash = item.href; };
    const render = () => {
      const q = input.value.trim().toLowerCase();
      items = [...problemItems, ...pages].filter((i) => !q || i.title.toLowerCase().includes(q) || i.kind.toLowerCase().includes(q));
      selected = Math.min(selected, Math.max(0, items.length - 1));
      list.innerHTML = items.map((i, n) => `
        <li role="option" aria-selected="${n === selected}" data-n="${n}">
          <span class="kind">${esc(i.kind)}</span><span class="title">${esc(i.title)}</span>
          ${i.extra ? `<span class="spacer"></span><span class="diff diff-${esc(i.extra)}">${esc(i.extra)}</span>` : ''}
        </li>`).join('') || '<li><span class="muted">No match.</span></li>';
      list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    };

    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    list.addEventListener('click', (e) => {
      const li = e.target.closest('[data-n]');
      if (li) go(items[Number(li.dataset.n)]);
    });
    input.addEventListener('input', () => { selected = 0; render(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowDown') { e.preventDefault(); selected = Math.min(items.length - 1, selected + 1); render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); selected = Math.max(0, selected - 1); render(); }
      else if (e.key === 'Enter' && items[selected]) go(items[selected]);
    });
    render();
    input.focus();
    try {
      const problems = await loadProblems();
      problemItems = problems.map((p) => ({ kind: `No. ${pad2(p.id)}`, title: p.title, href: `#/problems/${p.slug}`, extra: p.difficulty }));
      if (wrap.isConnected) render();
    } catch { /* pages still work */ }
  }

  $('#search-btn').onclick = openPalette;
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
    } else if (e.key === '/' && !isTyping(document.activeElement)) {
      e.preventDefault();
      openPalette();
    }
  });

  // ---------------------------------------------------------------- router
  const routes = [
    [/^#?\/?$/, problemsPage, 'problems'],
    [/^#\/problems\/([\w-]+)$/, problemPage, 'problems'],
    [/^#\/submissions(\?.*)?$/, submissionsPage, 'submissions'],
    [/^#\/submissions\/(\d+)$/, submissionPage, 'submissions'],
    [/^#\/leaderboard$/, leaderboardPage, 'leaderboard'],
    [/^#\/system$/, systemPage, 'system'],
    [/^#\/login$/, loginPage, ''],
    [/^#\/forgot$/, forgotPage, ''],
  ];

  async function router() {
    runCleanups();
    // Pages render asynchronously: if the user navigates away while a page is still loading,
    // that stale page must not touch the DOM (or show its errors) any more.
    const routeSeq = ++state.routeSeq;
    const hash = location.hash || '#/';
    const route = routes.find(([re]) => re.test(hash));
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', Boolean(route && a.dataset.nav === route[2])));
    window.scrollTo(0, 0);
    if (!route) {
      app.innerHTML = '<div class="empty"><span class="hand">Page not found.</span><a href="#/">Back to the contents</a></div>';
      return;
    }
    const [re, page] = route;
    const match = hash.match(re);
    try {
      await page(match[1] && !match[1].startsWith('?') ? decodeURIComponent(match[1]) : undefined);
    } catch (err) {
      if (routeSeq !== state.routeSeq) return;
      app.innerHTML = `<section class="sheet"><div class="eyebrow">Error</div><h2>Something went wrong</h2><p class="muted">${esc(err.message)}</p></section>`;
    }
  }

  window.addEventListener('hashchange', router);
  renderUserBox();
  connectSocket();
  router();
})();
