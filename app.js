// ==========================================================
// 폴더 문서 챗봇 - 클라이언트 사이드 전용
// 모든 파일 파싱은 브라우저 안에서 이루어지며, 서버로 전송되지 않습니다.
// Claude API만 직접 호출합니다 (질문 + 관련 문서 발췌 텍스트).
// ==========================================================

const SUPPORTED_EXT = ['docx', 'xlsx', 'pdf', 'pptx', 'txt'];
const MAX_CHARS_PER_FILE = 20000; // 파일 하나에서 추출하는 최대 글자 수
const MAX_XLSX_ROWS = 80; // 엑셀 시트당 최대 행
const MAX_PDF_PAGES = 30; // PDF 최대 페이지

// pdf.js 워커 설정 (index.html에서 로드한 버전과 반드시 일치)
if (window['pdfjsLib']) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
}

// ---------------------------------------------------------
// 전역 상태
// ---------------------------------------------------------
const state = {
  apiKey: '',
  documents: [], // { name, relPath, ext, text, size, error }
  messages: [], // { role: 'user'|'assistant', content, sources? }
};

// ---------------------------------------------------------
// DOM 참조
// ---------------------------------------------------------
const el = {
  apiKeyInput: document.getElementById('apiKeyInput'),
  folderInput: document.getElementById('folderInput'),
  pickFolderBtn: document.getElementById('pickFolderBtn'),
  indexStatus: document.getElementById('indexStatus'),
  statusFolderName: document.getElementById('statusFolderName'),
  progressBar: document.getElementById('progressBar'),
  statusDetail: document.getElementById('statusDetail'),
  fileListPanel: document.getElementById('fileListPanel'),
  fileList: document.getElementById('fileList'),
  fileCount: document.getElementById('fileCount'),
  topKInput: document.getElementById('topKInput'),
  topKVal: document.getElementById('topKVal'),
  maxCharsInput: document.getElementById('maxCharsInput'),
  maxCharsVal: document.getElementById('maxCharsVal'),
  clearChatBtn: document.getElementById('clearChatBtn'),
  chatLog: document.getElementById('chatLog'),
  emptyState: document.getElementById('emptyState'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  sendBtn: document.getElementById('sendBtn'),
};

// API 키는 세션(탭)이 열려있는 동안만 메모리에 유지
el.apiKeyInput.addEventListener('input', () => {
  state.apiKey = el.apiKeyInput.value.trim();
});

el.topKInput.addEventListener('input', () => {
  el.topKVal.textContent = el.topKInput.value;
});
el.maxCharsInput.addEventListener('input', () => {
  el.maxCharsVal.textContent = el.maxCharsInput.value;
});

el.pickFolderBtn.addEventListener('click', () => el.folderInput.click());
el.folderInput.addEventListener('change', onFolderSelected);
el.chatForm.addEventListener('submit', onSubmitQuestion);
el.clearChatBtn.addEventListener('click', () => {
  state.messages = [];
  el.chatLog.innerHTML = '';
  el.chatLog.appendChild(el.emptyState);
  el.emptyState.hidden = false;
});

// ---------------------------------------------------------
// 폴더 선택 & 인덱싱
// ---------------------------------------------------------
async function onFolderSelected(e) {
  const allFiles = Array.from(e.target.files || []);
  if (allFiles.length === 0) return;

  const targetFiles = allFiles.filter((f) => {
    const name = f.name;
    if (name.startsWith('~$')) return false; // 워드/엑셀 잠금파일
    if (f.webkitRelativePath.includes('/.')) return false; // 숨김폴더/파일
    const ext = getExt(name);
    return SUPPORTED_EXT.includes(ext);
  });

  const rootName = allFiles[0].webkitRelativePath.split('/')[0];

  el.indexStatus.hidden = false;
  el.statusFolderName.textContent = `📁 ${rootName}`;
  el.pickFolderBtn.disabled = true;

  const docs = [];
  for (let i = 0; i < targetFiles.length; i++) {
    const file = targetFiles[i];
    const ext = getExt(file.name);
    updateProgress(i, targetFiles.length, file.webkitRelativePath);

    let text = '';
    let error = null;
    try {
      text = await extractText(file, ext);
      if (text.length > MAX_CHARS_PER_FILE)
        text = text.slice(0, MAX_CHARS_PER_FILE);
    } catch (err) {
      error = `${ext} 추출 실패: ${err.message || err}`;
    }

    docs.push({
      name: file.name,
      relPath: file.webkitRelativePath,
      ext,
      text,
      size: file.size,
      lastModified: file.lastModified,
      error,
    });
  }

  updateProgress(targetFiles.length, targetFiles.length, '완료');
  state.documents = docs;
  renderFileList();
  el.pickFolderBtn.disabled = false;
  el.pickFolderBtn.textContent = '📁 폴더 다시 선택 & 재인덱싱';
}

function updateProgress(done, total, label) {
  const pct = total ? Math.round((done / total) * 100) : 100;
  el.progressBar.style.width = pct + '%';
  el.statusDetail.textContent = `${done}/${total} · ${label}`;
}

function renderFileList() {
  const ok = state.documents.filter((d) => !d.error);
  const errs = state.documents.filter((d) => d.error);

  el.fileListPanel.hidden = false;
  el.fileCount.textContent = `${state.documents.length} (오류 ${errs.length})`;
  el.fileList.innerHTML = '';

  for (const d of state.documents) {
    const row = document.createElement('div');
    row.className = 'file-item' + (d.error ? ' has-error' : '');
    row.title = d.error ? d.error : d.relPath;
    row.innerHTML = `<span class="ext-tag">${d.ext}</span><span>${escapeHtml(d.relPath)}</span>`;
    el.fileList.appendChild(row);
  }
}

function getExt(filename) {
  const parts = filename.split('.');
  return parts.length > 1 ? parts.pop().toLowerCase() : '';
}

// ---------------------------------------------------------
// 파일 형식별 텍스트 추출 (브라우저 내에서만 실행)
// ---------------------------------------------------------
async function extractText(file, ext) {
  switch (ext) {
    case 'txt':
      return await file.text();
    case 'docx':
      return await extractDocx(file);
    case 'xlsx':
      return await extractXlsx(file);
    case 'pdf':
      return await extractPdf(file);
    case 'pptx':
      return await extractPptx(file);
    default:
      throw new Error('지원하지 않는 형식');
  }
}

async function extractDocx(file) {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value || '';
}

async function extractXlsx(file) {
  const arrayBuffer = await file.arrayBuffer();
  const wb = XLSX.read(arrayBuffer, { type: 'array' });
  const parts = [];
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    parts.push(`[시트: ${sheetName}] (총 ${rows.length}행)`);
    const limit = Math.min(rows.length, MAX_XLSX_ROWS);
    for (let i = 0; i < limit; i++) {
      const cells = rows[i].map((c) => String(c ?? '').trim());
      if (cells.some((c) => c)) parts.push(cells.join(' | '));
    }
    if (rows.length > MAX_XLSX_ROWS) {
      parts.push(`... (이하 ${rows.length - MAX_XLSX_ROWS}행 생략)`);
    }
  }
  return parts.join('\n');
}

