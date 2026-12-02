(function () {
  "use strict";

  const DATA = window.QUIZ_DATA;
  if (!DATA) {
    document.body.innerHTML = "<p style='padding:2rem;font-family:sans-serif'>题库数据未加载。</p>";
    return;
  }

  const STORAGE_KEY = "errorAnalysisQuiz.v2";
  const MODE_META = {
    single: { label: "单选题", short: "单选" },
    multi: { label: "多选题", short: "多选" },
    short: { label: "简答题", short: "简答" },
    calc: { label: "计算题", short: "计算" },
  };
  const RECORD_META = {
    seen: { title: "已碰过", empty: "还没有提交过答案的题目。" },
    correct: { title: "判断正确", empty: "还没有处于“判断正确”状态的题目。" },
    wrong: { title: "待复习", empty: "当前没有待复习的题目。" },
    mastered: { title: "已掌握", empty: "还没有手动标记为已掌握的题目。" },
  };

  const choiceQuestions = DATA.questions;
  const shortQuestions = DATA.shortQuestions.map((item) => ({
    ...item,
    type: "简答题",
    section: "简答题复习",
  }));
  const calcQuestions = DATA.calcQuestions || [];
  const allItems = [...choiceQuestions, ...shortQuestions, ...calcQuestions];
  const itemMap = new Map(allItems.map((item) => [item.id, item]));

  const els = {
    board: document.getElementById("board"),
    tabs: Array.from(document.querySelectorAll(".mode-tab")),
    typeRows: Array.from(document.querySelectorAll(".type-row")),
    sectionSelect: document.getElementById("section-select"),
    sizeSelect: document.getElementById("size-select"),
    shuffleToggle: document.getElementById("shuffle-toggle"),
    startButton: document.getElementById("start-button"),
    wrongButton: document.getElementById("wrong-button"),
    wrongCount: document.getElementById("wrong-count"),
    favoriteButton: document.getElementById("favorite-button"),
    favoriteCount: document.getElementById("favorite-count"),
    resetFilters: document.getElementById("reset-filters"),
    clearButton: document.getElementById("clear-button"),
    bookmarkButton: document.getElementById("bookmark-button"),
    masteredButton: document.getElementById("mastered-button"),
    typeTotal: document.getElementById("type-total"),
    crumbMode: document.getElementById("crumb-mode"),
    crumbSection: document.getElementById("crumb-section"),
    globalAnswered: document.getElementById("global-answered"),
    globalAccuracy: document.getElementById("global-accuracy"),
    overallRate: document.getElementById("overall-rate"),
    overallMeter: document.getElementById("overall-meter"),
    overallSeen: document.getElementById("overall-seen"),
    overallCorrect: document.getElementById("overall-correct"),
    overallWrong: document.getElementById("overall-wrong"),
    overallMastered: document.getElementById("overall-mastered"),
    overallStats: Array.from(document.querySelectorAll(".overall-stat")),
    recordsDialog: document.getElementById("records-dialog"),
    recordsTitle: document.getElementById("records-title"),
    recordsSummary: document.getElementById("records-summary"),
    recordsLegend: document.getElementById("records-legend"),
    recordsGrid: document.getElementById("records-grid"),
    exportRecords: document.getElementById("export-records"),
    importRecords: document.getElementById("import-records"),
    importClipboard: document.getElementById("import-clipboard"),
    importRecordsFile: document.getElementById("import-records-file"),
    searchButton: document.getElementById("search-button"),
    searchDialog: document.getElementById("search-dialog"),
    searchClose: document.getElementById("search-close"),
    searchInput: document.getElementById("search-input"),
    searchSummary: document.getElementById("search-summary"),
    searchResults: document.getElementById("search-results"),
    helpButton: document.getElementById("help-button"),
    helpDialog: document.getElementById("help-dialog"),
    toast: document.getElementById("toast"),
  };

  const emptyStore = () => ({
    version: 2,
    settings: {
      mode: "single",
      section: "all",
      size: 20,
      shuffle: true,
    },
    history: {},
    wrongIds: [],
    bookmarks: [],
    mastered: [],
    sequential: {},
    session: null,
  });

  function loadStore() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!parsed || parsed.version !== 2) return emptyStore();
      return {
        ...emptyStore(),
        ...parsed,
        settings: { ...emptyStore().settings, ...(parsed.settings || {}) },
        history: parsed.history || {},
        wrongIds: Array.isArray(parsed.wrongIds) ? parsed.wrongIds : [],
        bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
        mastered: Array.isArray(parsed.mastered) ? parsed.mastered : [],
        sequential:
          parsed.sequential && typeof parsed.sequential === "object"
            ? parsed.sequential
            : {},
      };
    } catch (_) {
      return emptyStore();
    }
  }

  const store = loadStore();
  let saveTimer = null;
  let recordKind = "seen";
  let pendingRestoreNotice = "";

  function saveStore(immediate) {
    const write = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      } catch (_) {
        showToast("浏览器未能保存记录，但本页仍可继续答题。");
      }
    };
    window.clearTimeout(saveTimer);
    if (immediate) {
      write();
    } else {
      saveTimer = window.setTimeout(write, 250);
    }
  }

  function escapeHTML(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function formatQuestionText(value) {
    return String(value).replace(
      /(\d(?:\.\d+)?(?:mm|cm|dm|km|μm|nm|mg|kg|g|Pa|kPa|MPa|mV|V|mA|A|μΩ|Ω|kHz|Hz|℃|%|dB))\s*[,，]\s*(?=[−+]?\d)/g,
      "$1， ",
    );
  }

  function sortLetters(letters) {
    return Array.from(new Set(letters)).sort().join("");
  }

  function shuffle(items) {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function getPool(mode, section, source) {
    let pool;
    if (mode === "short") {
      pool = shortQuestions;
    } else if (mode === "calc") {
      pool = calcQuestions;
    } else {
      const type = MODE_META[mode].label;
      pool = choiceQuestions.filter((item) => item.type === type);
      if (section !== "all") {
        pool = pool.filter((item) => item.section === section);
      }
    }
    if (source === "wrong") {
      const wrong = new Set(store.wrongIds);
      pool = pool.filter(
        (item) => wrong.has(item.id) && !isMastered(item),
      );
    } else if (source === "bookmarked") {
      const bookmarked = new Set(store.bookmarks);
      pool = pool.filter((item) => bookmarked.has(item.id));
    }
    if (source !== "bookmarked") {
      pool = pool.filter(
        (item) => !isMastered(item) && !item.incompleteSource,
      );
    }
    return pool;
  }

  function isMastered(item) {
    return store.mastered.includes(item.id);
  }

  function normalizeSection(section) {
    if (section === "all") return section;
    return DATA.sections.some((entry) => entry.title === section) ? section : "all";
  }

  function makeSession({
    mode,
    section,
    size,
    shuffle: shouldShuffle,
    source,
    resetSequential = false,
  }) {
    let pool = getPool(mode, section, source);
    if (source === "wrong" && pool.length === 0) {
      showToast("这个范围还没有错题。先练一组，系统会自动记录。");
      return null;
    }
    if (source === "bookmarked" && pool.length === 0) {
      showToast("这个范围还没有收藏题。点题目右上角的“收藏”即可加入。");
      return null;
    }
    const ordered = shouldShuffle ? shuffle(pool) : pool;
    const groupSize = Math.max(1, Number(size) || 20);
    const sequenceKey = [mode, section, groupSize, source || "bank"].join("|");
    if (resetSequential) {
      store.sequential[sequenceKey] = 0;
    }
    const start = shouldShuffle
      ? 0
      : (Number(store.sequential[sequenceKey]) || 0) % Math.max(1, ordered.length);
    if (!ordered.length) {
      showToast("这个范围已经没有需要练习的题目了，已掌握的题可从题型题号中主动复习。");
      return null;
    }
    const deck = ordered.slice(start, start + groupSize).map((item) => item.id);
    if (!shouldShuffle && ordered.length) {
      store.sequential[sequenceKey] = (start + groupSize) % ordered.length;
    }
    return {
      mode,
      section: mode === "short" || mode === "calc" ? "all" : section,
      size: Number(size) || 20,
      shuffle: Boolean(shouldShuffle),
      source: source || "bank",
      deck,
      index: 0,
      responses: {},
      finished: false,
    };
  }

  function sessionMatches(session, settings, source) {
    if (!session) return false;
    return (
      session.mode === settings.mode &&
      session.section === settings.section &&
      Number(session.size) === Number(settings.size) &&
      Boolean(session.shuffle) === Boolean(settings.shuffle) &&
      (session.source || "bank") === source &&
      Array.isArray(session.deck) &&
      session.deck.every((id) => itemMap.has(id))
    );
  }

  function startSession(options) {
    const mode = options.mode || store.settings.mode;
    const section =
      mode === "short" || mode === "calc"
        ? "all"
        : normalizeSection(options.section || store.settings.section);
    const size = Number(options.size || store.settings.size);
    const shouldShuffle =
      typeof options.shuffle === "boolean" ? options.shuffle : Boolean(store.settings.shuffle);
    const source = options.source || "bank";
    const session = makeSession({
      mode,
      section,
      size,
      shuffle: shouldShuffle,
      source,
      resetSequential: Boolean(options.resetSequential),
    });
    if (!session) return;
    store.settings = { mode, section, size, shuffle: shouldShuffle };
    store.session = session;
    saveStore(true);
    renderAll();
  }

  function ensureSession() {
    const settings = {
      mode: MODE_META[store.settings.mode] ? store.settings.mode : "single",
      section: normalizeSection(store.settings.section),
      size: [10, 20, 30, 50].includes(Number(store.settings.size))
        ? Number(store.settings.size)
        : 20,
      shuffle: Boolean(store.settings.shuffle),
    };
    store.settings = settings;
    if (!sessionMatches(store.session, settings, (store.session && store.session.source) || "bank")) {
      startSession({ ...settings, source: "bank" });
    } else if (
      !store.session.finished &&
      !itemMap.get(store.session.deck[store.session.index])
    ) {
      startSession({ ...settings, source: "bank" });
    }
  }

  function currentSession() {
    return store.session;
  }

  function currentItem() {
    const session = currentSession();
    if (!session || session.finished) return null;
    return itemMap.get(session.deck[session.index]) || null;
  }

  function getResponse(id, create) {
    const session = currentSession();
    if (!session) return null;
    if (!session.responses[id] && create) {
      session.responses[id] = {};
    }
    return session.responses[id] || null;
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("is-visible");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => {
      els.toast.classList.remove("is-visible");
    }, 2600);
  }

  function populateSections() {
    els.sectionSelect.innerHTML =
      '<option value="all">全部章节</option>' +
      DATA.sections
        .map(
          (entry) =>
            `<option value="${escapeHTML(entry.title)}">${escapeHTML(entry.title)} · ${entry.count}题</option>`
        )
        .join("");
  }

  function syncControls() {
    const { mode, section, size, shuffle: shouldShuffle } = store.settings;
    els.tabs.forEach((tab) => {
      const active = tab.dataset.mode === mode;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-pressed", String(active));
    });
    els.typeRows.forEach((row) => {
      const active = row.dataset.mode === mode;
      row.classList.toggle("is-active", active);
      row.setAttribute("aria-pressed", String(active));
    });
    els.sectionSelect.value = mode === "short" || mode === "calc" ? "all" : section;
    els.sectionSelect.disabled = mode === "short" || mode === "calc";
    els.sizeSelect.value = String(size);
    els.shuffleToggle.checked = Boolean(shouldShuffle);
    els.crumbMode.textContent = MODE_META[mode].label;
    els.crumbSection.textContent =
      mode === "short"
        ? "考点复习"
        : mode === "calc"
          ? "过程题"
        : store.session && store.session.source === "wrong"
          ? "错题重练"
          : store.session && store.session.source === "bookmarked"
            ? "收藏重练"
          : section === "all"
            ? "全部章节"
            : section;
    const source = (store.session && store.session.source) || "bank";
    const pool = getPool(
      mode,
      mode === "short" || mode === "calc" ? "all" : section,
      source,
    );
    els.typeTotal.textContent = `${pool.length} 题${
      source === "wrong" ? " · 错题" : source === "bookmarked" ? " · 收藏" : ""
    }`;
  }

  function recordGroups() {
    const wrongSet = new Set(
      store.wrongIds.filter((id) => itemMap.has(id)),
    );
    const masteredSet = new Set(store.mastered);
    const seen = allItems.filter((item) => {
      const record = store.history[item.id];
      return record && Number(record.attempts) > 0;
    });
    const correct = seen.filter((item) => {
      const record = store.history[item.id];
      return (
        !wrongSet.has(item.id) &&
        Number(record.correct) > 0
      );
    });
    const wrong = allItems.filter((item) => wrongSet.has(item.id));
    const mastered = allItems.filter((item) => masteredSet.has(item.id));
    return { seen, correct, wrong, mastered };
  }

  function recordNumber(item) {
    return `NO. ${String(item.number).padStart(3, "0")}`;
  }

  function renderRecordList(kind = recordKind) {
    const typeMode = kind.startsWith("type:") ? kind.slice(5) : null;
    const sourceMode = kind.startsWith("source:") ? kind.slice(7) : null;
    const meta = typeMode
      ? {
          title: `${MODE_META[typeMode]?.label || "题目"}题号`,
          empty: "这个题型暂时没有题目。",
        }
      : sourceMode === "wrong"
        ? { title: "错题重练题号", empty: "当前没有待复习的错题。" }
        : sourceMode === "bookmarked"
          ? { title: "收藏重练题号", empty: "当前没有收藏的题目。" }
          : RECORD_META[kind];
    let items;
    let doneSet;
    if (typeMode) {
      items =
        typeMode === "short"
          ? shortQuestions
          : typeMode === "calc"
            ? calcQuestions
            : choiceQuestions.filter(
                (item) => item.type === MODE_META[typeMode]?.label,
              );
      doneSet = new Set(
        items
          .filter((item) => Number(store.history[item.id]?.attempts) > 0)
          .map((item) => item.id),
      );
    } else if (sourceMode === "wrong") {
      const wrong = new Set(store.wrongIds);
      items = allItems.filter((item) => wrong.has(item.id));
      doneSet = new Set(items.map((item) => item.id));
    } else if (sourceMode === "bookmarked") {
      const bookmarked = new Set(store.bookmarks);
      items = allItems.filter((item) => bookmarked.has(item.id));
      doneSet = new Set(items.map((item) => item.id));
    } else {
      items = recordGroups()[kind] || [];
      doneSet = new Set(items.map((item) => item.id));
    }
    if (!meta || !els.recordsTitle) return;
    els.recordsTitle.textContent = meta.title;
    if (typeMode) {
      const done = items.filter((item) => doneSet.has(item.id)).length;
      const mastered = items.filter((item) => isMastered(item)).length;
      els.recordsSummary.textContent =
        `共 ${items.length} 题 · 已做 ${done} · 未做 ${items.length - done} · 已掌握 ${mastered}`;
    } else if (sourceMode) {
      els.recordsSummary.textContent =
        `共 ${items.length} 题，点击题号开始连续练习。`;
    } else {
      els.recordsSummary.textContent = `共 ${items.length} 题，点击题号跳转。`;
    }
    if (els.recordsLegend) els.recordsLegend.hidden = !typeMode;
    if (!items.length) {
      els.recordsGrid.innerHTML = `<p class="records-empty">${meta.empty}</p>`;
      return;
    }
    els.recordsGrid.innerHTML = items
      .map((item) => {
        const section =
          item.type === "单选题" || item.type === "多选题"
            ? item.section
            : item.sourcePill || item.type;
        const done = doneSet.has(item.id);
        const mastered = isMastered(item);
        const status = sourceMode
          ? `${sourceMode === "wrong" ? "错题" : "收藏"} · `
          : typeMode
            ? `${done ? "✓ 已做" : "未做"} · `
            : "";
        return `
          <button class="record-jump ${done ? "is-done" : "is-todo"}" type="button" data-jump-id="${escapeHTML(item.id)}" aria-label="${recordNumber(item)}，${done ? "已做" : "未做"}，跳转">
            <b>${recordNumber(item)}</b>
            <small>${status}${mastered ? "✓ 已掌握 · " : ""}${escapeHTML(item.type)} · ${escapeHTML(section)}</small>
          </button>
        `;
      })
      .join("");
  }

  function showRecordDialog(kind) {
    recordKind = kind;
    renderRecordList(kind);
    if (typeof els.recordsDialog.showModal === "function") {
      els.recordsDialog.showModal();
    } else {
      els.recordsDialog.setAttribute("open", "");
    }
  }

  function openRecords(kind) {
    if (!RECORD_META[kind]) return;
    showRecordDialog(kind);
  }

  function openTypeRecords(mode) {
    if (!MODE_META[mode]) return;
    showRecordDialog(`type:${mode}`);
  }

  function openSourceRecords(source) {
    if (!["wrong", "bookmarked"].includes(source)) return;
    showRecordDialog(`source:${source}`);
  }

  function modeForItem(item) {
    if (item.type === "多选题") return "multi";
    if (item.type === "简答题") return "short";
    if (item.type === "计算题") return "calc";
    return "single";
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function searchTerms(query) {
    return String(query)
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }

  function itemSearchFields(item) {
    const fields = [];
    if (item.body) fields.push(item.body);
    if (item.prompt) fields.push(item.prompt);
    if (item.title) fields.push(item.title);
    for (const option of item.options || []) fields.push(option.text);
    if (item.type === "简答题" && item.answer) fields.push(item.answer);
    if (Array.isArray(item.keywords)) fields.push(item.keywords.join(" "));
    return fields;
  }

  function searchItems(query) {
    const terms = searchTerms(query);
    if (!terms.length) return [];
    return allItems
      .map((item) => {
        const fields = itemSearchFields(item);
        const haystack = fields.join("\n").toLowerCase();
        if (!terms.every((term) => haystack.includes(term))) return null;
        const source =
          fields.find((field) => field.toLowerCase().includes(terms[0])) ||
          fields[0] ||
          "";
        const lower = source.toLowerCase();
        const hit = lower.indexOf(terms[0]);
        const start = Math.max(0, hit - 32);
        let snippet = source.slice(start, start + 120);
        if (start > 0) snippet = `…${snippet}`;
        if (start + 120 < source.length) snippet += "…";
        return { item, snippet };
      })
      .filter(Boolean);
  }

  function highlightSearchText(text, terms) {
    if (!terms.length) return escapeHTML(text);
    const pattern = new RegExp(
      `(${terms.map(escapeRegExp).join("|")})`,
      "gi",
    );
    return String(text)
      .split(pattern)
      .map((part, index) =>
        index % 2 ? `<mark>${escapeHTML(part)}</mark>` : escapeHTML(part),
      )
      .join("");
  }

  function renderSearchResults(query) {
    const terms = searchTerms(query);
    if (!terms.length) {
      els.searchSummary.textContent = "输入关键词开始搜索";
      els.searchResults.innerHTML = "";
      return;
    }
    const matches = searchItems(query);
    els.searchSummary.textContent = matches.length
      ? `找到 ${matches.length} 道题${matches.length > 80 ? "，显示前 80 道" : ""}`
      : `没有找到包含“${query.trim()}”的题目`;
    if (!matches.length) {
      els.searchResults.innerHTML =
        '<p class="search-empty">换个关键词试试，例如“不确定度”“格拉布斯”“修约”。</p>';
      return;
    }
    els.searchResults.innerHTML = matches
      .slice(0, 80)
      .map(({ item, snippet }) => {
        const status = item.incompleteSource
          ? "数据缺失"
          : isMastered(item)
            ? "已掌握"
            : store.wrongIds.includes(item.id)
              ? "待复习"
              : "";
        return `
          <button class="search-result" type="button" data-search-id="${escapeHTML(item.id)}">
            <span class="search-result-head">
              <b>${recordNumber(item)}</b>
              <small>${escapeHTML(item.type)}${item.section ? ` · ${escapeHTML(item.section)}` : ""}${status ? ` · ${status}` : ""}</small>
            </span>
            <p>${highlightSearchText(snippet, terms)}</p>
          </button>
        `;
      })
      .join("");
  }

  function openSearch() {
    if (!els.searchDialog) return;
    renderSearchResults(els.searchInput.value);
    if (typeof els.searchDialog.showModal === "function") {
      els.searchDialog.showModal();
    } else {
      els.searchDialog.setAttribute("open", "");
    }
    window.setTimeout(() => {
      els.searchInput.focus();
      els.searchInput.select();
    }, 30);
  }

  function jumpToRecord(id, kindOverride) {
    const jumpKind = kindOverride || recordKind;
    const item = itemMap.get(id);
    if (!item) {
      showToast("这道题已不在当前题库中。");
      return;
    }
    const mode =
      item.type === "单选题"
        ? "single"
        : item.type === "多选题"
          ? "multi"
          : item.type === "简答题"
            ? "short"
            : "calc";
    const section =
      mode === "short" || mode === "calc" ? "all" : item.section;
    let groupSource = "bank";
    let pool;
    if (jumpKind === "wrong" || jumpKind === "source:wrong") {
      groupSource = "wrong";
      const wrong = new Set(store.wrongIds);
      pool = allItems.filter((question) => wrong.has(question.id));
    } else if (jumpKind === "source:bookmarked") {
      groupSource = "bookmarked";
      const bookmarked = new Set(store.bookmarks);
      pool = allItems.filter((question) => bookmarked.has(question.id));
    } else {
      pool =
        mode === "short"
          ? shortQuestions
          : mode === "calc"
            ? calcQuestions
            : choiceQuestions.filter((question) => question.type === item.type);
    }
    pool = pool.slice().sort((left, right) => left.number - right.number);
    const groupSize = Math.max(1, Number(store.settings.size) || 20);
    const poolIndex = Math.max(
      0,
      pool.findIndex((question) => question.id === id),
    );
    const deck = pool.length
      ? Array.from(
          { length: Math.min(groupSize, pool.length) },
          (_, offset) => pool[(poolIndex + offset) % pool.length].id,
        )
      : [id];
    if (pool.length) {
      const sequenceMode = groupSource === "bank" ? mode : "all";
      const sequenceKey = [
        sequenceMode,
        "all",
        groupSize,
        groupSource,
      ].join("|");
      store.sequential[sequenceKey] =
        (poolIndex + deck.length) % pool.length;
    }
    const prior = store.session && store.session.responses
      ? store.session.responses[id]
      : null;
    store.settings = {
      ...store.settings,
      mode,
      section: "all",
      shuffle: false,
    };
    store.session = {
      mode,
      section: "all",
      size: groupSize,
      shuffle: false,
      source: groupSource,
      deck,
      index: 0,
      responses: prior ? { [id]: prior } : {},
      finished: false,
    };
    if (els.recordsDialog.open) els.recordsDialog.close();
    saveStore(true);
    renderAll();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startSourceSession(source) {
    const sourceIds = new Set(
      source === "wrong" ? store.wrongIds : store.bookmarks,
    );
    const pool = allItems
      .filter(
        (item) =>
          sourceIds.has(item.id) &&
          (source === "bookmarked" || !isMastered(item)),
      )
      .slice()
      .sort((left, right) => left.number - right.number);
    if (!pool.length) {
      showToast(
        source === "wrong"
          ? "当前没有待复习的错题。"
          : "当前没有收藏的题目。",
      );
      return;
    }
    const groupSize = Math.max(1, Number(store.settings.size) || 20);
    const sequenceKey = ["all", "all", groupSize, source].join("|");
    const start =
      (Number(store.sequential[sequenceKey]) || 0) % pool.length;
    const deck = Array.from(
      { length: Math.min(groupSize, pool.length) },
      (_, offset) => pool[(start + offset) % pool.length].id,
    );
    store.sequential[sequenceKey] = (start + deck.length) % pool.length;
    const first = itemMap.get(deck[0]);
    const mode =
      first?.type === "多选题"
        ? "multi"
        : first?.type === "简答题"
          ? "short"
          : first?.type === "计算题"
            ? "calc"
            : "single";
    store.settings = {
      ...store.settings,
      mode,
      section: "all",
      size: groupSize,
      shuffle: false,
    };
    store.session = {
      mode,
      section: "all",
      size: groupSize,
      shuffle: false,
      source,
      deck,
      index: 0,
      responses: {},
      finished: false,
    };
    saveStore(true);
    renderAll();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderGlobalStats() {
    const groups = recordGroups();
    const seen = groups.seen.length;
    const accuracy = seen
      ? Math.round((groups.correct.length / seen) * 100)
      : 0;
    const coverage = Math.round((seen / allItems.length) * 100);

    els.globalAnswered.textContent = String(seen);
    els.globalAccuracy.textContent = seen ? `${accuracy}%` : "—";
    els.overallRate.textContent = `${accuracy}%`;
    els.overallMeter.style.width = `${coverage}%`;
    els.overallSeen.textContent = String(seen);
    els.overallCorrect.textContent = String(groups.correct.length);
    els.overallWrong.textContent = String(groups.wrong.length);
    if (els.overallMastered) {
      els.overallMastered.textContent = String(groups.mastered.length);
    }
    els.wrongCount.textContent = String(groups.wrong.length);
    els.favoriteCount.textContent = String(store.bookmarks.length);
    if (els.recordsDialog && els.recordsDialog.open) {
      renderRecordList(recordKind);
    }
  }

  function renderBookmark() {
    const item = currentItem();
    const active = Boolean(item && store.bookmarks.includes(item.id));
    els.bookmarkButton.disabled = !item;
    els.bookmarkButton.setAttribute("aria-pressed", String(active));
    els.bookmarkButton.setAttribute("aria-label", active ? "取消收藏本题" : "收藏本题");
    const label = els.bookmarkButton.querySelector("span");
    if (label) label.textContent = active ? "已收藏" : "收藏";
    if (els.masteredButton) {
      const mastered = Boolean(item && store.mastered.includes(item.id));
      els.masteredButton.disabled = !item;
      els.masteredButton.setAttribute("aria-pressed", String(mastered));
      els.masteredButton.setAttribute(
        "aria-label",
        mastered ? "取消已掌握，恢复练习" : "标记本题已掌握",
      );
      const label = els.masteredButton.querySelector("span");
      if (label) label.textContent = mastered ? "已掌握" : "掌握";
    }
  }

  function navHTML() {
    const session = currentSession();
    if (!session) return "";
    const position = session.index + 1;
    const total = session.deck.length;
    const finished = session.finished;
    const answered = Object.values(session.responses).filter((response) => {
      if (typeof response.selfCorrect === "boolean") return true;
      return Boolean(response.submitted);
    }).length;
    return `
      <div class="nav-row">
        <button class="nav-button" id="prev-button" type="button" ${finished || position <= 1 ? "disabled" : ""}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5"></path><path d="m10 17-5-5 5-5"></path></svg>
          上一题
        </button>
        <div class="nav-position">
          <span>${finished ? "本组结束" : `第 ${position} / ${total} 题 · 已答 ${answered}`}</span>
          <div class="progress"><i style="width:${finished ? 100 : (position / total) * 100}%"></i></div>
        </div>
        <button class="nav-button" id="next-button" type="button" ${finished ? "disabled" : ""}>
          ${position === total ? "完成本组" : "下一题"}
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"></path><path d="m14 7 5 5-5 5"></path></svg>
        </button>
      </div>
    `;
  }

  function feedbackHTML(item, response) {
    if (!response || (!response.submitted && !response.peeked)) return "";
    const selected = sortLetters(response.selected || []);
    const answerSet = new Set(item.answer.split(""));
    const answerTexts = item.options
      .filter((option) => answerSet.has(option.letter))
      .map((option) => `${option.letter}. ${option.text}`)
      .join("　");

    if (response.peeked && !response.submitted) {
      return `
        <div class="feedback peek">
          <div class="feedback-heading">
            <span class="feedback-icon" aria-hidden="true">i</span>
            <strong>答案已展开</strong>
          </div>
          <p>本题未计分。先看标准答案，再对照解析理解每个选项。</p>
          <div class="answer-line">
            <span>${escapeHTML(item.answerLabel)}</span>
            <b>${escapeHTML(item.answer)}</b>
          </div>
          <p>${escapeHTML(answerTexts)}</p>
          <div class="explanation-box">
            <span>解析</span>
            <p>${escapeHTML(item.explanation || "逐项对照题干限定条件，找出与规则一致的选项。")}</p>
          </div>
        </div>
      `;
    }

    const correct = selected === item.answer;
    const selectedSet = new Set(selected.split(""));
    const extra = Array.from(selectedSet).filter((letter) => !answerSet.has(letter));
    const missing = Array.from(answerSet).filter((letter) => !selectedSet.has(letter));
    let grade = "bad";
    let title = "判断错误";
    let detail = `你选了 ${selected || "无"}，正确答案是 ${item.answer}。`;

    if (correct) {
      grade = "good";
      title = "判断正确";
      detail = "选项与标准答案完全一致。";
    } else if (missing.length && !extra.length) {
      grade = "partial";
      title = "少选了";
      detail = `你选了 ${selected}，还差 ${missing.join("、")}。多选题需要全部选对。`;
    } else if (extra.length) {
      detail = `你选了 ${selected}，其中 ${extra.join("、")} 不属于正确答案。标准答案为 ${item.answer}。`;
    }

    return `
      <div class="feedback ${grade}">
        <div class="feedback-heading">
          <span class="feedback-icon" aria-hidden="true">${correct ? "✓" : grade === "partial" ? "!" : "×"}</span>
          <strong>${title}</strong>
        </div>
        <p>${escapeHTML(detail)}</p>
        <div class="answer-line">
          <span>${escapeHTML(item.answerLabel)}</span>
          <b>${escapeHTML(item.answer)}</b>
        </div>
        <p>${escapeHTML(answerTexts)}</p>
        <div class="explanation-box">
          <span>解析</span>
          <p>${escapeHTML(item.explanation || "逐项对照题干限定条件，找出与规则一致的选项。")}</p>
        </div>
      </div>
    `;
  }

  function choiceBoardHTML(item, response) {
    const session = currentSession();
    const selected = new Set((response && response.selected) || []);
    const submitted = Boolean(response && response.submitted);
    const peeked = Boolean(response && response.peeked && !submitted);
    const revealed = submitted || peeked;
    const answerSet = new Set(item.answer.split(""));
    const wrongSelection = submitted && sortLetters([...selected]) !== item.answer;
    const options = item.options
      .map((option) => {
        const isSelected = selected.has(option.letter);
        const isCorrect = revealed && answerSet.has(option.letter);
        const isWrong = submitted && isSelected && !answerSet.has(option.letter);
        const isMissed = submitted && wrongSelection && answerSet.has(option.letter) && !isSelected;
        const classes = [
          "option-button",
          isSelected && !revealed ? "is-selected" : "",
          isCorrect && revealed ? "is-correct" : "",
          isWrong ? "is-wrong" : "",
          isMissed ? "is-missed" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `
          <button
            class="${classes}"
            type="button"
            data-letter="${option.letter}"
            aria-pressed="${isSelected}"
            ${revealed ? "disabled" : ""}
          >
            <span class="option-letter">${option.letter}</span>
            <span class="option-copy">${escapeHTML(option.text)}</span>
            <span class="option-indicator" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"></path></svg>
            </span>
          </button>
        `;
      })
      .join("");
    const hint = peeked
      ? "本题未计分。答案和解析已展开。"
      : submitted
      ? response.correct
        ? "答案已记录。可以继续下一题。"
        : "本题已加入错题重练。对照答案看一遍，再继续。"
      : item.type === "单选题"
        ? "选一个最符合题意的答案。"
        : "可选多个选项；全部选对才算正确。";
    return `
      <article class="question-card" data-index="${String(session.index + 1).padStart(2, "0")}">
        <div class="question-meta">
          <span class="question-number">NO. ${String(item.number).padStart(3, "0")}</span>
          <span class="type-pill">${escapeHTML(item.type)}</span>
          <span class="source-pill">${escapeHTML(item.section)}</span>
          ${response && response.submitted ? `<span class="status-pill">${response.correct ? "已答对" : "待复习"}</span>` : peeked ? `<span class="status-pill">已看答案</span>` : ""}
        </div>
        <h2 class="question-text">${escapeHTML(formatQuestionText(item.body))}</h2>
        <div class="options-grid" role="${item.type === "多选题" ? "group" : "radiogroup"}" aria-label="选项">
          ${options}
        </div>
        <div class="action-row">
          <p class="selection-hint">${hint}</p>
          ${
            revealed
              ? ""
              : `<div class="action-buttons">
                  <button class="ghost-button" id="peek-answer" type="button">直接看答案</button>
                  <button class="submit-button" id="submit-answer" type="button" ${selected.size ? "" : "disabled"}>提交答案</button>
                </div>`
          }
        </div>
        ${feedbackHTML(item, response)}
      </article>
      ${navHTML()}
    `;
  }

  function normalizeForKeywords(text) {
    return String(text)
      .toLowerCase()
      .replace(/[\s，。；：、,.!！?？（）()\[\]【】“”"'‘’`·—\-_/]/g, "");
  }

  function keywordResult(item, text) {
    const normalized = normalizeForKeywords(text);
    return item.keywords.map((keyword) => {
      const variants = String(keyword)
        .split("|")
        .map((part) => normalizeForKeywords(part))
        .filter(Boolean);
      const hit = Boolean(normalized) && variants.some((part) => normalized.includes(part));
      return { keyword, hit };
    });
  }

  function shortReferenceHTML(item, response) {
    if (!response || !response.revealed) return "";
    const results = keywordResult(item, response.text || "");
    const hits = results.filter((entry) => entry.hit).length;
    const percent = results.length ? Math.round((hits / results.length) * 100) : 0;
    const marked = typeof response.selfCorrect === "boolean";
    return `
      <section class="reference-panel is-open" aria-label="参考答案与关键词">
        <h3>参考答案</h3>
        <p class="reference-answer">${escapeHTML(item.answer)}</p>
        <div class="coverage-row">
          <span>关键词覆盖</span>
          <b>${hits} / ${results.length} · ${percent}%</b>
        </div>
        <div class="coverage-meter" aria-hidden="true"><span style="width:${percent}%"></span></div>
        <ul class="keyword-list">
          ${results
            .map(
              (entry) =>
                `<li class="${entry.hit ? "is-hit" : ""}">${entry.hit ? "✓ " : ""}${escapeHTML(entry.keyword)}</li>`
            )
            .join("")}
        </ul>
        <div class="self-check">
          <span>关键词只是提示，不代替人工判断。请自行标记。</span>
          <button class="self-button ${response.selfCorrect === true ? "is-yes" : ""}" id="self-yes" type="button" ${response.selfCorrect === true ? "disabled" : ""}>我已掌握</button>
          <button class="self-button ${response.selfCorrect === false ? "is-no" : ""}" id="self-no" type="button" ${response.selfCorrect === false ? "disabled" : ""}>需要复习</button>
        </div>
        ${marked ? `<p class="selection-hint" style="margin-top:12px">本题已标记为“${response.selfCorrect ? "掌握" : "需要复习"}”。</p>` : ""}
      </section>
    `;
  }

  function shortBoardHTML(item, response) {
    const session = currentSession();
    const text = (response && response.text) || "";
    const status = typeof (response && response.selfCorrect) === "boolean"
      ? response.selfCorrect
        ? "已掌握"
        : "待复习"
      : "";
    return `
      <article class="question-card" data-index="${String(session.index + 1).padStart(2, "0")}">
        <div class="question-meta">
          <span class="question-number">NO. ${String(item.number).padStart(3, "0")}</span>
          <span class="type-pill">简答题</span>
            <span class="source-pill">${escapeHTML(item.sourcePill || "考点复习")}</span>
          ${status ? `<span class="status-pill">${status}</span>` : ""}
        </div>
        <h2 class="question-text">${escapeHTML(formatQuestionText(item.prompt))}</h2>
        <div class="short-setup">
          <div class="short-note">
            <span aria-hidden="true">✎</span>
            <span>先用自己的话作答，再展开参考答案。系统只统计关键词覆盖，不会因措辞不同直接判错。</span>
          </div>
          <div class="short-input-wrap">
            <textarea
              class="short-input"
              id="short-answer"
              placeholder="在这里写答案要点……"
              aria-label="简答题作答区"
            >${escapeHTML(text)}</textarea>
            <span class="char-count" id="char-count">${text.length} 字</span>
          </div>
          <div class="short-actions">
            <button class="submit-button" id="reveal-answer" type="button">
              ${response && response.revealed ? "重新对照" : "直接看答案"}
            </button>
            <button class="ghost-button" id="clear-short" type="button">清空本题</button>
          </div>
        </div>
        ${shortReferenceHTML(item, response)}
      </article>
      ${navHTML()}
    `;
  }

  function calcTableHTML(table) {
    if (!table) return "";
    return `
      <div class="calc-table-wrap">
        <h3>${escapeHTML(table.title)}<span class="table-swipe-hint">左右滑动查看</span></h3>
        <div class="calc-table-scroll">
          <table class="calc-table">
            <thead>
              <tr>${table.headers.map((header) => `<th>${escapeHTML(header)}</th>`).join("")}</tr>
            </thead>
            <tbody>
              ${table.rows
                .map(
                  (row) =>
                    `<tr>${row.map((cell) => `<td>${escapeHTML(cell)}</td>`).join("")}</tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function calcReferenceHTML(item, response) {
    if (!response || !response.revealed) return "";
    const results = keywordResult(item, response.text || "");
    const hits = results.filter((entry) => entry.hit).length;
    const percent = results.length ? Math.round((hits / results.length) * 100) : 0;
    const marked = typeof response.selfCorrect === "boolean";
    return `
      <section class="reference-panel is-open calc-reference" aria-label="计算题参考解答">
        <h3>参考解答</h3>
        <div class="calc-steps">
          ${item.steps
            .map(
              (step) => `
                <article class="calc-step">
                  <h4>${escapeHTML(step.title)}</h4>
                  <p>${escapeHTML(step.body)}</p>
                  ${(step.formulas || [])
                    .map((formula) => `<div class="calc-formula">${escapeHTML(formula)}</div>`)
                    .join("")}
                </article>
              `
            )
            .join("")}
        </div>
        ${calcTableHTML(item.resultTable)}
        <div class="calc-final">
          <span>最终结果</span>
          <p>${escapeHTML(item.final)}</p>
        </div>
        <p class="calc-source">${escapeHTML(item.sourceNote || "")}</p>
        <div class="coverage-row">
          <span>关键词覆盖</span>
          <b>${hits} / ${results.length} · ${percent}%</b>
        </div>
        <div class="coverage-meter" aria-hidden="true"><span style="width:${percent}%"></span></div>
        <ul class="keyword-list">
          ${results
            .map(
              (entry) =>
                `<li class="${entry.hit ? "is-hit" : ""}">${entry.hit ? "✓ " : ""}${escapeHTML(entry.keyword)}</li>`
            )
            .join("")}
        </ul>
        <div class="self-check">
          <span>计算过程可自行核对；关键词只作提示。</span>
          <button class="self-button ${response.selfCorrect === true ? "is-yes" : ""}" id="self-yes" type="button" ${response.selfCorrect === true ? "disabled" : ""}>我已掌握</button>
          <button class="self-button ${response.selfCorrect === false ? "is-no" : ""}" id="self-no" type="button" ${response.selfCorrect === false ? "disabled" : ""}>需要复习</button>
        </div>
        ${marked ? `<p class="selection-hint" style="margin-top:12px">本题已标记为“${response.selfCorrect ? "掌握" : "需要复习"}”。</p>` : ""}
      </section>
    `;
  }

  function calcBoardHTML(item, response) {
    const session = currentSession();
    const text = (response && response.text) || "";
    const status =
      typeof (response && response.selfCorrect) === "boolean"
        ? response.selfCorrect
          ? "已掌握"
          : "待复习"
        : "";
    return `
      <article class="question-card calc-card" data-index="${String(session.index + 1).padStart(2, "0")}">
        <div class="question-meta">
          <span class="question-number">NO. ${String(item.number).padStart(3, "0")}</span>
          <span class="type-pill">计算题</span>
          <span class="source-pill">${escapeHTML(item.sourcePill || "不确定度评定")}</span>
          ${status ? `<span class="status-pill">${status}</span>` : ""}
        </div>
        <h2 class="question-text calc-title">${escapeHTML(item.title)}</h2>
        <p class="calc-prompt">${escapeHTML(formatQuestionText(item.prompt))}</p>
        <div class="calc-givens">
          <h3>已知条件与假设</h3>
          <ul>${item.givens.map((given) => `<li>${escapeHTML(given)}</li>`).join("")}</ul>
        </div>
        ${calcTableHTML(item.dataTable)}
        <div class="calc-subquestions">
          <h3>要求</h3>
          <ol>${item.subQuestions.map((question) => `<li>${escapeHTML(question)}</li>`).join("")}</ol>
        </div>
        <div class="short-setup">
          <div class="short-note">
            <span aria-hidden="true">∑</span>
            <span>先写公式和关键中间值，再展开完整解答。数值按原表计算，最终结果按不确定度报告规则修约。</span>
          </div>
          <div class="short-input-wrap">
            <textarea
              class="short-input"
              id="short-answer"
              placeholder="写公式、代入过程和最终结果……"
              aria-label="计算题作答区"
            >${escapeHTML(text)}</textarea>
            <span class="char-count" id="char-count">${text.length} 字</span>
          </div>
          <div class="short-actions">
            <button class="submit-button" id="reveal-answer" type="button">
              ${response && response.revealed ? "重新对照" : "直接看答案"}
            </button>
            <button class="ghost-button" id="clear-short" type="button">清空本题</button>
          </div>
        </div>
        ${calcReferenceHTML(item, response)}
      </article>
      ${navHTML()}
    `;
  }

  function renderEmpty() {
    els.board.innerHTML = `
      <div class="empty-state">
        <span class="empty-symbol">20</span>
        <h2>准备一组新题</h2>
        <p>从左侧选择题型与范围，点“抽一组开始”。</p>
      </div>
    `;
  }

  function sessionStats() {
    const session = currentSession();
    if (!session) {
      return { answered: 0, correct: 0, unanswered: 0, rate: 0, wrongIds: [] };
    }
    let answered = 0;
    let correct = 0;
    const wrongIds = [];
    session.deck.forEach((id) => {
      const response = session.responses[id];
      if (!response) return;
      if (typeof response.selfCorrect === "boolean") {
        answered += 1;
        if (response.selfCorrect) correct += 1;
        else wrongIds.push(id);
        return;
      }
      if (response.submitted) {
        answered += 1;
        if (response.correct) correct += 1;
        else wrongIds.push(id);
      }
    });
    return {
      answered,
      correct,
      unanswered: session.deck.length - answered,
      rate: answered ? Math.round((correct / answered) * 100) : 0,
      wrongIds,
    };
  }

  function summaryHTML() {
    const session = currentSession();
    const stats = sessionStats();
    const repeatLabel =
      session.source === "wrong"
        ? "再来一组错题"
        : session.source === "bookmarked"
          ? "再来一组收藏"
          : "再来一组";
    const title =
      stats.rate >= 85
        ? "这组题，稳。"
        : stats.rate >= 65
          ? "基础在，错点再收一遍。"
          : "先看错题，再抽一组。";
    const detail =
      stats.answered === 0
        ? "本组还没有作答记录。可以直接重开，或回到题库继续。"
        : `共作答 ${stats.answered} 题，判断正确 ${stats.correct} 题，尚有 ${stats.unanswered} 题未答。错题已自动进入“错题重练”。`;
    return `
      <article class="summary-card">
        <div class="summary-grid">
          <div class="summary-copy">
            <p class="summary-kicker">Group complete</p>
            <h2>${title}</h2>
            <p>${detail}</p>
            <div class="summary-numbers">
              <div><b>${stats.answered}</b><span>已作答</span></div>
              <div><b>${stats.correct}</b><span>判断正确</span></div>
              <div><b>${stats.unanswered}</b><span>未作答</span></div>
            </div>
            <div class="summary-actions">
              <button class="primary-button" id="again-button" type="button">${repeatLabel}</button>
              ${
                stats.wrongIds.length
                  ? `<button class="secondary-button" id="session-wrong-button" type="button">重练本组错题 <span>${stats.wrongIds.length}</span></button>`
                  : ""
              }
              <button class="ghost-button" id="empty-button" type="button">回到题库设置</button>
            </div>
          </div>
          <div class="score-seal" aria-label="本组正确率 ${stats.rate}%">
            <strong>${stats.rate}%</strong>
            <span>本组正确率</span>
          </div>
        </div>
      </article>
    `;
  }

  function renderBoard() {
    const session = currentSession();
    if (!session) {
      renderEmpty();
      renderBookmark();
      return;
    }
    if (session.finished) {
      els.board.innerHTML = summaryHTML();
      renderBookmark();
      return;
    }
    const item = currentItem();
    if (!item) {
      renderEmpty();
      return;
    }
    const response = getResponse(item.id, true) || {};
    if (item.type === "简答题") {
      els.board.innerHTML = shortBoardHTML(item, response);
    } else if (item.type === "计算题") {
      els.board.innerHTML = calcBoardHTML(item, response);
    } else {
      els.board.innerHTML = choiceBoardHTML(item, response);
    }
    renderBookmark();
    saveStore(false);
  }

  function renderAll() {
    syncControls();
    renderGlobalStats();
    renderBoard();
  }

  function recordAttempt(item, correct) {
    const record = store.history[item.id] || { attempts: 0, correct: 0 };
    record.attempts += 1;
    if (correct) record.correct += 1;
    store.history[item.id] = record;
    const wrong = new Set(store.wrongIds);
    if (correct) wrong.delete(item.id);
    else wrong.add(item.id);
    store.wrongIds = Array.from(wrong);
  }

  function submitChoice() {
    const item = currentItem();
    if (!item || item.type === "简答题") return;
    const response = getResponse(item.id, true);
    if (!response || response.submitted) return;
    const selected = sortLetters(response.selected || []);
    if (!selected) {
      showToast("先选至少一个选项。");
      return;
    }
    const correct = selected === item.answer;
    response.selected = selected.split("");
    response.submitted = true;
    response.correct = correct;
    response.selectedAt = Date.now();
    recordAttempt(item, correct);
    saveStore(true);
    renderAll();
    if (correct) {
      showToast("判断正确。");
    } else {
      showToast("已记入错题本。");
    }
  }

  function peekAnswer() {
    const item = currentItem();
    if (!item || !["单选题", "多选题"].includes(item.type)) return;
    const response = getResponse(item.id, true);
    if (!response || response.submitted) return;
    response.peeked = true;
    response.revealedAt = Date.now();
    saveStore(true);
    renderBoard();
    showToast("答案已展开，本题不计分。");
  }

  function toggleOption(letter) {
    const item = currentItem();
    if (!item || !["单选题", "多选题"].includes(item.type)) return;
    const response = getResponse(item.id, true);
    if (!response || response.submitted) return;
    const selected = new Set(response.selected || []);
    if (item.type === "单选题") {
      selected.clear();
      selected.add(letter);
    } else if (selected.has(letter)) {
      selected.delete(letter);
    } else {
      selected.add(letter);
    }
    response.selected = Array.from(selected).sort();
    saveStore(false);
    renderBoard();
  }

  function navigate(delta) {
    const session = currentSession();
    if (!session || session.finished) return;
    if (delta > 0 && session.index === session.deck.length - 1) {
      session.finished = true;
      saveStore(true);
      renderAll();
      return;
    }
    const next = Math.max(0, Math.min(session.deck.length - 1, session.index + delta));
    if (next === session.index) return;
    session.index = next;
    saveStore(true);
    renderAll();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function revealShortAnswer() {
    const item = currentItem();
    if (!item || !["简答题", "计算题"].includes(item.type)) return;
    const response = getResponse(item.id, true);
    const textarea = document.getElementById("short-answer");
    if (textarea) response.text = textarea.value;
    response.revealed = true;
    saveStore(true);
    renderBoard();
  }

  function markShort(correct) {
    const item = currentItem();
    if (!item || !["简答题", "计算题"].includes(item.type)) return;
    const response = getResponse(item.id, true);
    const textarea = document.getElementById("short-answer");
    if (textarea) response.text = textarea.value;
    response.revealed = true;
    const previous = response.selfCorrect;
    response.selfCorrect = correct;

    const record = store.history[item.id] || { attempts: 0, correct: 0 };
    if (typeof previous !== "boolean") {
      record.attempts += 1;
      if (correct) record.correct += 1;
    } else if (previous !== correct) {
      record.correct += correct ? 1 : -1;
      record.correct = Math.max(0, record.correct);
    }
    store.history[item.id] = record;
    const wrong = new Set(store.wrongIds);
    if (correct) wrong.delete(item.id);
    else wrong.add(item.id);
    store.wrongIds = Array.from(wrong);
    saveStore(true);
    renderAll();
    showToast(correct ? "已标记掌握。" : "已加入错题重练。");
  }

  function toggleBookmark() {
    const item = currentItem();
    if (!item) return;
    const bookmarks = new Set(store.bookmarks);
    if (bookmarks.has(item.id)) {
      bookmarks.delete(item.id);
      showToast("已取消收藏。");
    } else {
      bookmarks.add(item.id);
      showToast("已收藏本题。");
    }
    store.bookmarks = Array.from(bookmarks);
    saveStore(true);
    renderBookmark();
  }

  function toggleMastered() {
    const item = currentItem();
    if (!item) return;
    const mastered = new Set(store.mastered);
    if (mastered.has(item.id)) {
      mastered.delete(item.id);
      showToast("已恢复为需要练习。");
    } else {
      mastered.add(item.id);
      store.wrongIds = store.wrongIds.filter((id) => id !== item.id);
      showToast("已标记掌握，之后自动抽题会跳过。");
    }
    store.mastered = Array.from(mastered);
    renderGlobalStats();
    saveStore(true);
    renderBookmark();
  }

  function bindBoardEvents() {
    els.board.addEventListener("click", (event) => {
      const option = event.target.closest("[data-letter]");
      if (option) {
        toggleOption(option.dataset.letter);
        return;
      }
      if (event.target.closest("#submit-answer")) {
        submitChoice();
        return;
      }
      if (event.target.closest("#peek-answer")) {
        peekAnswer();
        return;
      }
      if (event.target.closest("#prev-button")) {
        navigate(-1);
        return;
      }
      if (event.target.closest("#next-button")) {
        navigate(1);
        return;
      }
      if (event.target.closest("#reveal-answer")) {
        revealShortAnswer();
        return;
      }
      if (event.target.closest("#self-yes")) {
        markShort(true);
        return;
      }
      if (event.target.closest("#self-no")) {
        markShort(false);
        return;
      }
      if (event.target.closest("#clear-short")) {
        const item = currentItem();
        if (!item) return;
        const response = getResponse(item.id, true);
        response.text = "";
        response.revealed = false;
        response.selfCorrect = null;
        saveStore(true);
        renderBoard();
        const textarea = document.getElementById("short-answer");
        if (textarea) textarea.focus();
        return;
      }
      if (event.target.closest("#again-button")) {
        const source = currentSession()?.source || "bank";
        if (source === "wrong" || source === "bookmarked") {
          startSourceSession(source);
        } else {
          startSession({
            ...store.settings,
            source: "bank",
          });
        }
        return;
      }
      if (event.target.closest("#session-wrong-button")) {
        const session = currentSession();
        const stats = sessionStats();
        const wrongSet = new Set(stats.wrongIds);
        const wrongItems = session.deck
          .filter((id) => wrongSet.has(id))
          .map((id) => itemMap.get(id))
          .filter(Boolean);
        if (!wrongItems.length) {
          showToast("本组没有错题。");
          return;
        }
        store.session = {
          ...session,
          source: "wrong",
          deck: wrongItems.map((item) => item.id),
          index: 0,
          responses: {},
          finished: false,
        };
        saveStore(true);
        renderAll();
        return;
      }
      if (event.target.closest("#empty-button")) {
        store.session = null;
        saveStore(true);
        renderAll();
      }
    });

    els.board.addEventListener("input", (event) => {
      if (!event.target.matches("#short-answer")) return;
      const item = currentItem();
      if (!item || item.type !== "简答题") return;
      const response = getResponse(item.id, true);
      response.text = event.target.value;
      const count = document.getElementById("char-count");
      if (count) count.textContent = `${event.target.value.length} 字`;
      saveStore(false);
    });
  }

  function selectMode(mode) {
    if (!MODE_META[mode]) return;
    startSession({
      mode,
      section:
        mode === "short" || mode === "calc" ? "all" : store.settings.section,
      size: store.settings.size,
      shuffle: store.settings.shuffle,
      source: "bank",
        resetSequential: true,
    });
  }

  function bindControls() {
    els.tabs.forEach((tab) => tab.addEventListener("click", () => selectMode(tab.dataset.mode)));
    els.typeRows.forEach((row) =>
      row.addEventListener("click", () => openTypeRecords(row.dataset.mode))
    );

    els.sectionSelect.addEventListener("change", () => {
      startSession({
        mode: store.settings.mode,
        section: els.sectionSelect.value,
        size: store.settings.size,
        shuffle: store.settings.shuffle,
        source: "bank",
        resetSequential: true,
      });
    });

    els.sizeSelect.addEventListener("change", () => {
      startSession({
        mode: store.settings.mode,
        section: store.settings.section,
        size: Number(els.sizeSelect.value),
        shuffle: store.settings.shuffle,
        source: "bank",
        resetSequential: true,
      });
    });

    els.shuffleToggle.addEventListener("change", () => {
      startSession({
        mode: store.settings.mode,
        section: store.settings.section,
        size: store.settings.size,
        shuffle: els.shuffleToggle.checked,
        source: "bank",
        resetSequential: true,
      });
    });

    els.startButton.addEventListener("click", () => {
      startSession({
        ...store.settings,
        source: "bank",
      });
    });

    els.wrongButton.addEventListener("click", () => {
      openSourceRecords("wrong");
    });

    els.favoriteButton.addEventListener("click", () => {
      openSourceRecords("bookmarked");
    });

    els.overallStats.forEach((button) => {
      button.addEventListener("click", () => openRecords(button.dataset.recordKind));
    });

    if (els.recordsGrid) {
      els.recordsGrid.addEventListener("click", (event) => {
        const target = event.target.closest("[data-jump-id]");
        if (target) jumpToRecord(target.dataset.jumpId);
      });
    }

    els.resetFilters.addEventListener("click", () => {
      startSession({
        mode: store.settings.mode,
        section: "all",
        size: 20,
        shuffle: true,
        source: "bank",
        resetSequential: true,
      });
    });

    els.bookmarkButton.addEventListener("click", toggleBookmark);
    els.masteredButton.addEventListener("click", toggleMastered);
    els.helpButton.addEventListener("click", () => els.helpDialog.showModal());

    els.clearButton.addEventListener("click", () => {
      const confirmed = window.confirm("清空全部练习记录、错题本和收藏？此操作不可撤销。");
      if (!confirmed) return;
      localStorage.removeItem(STORAGE_KEY);
      const fresh = emptyStore();
      Object.assign(store, fresh);
      startSession({ ...fresh.settings, source: "bank" });
      showToast("本机记录已清空。");
    });
  }

  function bindKeyboard() {
    document.addEventListener("keydown", (event) => {
      if (
        els.helpDialog.open ||
        (els.recordsDialog && els.recordsDialog.open) ||
        (els.searchDialog && els.searchDialog.open)
      ) {
        return;
      }
      const tag = document.activeElement ? document.activeElement.tagName : "";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      const session = currentSession();
      if (!session || session.finished) return;
      const item = currentItem();
      if (!item) return;
      const key = event.key.toUpperCase();
      if ("ABCD".includes(key) && ["单选题", "多选题"].includes(item.type)) {
        event.preventDefault();
        toggleOption(key);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        const response = getResponse(item.id, false);
        if (["简答题", "计算题"].includes(item.type)) {
          if (!response || !response.revealed) revealShortAnswer();
          else navigate(1);
        } else if (!response || !response.submitted) {
          submitChoice();
        } else {
          navigate(1);
        }
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        navigate(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        navigate(1);
      }
    });
  }

  function bindRecordTools() {
    els.exportRecords.addEventListener("click", exportRecords);
    els.importRecords.addEventListener("click", () => {
      document.getElementById("import-records-file")?.click();
    });
    els.importClipboard.addEventListener("click", importFromClipboard);
    document.addEventListener("change", (event) => {
      if (!event.target || event.target.id !== "import-records-file") return;
      const file = event.target.files && event.target.files[0];
      if (file) importRecords(file);
    });
    document.documentElement.dataset.recordTools = "ready";
  }

  function bindSearch() {
    els.searchButton.addEventListener("click", openSearch);
    els.searchClose.addEventListener("click", () => els.searchDialog.close());
    els.searchInput.addEventListener("input", () =>
      renderSearchResults(els.searchInput.value),
    );
    els.searchResults.addEventListener("click", (event) => {
      const target = event.target.closest("[data-search-id]");
      if (!target) return;
      const item = itemMap.get(target.dataset.searchId);
      if (!item) return;
      els.searchDialog.close();
      jumpToRecord(item.id, `type:${modeForItem(item)}`);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "/" || els.searchDialog.open) return;
      if (els.helpDialog.open || (els.recordsDialog && els.recordsDialog.open)) {
        return;
      }
      const tag = document.activeElement ? document.activeElement.tagName : "";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      event.preventDefault();
      openSearch();
    });
  }

  function mergeImportedStore(incoming) {
    if (!incoming || incoming.version !== 2 || !incoming.history) {
      throw new Error("备份格式无效");
    }
    const currentSeen = new Set(
      Object.entries(store.history)
        .filter(([, record]) => Number(record.attempts) > 0)
        .map(([questionId]) => questionId),
    );
    const currentWrong = new Set(store.wrongIds);
    const mergedHistory = { ...store.history };
    for (const [questionId, incomingRecord] of Object.entries(incoming.history)) {
      if (currentSeen.has(questionId)) continue;
      mergedHistory[questionId] = {
        attempts: Number(incomingRecord.attempts) || 0,
        correct: Number(incomingRecord.correct) || 0,
      };
    }
    store.settings = {
      ...store.settings,
      ...(incoming.settings || {}),
    };
    store.history = mergedHistory;
    const mergedWrong = new Set(currentWrong);
    for (const questionId of incoming.wrongIds || []) {
      if (!currentSeen.has(questionId)) mergedWrong.add(questionId);
    }
    store.wrongIds = Array.from(mergedWrong);
    store.bookmarks = Array.from(
      new Set([...store.bookmarks, ...(incoming.bookmarks || [])]),
    );
    store.mastered = Array.from(
      new Set([...store.mastered, ...(incoming.mastered || [])]),
    );
    store.wrongIds = store.wrongIds.filter(
      (questionId) => !store.mastered.includes(questionId),
    );
    store.sequential = {
      ...store.sequential,
      ...(incoming.sequential || {}),
    };
    store.session = null;
    return {
      history: Object.keys(store.history).filter((id) => itemMap.has(id)).length,
      bookmarks: store.bookmarks.filter((id) => itemMap.has(id)).length,
    };
  }

  async function restoreFromQuery() {
    const url = new URL(window.location.href);
    if (url.searchParams.get("restore") !== "20261127") return;
    try {
      const response = await fetch("records_restore_20261127.json", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const summary = mergeImportedStore(await response.json());
      saveStore(true);
      url.searchParams.delete("restore");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      pendingRestoreNotice =
        `已恢复旧记录：${summary.history} 道有历史，${summary.bookmarks} 道收藏。`;
    } catch (error) {
      url.searchParams.delete("restore");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      pendingRestoreNotice = `恢复失败：${error.message}`;
    }
  }

  async function restoreFromHash() {
    const prefix = "#records=";
    if (!window.location.hash.startsWith(prefix)) return false;
    try {
      const encoded = window.location.hash.slice(prefix.length);
      const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const incoming = JSON.parse(new TextDecoder().decode(bytes));
      const summary = mergeImportedStore(incoming);
      saveStore(true);
      window.history.replaceState(
        {},
        "",
        window.location.pathname + window.location.search,
      );
      pendingRestoreNotice =
        `已恢复旧记录：${summary.history} 道有历史，${summary.bookmarks} 道收藏。`;
    } catch (error) {
      window.history.replaceState(
        {},
        "",
        window.location.pathname + window.location.search,
      );
      pendingRestoreNotice = `恢复失败：${error.message}`;
    }
    return true;
  }

  function exportRecords() {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      settings: store.settings,
      history: store.history,
      wrongIds: store.wrongIds,
      bookmarks: store.bookmarks,
      mastered: store.mastered,
      sequential: store.sequential,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `误差分析刷题记录_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    showToast("记录备份已导出。");
  }

  function applyImportPayload(incoming) {
    if (
      Object.keys(store.history).length &&
      !window.confirm("导入会与当前记录合并，不会覆盖现有进度。继续吗？")
    ) {
      return false;
    }
    const summary = mergeImportedStore(incoming);
    saveStore(true);
    ensureSession();
    renderAll();
    showToast(
      `记录已导入：${summary.history} 道有历史，${summary.bookmarks} 道收藏。`,
    );
    return true;
  }

  async function importRecords(file) {
    try {
      applyImportPayload(JSON.parse(await file.text()));
    } catch (error) {
      showToast(`导入失败：${error.message}`);
    } finally {
      const input = document.getElementById("import-records-file");
      if (input) input.value = "";
    }
  }

  async function importFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) throw new Error("剪贴板为空");
      applyImportPayload(JSON.parse(text));
    } catch (error) {
      showToast(`剪贴板导入失败：${error.message}`);
    }
  }

  function initialize() {
    document.getElementById("tab-single-count").textContent = DATA.meta.singleCount;
    document.getElementById("tab-multi-count").textContent = DATA.meta.multiCount;
    document.getElementById("tab-short-count").textContent = DATA.meta.shortCount;
    document.getElementById("tab-calc-count").textContent = DATA.meta.calcCount;
    populateSections();
    bindBoardEvents();
    bindRecordTools();
    bindSearch();
    bindControls();
    bindKeyboard();
    ensureSession();
    renderAll();
  }

  restoreFromHash()
    .then((handled) => (handled ? true : restoreFromQuery()))
    .finally(() => {
      initialize();
      if (pendingRestoreNotice) showToast(pendingRestoreNotice);
    });
})();
