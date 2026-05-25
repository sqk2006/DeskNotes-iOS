// ===== 本地存储 API（浏览器 localStorage，无需服务器）=====
if (!window.api) {
  window.api = {
    _load() {
      try { return JSON.parse(localStorage.getItem("notes") || "[]"); } catch { return []; }
    },
    _save(notes) {
      localStorage.setItem("notes", JSON.stringify(notes));
    },
    listNotes: async () => {
      return window.api._load().sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    },
    getNote: async (id) => {
      const notes = window.api._load();
      return notes.find(n => n.id === id) || null;
    },
    saveNote: async (id, data) => {
      const notes = window.api._load();
      const idx = notes.findIndex(n => n.id === id);
      const note = { ...data, id, updatedAt: new Date().toISOString() };
      if (!note.createdAt) note.createdAt = note.updatedAt;
      if (idx >= 0) notes[idx] = note; else notes.push(note);
      window.api._save(notes);
    },
    createNote: async (data) => {
      const id = Date.now().toString(36) + Math.random().toString(36).substr(2, 6);
      const note = { ...data, id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      const notes = window.api._load();
      notes.push(note);
      window.api._save(notes);
      return note;
    },
    deleteNote: async (id) => {
      const notes = window.api._load().filter(n => n.id !== id);
      window.api._save(notes);
    },
    onMenuNew: () => {}, onMenuSave: () => {}, onMenuPreview: () => {}, onMenuUndo: () => {}
  };

  // 首次使用生成引导笔记
  const notes = JSON.parse(localStorage.getItem("notes") || "[]");
  if (notes.length === 0) {
    window.api.createNote({
      title: "📖 桌面笔记使用说明书",
      content: [
        "# 📖 桌面笔记使用说明书",
        "",
        "欢迎使用桌面笔记！",
        "点击右上角 ➕ 新建笔记开始记录。",
        "",
        "## ✍️ 基本操作",
        "",
        "| 操作 | 方式 |",
        "|------|------|",
        "| 新建笔记 | 点击右上角 ➕ |",
        "| 删除笔记 | 点击 🗑️ |",
        "",
        "## 📝 Markdown 支持",
        "",
        "- **加粗** `**文字**`",
        "- *斜体* `*文字*`",
        "- `行内代码`",
        "- 表格用 `|` 分隔",
        "",
        "---",
        "",
        "> 💡 数据保存在浏览器中，清除缓存会丢失笔记"
      ].join("\n")
    });
  }
}

// 注册 Service Worker（PWA 离线支持）
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js");
  });
}
// ===== API 兼容层（支持 Electron IPC 和浏览器 fetch 两种模式）=====
const API = (() => {
  // 如果是 Electron 环境，使用 IPC
  if (typeof window.api !== "undefined" && window.api.listNotes) {
    return {
      listNotes: () => API.listNotes(),
      getNote: (id) => API.getNote(id),
      saveNote: (id, data) => API.saveNote(id, data),
      createNote: (data) => API.createNote(data),
      deleteNote: (id) => API.deleteNote(id),
      onMenuNew: (cb) => window.api.onMenuNew ? API.onMenuNew(cb) : null,
      onMenuSave: (cb) => window.api.onMenuSave ? API.onMenuSave(cb) : null,
      onMenuPreview: (cb) => window.api.onMenuPreview ? API.onMenuPreview(cb) : null,
      onMenuUndo: (cb) => window.api.onMenuUndo ? API.onMenuUndo(cb) : null
    };
  }
  // 浏览器模式，使用 fetch
  const BASE = "";
  return {
    listNotes: async () => {
      const r = await fetch(BASE + "/api/notes");
      return r.json();
    },
    getNote: async (id) => {
      const r = await fetch(BASE + "/api/notes/" + id);
      if (!r.ok) return null;
      return r.json();
    },
    saveNote: async (id, data) => {
      const r = await fetch(BASE + "/api/notes/" + id, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      return r.json();
    },
    createNote: async (data) => {
      const r = await fetch(BASE + "/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      return r.json();
    },
    deleteNote: async (id) => {
      await fetch(BASE + "/api/notes/" + id, { method: "DELETE" });
      return true;
    },
    onMenuNew: () => {},
    onMenuSave: () => {},
    onMenuPreview: () => {},
    onMenuUndo: () => {}
  };
})();
// ===== 状态管理 =====
const state = {
  notes: [],
  currentNoteId: null,
  searchQuery: '',
  isSaving: false,
  saveTimer: null,
  currentTab: 'edit',
  history: [],          // 撤销历史栈
  historyIndex: -1,     // 当前在历史中的位置
  historyTimer: null,   // 记录历史点的定时器
  undoLock: false       // 撤销时防止重复记录
};

const el = {
  noteList: document.getElementById('note-list'),
  searchInput: document.getElementById('search-input'),
  emptyState: document.getElementById('empty-state'),
  editorArea: document.getElementById('editor-area'),
  noteTitle: document.getElementById('note-title'),
  noteContent: document.getElementById('note-content'),
  previewContent: document.getElementById('preview-content'),
  previewWrapper: document.getElementById('preview-wrapper'),
  btnCopyPreview: document.getElementById('btn-copy-preview'),
  noteStatus: document.getElementById('note-status'),
  noteDate: document.getElementById('note-date'),
  btnNew: document.getElementById('btn-new'),
  btnSave: document.getElementById('btn-save'),
  btnDelete: document.getElementById('btn-delete'),
  tabEdit: document.getElementById('tab-edit'),
  tabPreview: document.getElementById('tab-preview')
};

// ===== Markdown 渲染 =====
function renderMarkdown(text) {
  if (!text) return '';

  // 第一步：保护代码块
  const codeBlocks = [];
  let protectedText = text.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang, code });
    return '\x00CODEBLOCK' + idx + '\x00';
  });

  // 第二步：解析表格，生成 HTML 用占位符保护
  const tables = [];
  protectedText = protectedText.replace(
    /^(\|.+)\n(\|[-:| ]+)(?:\n(\|.+))*/gm,
    (match) => {
      const idx = tables.length;
      const rows = match.split('\n').filter(r => r.trim());
      const header = parseTableRow(rows[0]);
      const body = rows.slice(2).map(r => parseTableRow(r));
      let html = '<table>\n<thead>\n<tr>';
      header.forEach(c => { html += '<th>' + inlineMarkdown(c.trim()) + '</th>'; });
      html += '</tr>\n</thead>\n<tbody>\n';
      body.forEach(row => {
        if (row.length === 0) return;
        html += '<tr>';
        row.forEach(c => { html += '<td>' + inlineMarkdown(c.trim()) + '</td>'; });
        html += '</tr>\n';
      });
      html += '</tbody>\n</table>';
      tables.push(html);
      return '\x00TABLE' + idx + '\x00';
    }
  );

  // 第三步：HTML 转义（此时表格和代码块已被保护）
  protectedText = protectedText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // 第四步：恢复表格 HTML
  protectedText = protectedText.replace(/\x00TABLE(\d+)\x00/g, (_, idx) => {
    return tables[parseInt(idx)];
  });

  // 第五步：恢复代码块
  protectedText = protectedText.replace(/\x00CODEBLOCK(\d+)\x00/g, (_, idx) => {
    const b = codeBlocks[parseInt(idx)];
    return '<pre><code class="lang-' + b.lang + '">' + escapeHtml(b.code) + '</code></pre>';
  });

  // 第六步：块级语法
  let html = protectedText
    .replace(/^##### (.+)$/gm, '<h5>$1</h5>')
    .replace(/^#### (.+)$/gm, '<h4>$1</h4>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/^---$/gm, '<hr>')
    .replace(/^\*\*\*$/gm, '<hr>')
    .replace(/^> (.+)$/gm, '<blockquote>$1</blockquote>')
    .replace(/^[*\-] (.+)$/gm, '<li>$1</li>')
    .replace(/^\d+\.\s+(.+)$/gm, '<li>$1</li>');

  // 包裹列表
  html = html.replace(/((?:<li>.*?<\/li>\n?)+)/g, (match) => {
    return '<ul>' + match.replace(/\n$/, '') + '</ul>';
  });

  // 第七步：非 HTML 行包裹 <p>
  const outLines = html.split('\n');
  let result = '';
  for (const l of outLines) {
    const t = l.trim();
    if (!t) { result += '\n'; continue; }
    if (/^<\/?(h[1-5]|ul|ol|li|p|blockquote|hr|pre|table|thead|tbody|tr|th|td|div|code|strong|em|del|a)/.test(t)) {
      result += t + '\n';
    } else {
      result += '<p>' + processInline(t) + '</p>\n';
    }
  }

  return result;
}

// 解析表格行，按 | 分割单元格
function parseTableRow(row) {
  // 去掉首尾的 |
  const inner = row.replace(/^\||\|$/g, '').trim();
  // 按 | 分割，但忽略转义
  const cells = [];
  let current = '';
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '|') {
      cells.push(current);
      current = '';
    } else {
      current += inner[i];
    }
  }
  cells.push(current);
  return cells;
}