async function extractPdf(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const parts = [];
  const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES);
  for (let i = 1; i <= pageCount; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((it) => it.str)
      .join(' ')
      .trim();
    if (pageText) parts.push(`[페이지 ${i}]\n${pageText}`);
  }
  if (pdf.numPages > MAX_PDF_PAGES) {
    parts.push(`... (이하 ${pdf.numPages - MAX_PDF_PAGES}페이지 생략)`);
  }
  return parts.join('\n\n');
}

async function extractPptx(file) {
  const arrayBuffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);

  const slideFiles = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/)[1], 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/)[1], 10);
      return na - nb;
    });

  const parser = new DOMParser();
  const parts = [];

  for (let i = 0; i < slideFiles.length; i++) {
    const xml = await zip.files[slideFiles[i]].async('text');
    const doc = parser.parseFromString(xml, 'application/xml');
    const textNodes = Array.from(doc.getElementsByTagName('a:t'));
    const slideText = textNodes
      .map((n) => n.textContent)
      .filter(Boolean)
      .join('\n');
    if (slideText.trim())
      parts.push(`[슬라이드 ${i + 1}]\n${slideText.trim()}`);
  }
  return parts.join('\n\n');
}

// ---------------------------------------------------------
// 질문 -> 관련 파일 랭킹 (경량 키워드 매칭)
// ---------------------------------------------------------
function tokenize(str) {
  const matches = str.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  return matches || [];
}