// 行内 Markdown 语法处理（链接、图片、加粗等）
function inlineMarkdown(text) {
  return text
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>');
}

// 段落内行内处理
function processInline(text) {
  return text
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>');
}

// HTML 转义
function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ===== 笔记列表渲染 =====
function renderNoteList() {
  const query = state.searchQuery.toLowerCase();
  const filtered = state.notes.filter(n => {
    return n.title.toLowerCase().includes(query) ||
           n.content.toLowerCase().includes(query);
  });

  if (filtered.length === 0) {
    el.noteList.innerHTML = '<div style="padding:16px;color:#6c7086;text-align:center;font-size:13px;">' +
      (state.searchQuery ? '没有找到匹配的笔记' : '还没有笔记，点击上方新建') + '</div>';
    return;
  }

  el.noteList.innerHTML = filtered.map(n => {
    const preview = n.content.replace(/[#*`>\-\[\]()!|]/g, '').substring(0, 60) || '空笔记';
    const date = new Date(n.updatedAt).toLocaleDateString('zh-CN', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    const isActive = n.id === state.currentNoteId;
    return `<div class="note-item ${isActive ? 'active' : ''}" data-id="${n.id}">
      <div class="note-item-title">${escapeHtml(n.title || '无标题')}</div>
      <div class="note-item-preview">${escapeHtml(preview)}</div>
      <div class="note-item-date">${date}</div>
    </div>`;
  }).join('');

  el.noteList.querySelectorAll('.note-item').forEach(item => {
    item.addEventListener('click', () => loadNote(item.dataset.id));
  });
}

// ===== 笔记操作 =====
async function loadNotes() {
  try {
    state.notes = await API.listNotes();
  } catch (e) {
    console.error('加载笔记失败:', e);
    state.notes = [];
  }
  renderNoteList();
  // 启动时自动选中第一篇笔记
  if (state.notes.length > 0 && !state.currentNoteId) {
    loadNote(state.notes[0].id);
  }
}

async function loadNote(id) {
  if (state.currentNoteId) {
    await saveCurrentNote();
  }

  let note;
  try {
    note = await API.getNote(id);
  } catch (e) {
    console.error('读取笔记失败:', e);
    return;
  }
  if (!note) return;

  state.currentNoteId = note.id;
  el.noteTitle.value = note.title || '';
  el.noteContent.value = note.content || '';
  el.noteDate.textContent = formatDate(note.updatedAt);
  el.noteStatus.textContent = '已保存';

  showEditor();
  updatePreview();
  renderNoteList();
}

async function createNote() {
  if (state.currentNoteId) {
    await saveCurrentNote();
  }

  let note;
  try {
    const now = new Date().toISOString();
    note = await API.createNote({
    title: '',
    content: '',
    createdAt: now,
    updatedAt: now
  });

  } catch (e) {
    console.error('创建笔记失败:', e);
    return;
  }
  state.currentNoteId = note.id;
  state.notes.unshift(note);

  el.noteTitle.value = '';
  el.noteContent.value = '';
  el.noteDate.textContent = formatDate(now);
  el.noteStatus.textContent = '已保存';

  showEditor();
  updatePreview();
  renderNoteList();
  el.noteTitle.focus();
}

async function deleteCurrentNote() {
  if (!state.currentNoteId) return;

  const note = state.notes.find(n => n.id === state.currentNoteId);
  const title = note?.title || '无标题';

  if (!confirm(`确定要删除「${title}」吗？此操作不可撤销。`)) return;

  await API.deleteNote(state.currentNoteId);
  state.notes = state.notes.filter(n => n.id !== state.currentNoteId);
  state.currentNoteId = null;

  showEmptyState();
  renderNoteList();
}

async function saveCurrentNote() {
  if (!state.currentNoteId) return;

  const title = el.noteTitle.value.trim();
  const content = el.noteContent.value;

  el.noteStatus.textContent = '保存中...';
  el.noteStatus.className = 'status-text saving';

  try {
    await API.saveNote(state.currentNoteId, { title, content });
  } catch (e) {
    console.error('保存笔记失败:', e);
    el.noteStatus.textContent = '保存失败';
    el.noteStatus.className = 'status-text';
    return;
  }

  const idx = state.notes.findIndex(n => n.id === state.currentNoteId);
  if (idx !== -1) {
    state.notes[idx].title = title;
    state.notes[idx].content = content;
    state.notes[idx].updatedAt = new Date().toISOString();
  }

  el.noteStatus.textContent = '已保存';
  el.noteStatus.className = 'status-text';
  el.noteDate.textContent = formatDate(new Date().toISOString());
  renderNoteList();
}

function scheduleSave() {
  if (state.saveTimer) clearTimeout(state.saveTimer);
  el.noteStatus.textContent = '未保存';
  el.noteStatus.className = 'status-text saving';
  state.saveTimer = setTimeout(() => {
    saveCurrentNote();
  }, 800);
}

// ===== 撤销功能 =====

// 记录当前笔记状态到历史栈
function pushHistory() {
  if (state.undoLock) return;
  const title = el.noteTitle.value;
  const content = el.noteContent.value;
  if (state.historyIndex < state.history.length - 1) {
    state.history = state.history.slice(0, state.historyIndex + 1);
  }
  if (state.history.length > 0) {
    const last = state.history[state.history.length - 1];
    if (last.title === title && last.content === content) return;
  }
  state.history.push({ title, content });
  if (state.history.length > 100) state.history.shift();
  state.historyIndex = state.history.length - 1;
}

// 撤销到上一步
function undoLastChange() {
  if (state.historyIndex <= 0) {
    el.noteStatus.textContent = '没有更早的记录了';
    el.noteStatus.className = 'status-text';
    setTimeout(() => {
      if (state.currentNoteId) el.noteStatus.textContent = '已保存';
    }, 1500);
    return;
  }
  state.undoLock = true;
  state.historyIndex--;
  const entry = state.history[state.historyIndex];
  el.noteTitle.value = entry.title;
  el.noteContent.value = entry.content;
  updatePreview();
  el.noteStatus.textContent = '已撤销';
  el.noteStatus.className = 'status-text';
  state.undoLock = false;
  scheduleSave();
}

// 输入时安排记录历史点（防抖）
function schedulePushHistory() {
  if (state.historyTimer) clearTimeout(state.historyTimer);
  state.historyTimer = setTimeout(() => {
    pushHistory();
  }, 500);
}

function togglePreview() {
  switchTab(state.currentTab === 'edit' ? 'preview' : 'edit');
}

// ===== UI 辅助 =====
function showEditor() {
  el.emptyState.classList.add('hidden');
  el.editorArea.classList.remove('hidden');
}

function showEmptyState() {
  el.editorArea.classList.add('hidden');
  el.emptyState.classList.remove('hidden');
  el.noteTitle.value = '';
  el.noteContent.value = '';
  state.currentNoteId = null;
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('zh-CN', {
    year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function switchTab(tab) {
  state.currentTab = tab;
  el.tabEdit.classList.toggle('active', tab === 'edit');
  el.tabPreview.classList.toggle('active', tab === 'preview');
  el.noteContent.classList.toggle('hidden', tab !== 'edit');
  el.previewContent.classList.toggle('hidden', tab !== 'preview');
  el.previewWrapper.classList.toggle('hidden', tab !== 'preview');
  // 切到预览时强制刷新
  if (tab === 'preview') updatePreview();
}

function updatePreview() {
  el.previewContent.innerHTML = renderMarkdown(el.noteContent.value);
}

// ===== 菜单 IPC 事件监听 =====
API.onMenuNew(() => createNote());
API.onMenuSave(() => saveCurrentNote());
API.onMenuPreview(() => togglePreview());

// ===== 事件绑定 =====
el.btnNew.addEventListener('click', createNote);
el.btnSave.addEventListener('click', () => saveCurrentNote());
el.btnDelete.addEventListener('click', deleteCurrentNote);

el.noteTitle.addEventListener('input', () => {
  scheduleSave();
  schedulePushHistory();
});
el.noteContent.addEventListener('input', () => {
  scheduleSave();
  // 后台刷新预览，切到预览标签立即看到最新内容
  updatePreview();
});

el.searchInput.addEventListener('input', () => {
  state.searchQuery = el.searchInput.value;
  renderNoteList();
});

el.tabEdit.addEventListener('click', () => switchTab('edit'));
el.tabPreview.addEventListener('click', () => switchTab('preview'));

// 复制预览内容
el.btnCopyPreview.addEventListener('click', async () => {
  const text = el.noteContent.value;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    el.btnCopyPreview.textContent = '✅ 已复制';
    el.btnCopyPreview.classList.add('copied');
    setTimeout(() => {
      el.btnCopyPreview.textContent = '📋 复制';
      el.btnCopyPreview.classList.remove('copied');
    }, 2000);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    el.btnCopyPreview.textContent = '✅ 已复制';
    el.btnCopyPreview.classList.add('copied');
    setTimeout(() => {
      el.btnCopyPreview.textContent = '📋 复制';
      el.btnCopyPreview.classList.remove('copied');
    }, 2000);
  }
});

// 键盘快捷键
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
    e.preventDefault();
    createNote();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    saveCurrentNote();
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'P') {
    e.preventDefault();
    togglePreview();
  }
  if (e.key === 'Delete' && state.currentNoteId && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
    deleteCurrentNote();
  }
});

// ===== 初始化 =====
loadNotes();
