function rankFiles(query, topK) {
  const qTokens = [...new Set(tokenize(query))];
  if (qTokens.length === 0) return [];

  const scored = [];
  for (const doc of state.documents) {
    if (!doc.text) continue;
    const haystack = (doc.name + ' ' + doc.text).toLowerCase();
    const nameLower = doc.name.toLowerCase();
    let score = 0;
    for (const tok of qTokens) {
      score += countOccurrences(haystack, tok);
      if (nameLower.includes(tok)) score += 5;
    }
    if (score > 0) scored.push({ score, doc });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).map((s) => s.doc);
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count++;
    idx += needle.length;
  }
  return count;
}

// relPath의 최상위 하위 폴더 기준으로 파일 개수를 센다.
// 예: "업무루트/5. 기준정보/파일.docx" -> "5. 기준정보"
function groupByTopFolder(docs) {
  const counts = {};
  for (const d of docs) {
    const parts = d.relPath.split('/');
    const label = parts.length > 2 ? parts[1] : '(최상위 폴더)';
    counts[label] = (counts[label] || 0) + 1;
  }
  return counts;
}

// 키워드 매칭이 실패했을 때(예: "요약해줘", "확인해줘" 같은 후속 지시어) 사용할 대안:
// 최근 수정된 파일 순으로 topK개를 돌려준다.
function getRecentDocs(topK) {
  return [...state.documents]
    .filter((d) => d.text && !d.error)
    .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))
    .slice(0, topK);
}

function buildContext(docs, maxCharsPerDoc) {
  return docs
    .map((d) => `### 파일: ${d.relPath}\n${d.text.slice(0, maxCharsPerDoc)}`)
    .join('\n\n---\n\n');
}

// ---------------------------------------------------------
// 채팅 UI
// ---------------------------------------------------------
function renderMessage(msg) {
  el.emptyState.hidden = true;

  const wrap = document.createElement('div');
  wrap.className = 'msg ' + msg.role;

  const roleLabel = document.createElement('div');
  roleLabel.className = 'msg-role';
  roleLabel.textContent = msg.role === 'user' ? '나' : 'Claude';
  wrap.appendChild(roleLabel);

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble' + (msg.isError ? ' error' : '');
  bubble.textContent = msg.content;
  wrap.appendChild(bubble);

  if (msg.sources && msg.sources.length > 0) {
    const details = document.createElement('details');
    details.className = 'msg-sources';
    const summary = document.createElement('summary');
    summary.textContent = `참고한 파일 (${msg.sources.length})`;
    details.appendChild(summary);
    const ul = document.createElement('ul');
    for (const s of msg.sources) {
      const li = document.createElement('li');
      li.textContent = s;
      ul.appendChild(li);
    }
    details.appendChild(ul);
    wrap.appendChild(details);
  }

  el.chatLog.appendChild(wrap);
  el.chatLog.scrollTop = el.chatLog.scrollHeight;
  return wrap;
}

function renderTyping() {
  const wrap = document.createElement('div');
  wrap.className = 'msg assistant';
  wrap.id = 'typingIndicator';
  wrap.innerHTML = `<div class="msg-role">Claude</div>
    <div class="msg-bubble"><div class="typing"><span></span><span></span><span></span></div></div>`;
  el.chatLog.appendChild(wrap);
  el.chatLog.scrollTop = el.chatLog.scrollHeight;
}

function removeTyping() {
  const t = document.getElementById('typingIndicator');
  if (t) t.remove();
}

// ---------------------------------------------------------
// 질문 제출 -> 검색 -> Claude API 호출
// ---------------------------------------------------------
async function onSubmitQuestion(e) {
  e.preventDefault();
  const question = el.chatInput.value.trim();
  if (!question) return;

  if (!state.apiKey) {
    alert('사이드바에 Anthropic API 키를 먼저 입력해주세요.');
    return;
  }
  if (state.documents.length === 0) {
    alert('먼저 폴더를 선택해 인덱싱해주세요.');
    return;
  }

  el.chatInput.value = '';
  el.sendBtn.disabled = true;

  const userMsg = { role: 'user', content: question };
  state.messages.push(userMsg);
  renderMessage(userMsg);

  const topK = parseInt(el.topKInput.value, 10);
  const maxChars = parseInt(el.maxCharsInput.value, 10);
  let candidates = rankFiles(question, topK);
  let scopeNote = '';

  if (candidates.length === 0) {
    // 1순위: 직전 답변이 참고했던 파일 재사용 ("요약해줘" 같은 후속 지시어 대응)
    const lastWithSources = [...state.messages]
      .slice(0, -1) // 방금 push한 이번 질문 제외
      .reverse()
      .find((m) => m.sources && m.sources.length > 0);

    if (lastWithSources) {
      candidates = state.documents.filter((d) =>
        lastWithSources.sources.includes(d.relPath),
      );
    } else {
      // 2순위: 대화 첫 질문부터 키워드가 없는 경우 (예: "요약해줘")
      // -> 범위가 작으면 전체를 요약하고, 크면 API를 부르지 않고 범위를 되물어본다.
      const validDocs = state.documents.filter((d) => d.text && !d.error);
      const estTotalChars = validDocs.reduce(
        (sum, d) => sum + Math.min(d.text.length, maxChars),
        0,
      );
      const FULL_SUMMARY_DOC_LIMIT = 30;
      const FULL_SUMMARY_CHAR_LIMIT = 80000;

      if (validDocs.length === 0) {
        candidates = [];
      } else if (
        validDocs.length <= FULL_SUMMARY_DOC_LIMIT &&
        estTotalChars <= FULL_SUMMARY_CHAR_LIMIT
      ) {
        candidates = validDocs;
        scopeNote = '폴더 내 전체 문서를 기준으로 답변합니다.';
      } else {
        const groups = groupByTopFolder(validDocs);
        const groupLines = Object.entries(groups)
          .sort((a, b) => b[1] - a[1])
          .map(([name, count]) => `- ${name} (${count}개)`)
          .join('\n');
        const msg = {
          role: 'assistant',
          content:
            `인덱싱된 문서가 총 ${validDocs.length}개라 한 번에 전체를 요약하기엔 범위가 넓어요. ` +
            `아래처럼 범위를 좁혀서 다시 질문해주시겠어요?\n\n` +
            `폴더별로 질문하기:\n${groupLines}\n\n` +
            `또는 기간(예: "6월 둘째주"), 특정 키워드(예: "영업팀과의 미팅", "연구 실험 결과")로 질문해도 좋아요.`,
        };
        state.messages.push(msg);
        renderMessage(msg);
        el.sendBtn.disabled = false;
        return;
      }
    }
  }

  if (candidates.length === 0) {
    const msg = {
      role: 'assistant',
      content:
        '인덱싱된 문서가 없거나 텍스트를 추출하지 못했어요. 폴더가 올바르게 인덱싱되었는지 확인해주세요.',
    };
    state.messages.push(msg);
    renderMessage(msg);
    el.sendBtn.disabled = false;
    return;
  }

  const context = buildContext(candidates, maxChars);
  const systemPrompt =
    '당신은 사용자의 로컬 폴더 안 문서를 근거로 질문에 답하는 어시스턴트입니다. ' +
    "아래 제공된 '문서 발췌'만을 근거로 답변하세요. 문서에 없는 내용은 추측하지 말고 모른다고 답하세요. " +
    '답변할 때 어떤 파일을 근거로 했는지 자연스럽게 언급하세요. 한국어로 답변하세요.' +
    (scopeNote ? ` ${scopeNote}` : '') +
    `\n\n[문서 발췌]\n${context}`;

  renderTyping();

  try {
    const history = state.messages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': state.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5',
        max_tokens: 3000,
        system: systemPrompt,
        messages: history,
      }),
    });

    const data = await resp.json();
    removeTyping();

    if (!resp.ok) {
      const errMsg = data?.error?.message || `HTTP ${resp.status}`;
      const msg = {
        role: 'assistant',
        content: `API 호출 중 오류가 발생했어요: ${errMsg}`,
        isError: true,
      };
      state.messages.push(msg);
      renderMessage(msg);
    } else {
      const answer = (data.content || [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('');
      const msg = {
        role: 'assistant',
        content: answer,
        sources: candidates.map((c) => c.relPath),
      };
      state.messages.push(msg);
      renderMessage(msg);
    }
  } catch (err) {
    removeTyping();
    const msg = {
      role: 'assistant',
      content: `네트워크 오류가 발생했어요: ${err.message || err}`,
      isError: true,
    };
    state.messages.push(msg);
    renderMessage(msg);
  } finally {
    el.sendBtn.disabled = false;
  }
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
