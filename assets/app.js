/* ==========================================================================
   Data Science & Algorithm Handbook — Interactive Enhancements
   Features:
   - KaTeX auto-render with secondary CDN fallback
   - Offline lightweight Python syntax highlighter
   - One-click code copy button
   - Reading progress bar & Scroll-Spy TOC highlighting
   - Light / Dark theme toggle (localStorage persisted)
   - Expand / Collapse all interview Q&A cards
   - In-page live search & section filter
   - Mobile sidebar toggle
   - Todo-style read checkmark & auto-collapse sections (localStorage persisted)
   ========================================================================== */

(function () {
  "use strict";

  const THEME_KEY = "ds-algo-handbook-theme";
  const TODO_KEY = "ds-algo-handbook-todo-v1";
  const AUTO_CHECK_KEY = "ds-algo-handbook-autocheck";
  const MODULE_SEC_TOTALS = {
    "00-math-foundations.html": 7,
    "01-sql.html": 9,
    "02-numpy.html": 6,
    "03-pandas.html": 7,
    "04-metrics-anomaly.html": 6,
    "05-abtest.html": 9,
    "06-machine-learning.html": 9,
    "07-deep-learning.html": 7,
    "08-llm.html": 7,
    "09-ai-work.html": 7
  };

  let refreshProgressBarFn = null;
  let todoApi = null;

  /* ------------------------------------------------------------------------
     1. Theme Persistence (apply early to minimize flash)
     ------------------------------------------------------------------------ */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.backgroundColor = "";
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "dark" ? "#0f1419" : "#1d4ed8");
    }
    const btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.textContent = theme === "dark" ? "☀️ 亮色" : "🌙 暗色";
      btn.setAttribute("aria-label", theme === "dark" ? "切换到亮色主题" : "切换到暗色主题");
    }
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      applyTheme("dark");
    } else {
      applyTheme("light");
    }

    const btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
        const next = cur === "dark" ? "light" : "dark";
        localStorage.setItem(THEME_KEY, next);
        applyTheme(next);
      });
    }
  }

  /* ------------------------------------------------------------------------
     2. KaTeX Auto-Render with Fallback CDN
     ------------------------------------------------------------------------ */
  const KATEX_OPTIONS = {
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "\\[", right: "\\]", display: true },
      { left: "$", right: "$", display: false },
      { left: "\\(", right: "\\)", display: false }
    ],
    ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
    throwOnError: false,
    strict: false,
    trust: false
  };

  function runKatex() {
    if (typeof window.renderMathInElement === "function") {
      try {
        window.renderMathInElement(document.body, KATEX_OPTIONS);
      } catch (err) {
        console.warn("KaTeX render error:", err);
      }
      return true;
    }
    return false;
  }

  function loadScript(src, onload, onerror) {
    const s = document.createElement("script");
    s.src = src;
    s.defer = true;
    s.onload = onload;
    s.onerror = onerror;
    document.head.appendChild(s);
  }

  function loadCss(href) {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    document.head.appendChild(l);
  }

  function loadKatexBase(baseUrl, onSuccess, onFail) {
    loadCss(`${baseUrl}/katex.min.css`);
    loadScript(
      `${baseUrl}/katex.min.js`,
      () => {
        loadScript(
          `${baseUrl}/contrib/auto-render.min.js`,
          onSuccess,
          onFail
        );
      },
      onFail
    );
  }

  function initKatex() {
    if (runKatex()) return;

    // Wait briefly in case deferred primary CDN scripts are still loading
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (runKatex()) {
        clearInterval(timer);
      } else if (attempts >= 12) {
        clearInterval(timer);
        // Inject fallback unpkg CDN, then cdnjs CDN
        loadKatexBase(
          "https://unpkg.com/katex@0.16.11/dist",
          () => runKatex(),
          () => {
            loadKatexBase(
              "https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11",
              () => runKatex(),
              () => console.warn("All KaTeX CDNs failed to load.")
            );
          }
        );
      }
    }, 150);
  }

  /* ------------------------------------------------------------------------
     3. Offline Lightweight Python Syntax Highlighter
     ------------------------------------------------------------------------ */
  const PY_KEYWORDS = new Set([
    "False", "None", "True", "and", "as", "assert", "async", "await",
    "break", "class", "continue", "def", "del", "elif", "else", "except",
    "finally", "for", "from", "global", "if", "import", "in", "is",
    "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try",
    "while", "with", "yield", "match", "case"
  ]);

  const PY_BUILTINS = new Set([
    "abs", "all", "any", "bool", "dict", "enumerate", "filter", "float",
    "int", "isinstance", "len", "list", "map", "max", "min", "print",
    "range", "reversed", "round", "set", "sorted", "str", "sum", "super",
    "tuple", "type", "zip"
  ]);

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function highlightPython(raw) {
    // Single-pass tokenizer avoids corrupting already-injected span tags
    const pattern = new RegExp(
      [
        "(#[^\\n]*)",                                                // 1: comment
        "((?:[rRbBuUfF]{0,2})(?:\"{3}[\\s\\S]*?\"{3}|'{3}[\\s\\S]*?'{3}))", // 2: triple string
        "((?:[rRbBuUfF]{0,2})(?:\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'))", // 3: single-line string
        "(@[A-Za-z_][A-Za-z0-9_\\.]*)",                              // 4: decorator
        "\\b(\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?j?)\\b",              // 5: number
        "\\b(def|class)\\s+([A-Za-z_][A-Za-z0-9_]*)",                // 6,7: def/class + name
        "\\b([A-Za-z_][A-Za-z0-9_]*)\\b"                             // 8: identifier/keyword
      ].join("|"),
      "g"
    );

    let out = "";
    let last = 0;
    let m;
    while ((m = pattern.exec(raw)) !== null) {
      out += escapeHtml(raw.slice(last, m.index));
      if (m[1]) {
        out += `<span class="tok-com">${escapeHtml(m[1])}</span>`;
      } else if (m[2]) {
        out += `<span class="tok-str">${escapeHtml(m[2])}</span>`;
      } else if (m[3]) {
        out += `<span class="tok-str">${escapeHtml(m[3])}</span>`;
      } else if (m[4]) {
        out += `<span class="tok-dec">${escapeHtml(m[4])}</span>`;
      } else if (m[5]) {
        out += `<span class="tok-num">${escapeHtml(m[5])}</span>`;
      } else if (m[6] && m[7]) {
        const nameCls = m[6] === "class" ? "tok-cls" : "tok-fn";
        out += `<span class="tok-kw">${escapeHtml(m[6])}</span> <span class="${nameCls}">${escapeHtml(m[7])}</span>`;
      } else if (m[8]) {
        const word = m[8];
        if (PY_KEYWORDS.has(word)) {
          out += `<span class="tok-kw">${escapeHtml(word)}</span>`;
        } else if (PY_BUILTINS.has(word)) {
          out += `<span class="tok-bi">${escapeHtml(word)}</span>`;
        } else {
          out += escapeHtml(word);
        }
      }
      last = pattern.lastIndex;
    }
    out += escapeHtml(raw.slice(last));
    return out;
  }

  const SQL_KEYWORDS = new Set([
    "SELECT", "FROM", "WHERE", "JOIN", "LEFT", "RIGHT", "INNER", "FULL",
    "OUTER", "CROSS", "ON", "USING", "GROUP", "BY", "HAVING", "ORDER",
    "ASC", "DESC", "LIMIT", "OFFSET", "WITH", "RECURSIVE", "AS", "UNION",
    "ALL", "DISTINCT", "CASE", "WHEN", "THEN", "ELSE", "END", "OVER",
    "PARTITION", "ROWS", "RANGE", "BETWEEN", "PRECEDING", "FOLLOWING",
    "UNBOUNDED", "CURRENT", "ROW", "AND", "OR", "NOT", "IN", "EXISTS",
    "IS", "NULL", "LIKE", "RLIKE", "REGEXP", "INTERVAL", "TRUE", "FALSE",
    "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "TRUNCATE",
    "CREATE", "ALTER", "DROP", "TABLE", "INDEX", "UNIQUE", "PRIMARY",
    "FOREIGN", "KEY", "REFERENCES", "CONSTRAINT", "DEFAULT", "AUTO_INCREMENT",
    "START", "TRANSACTION", "COMMIT", "ROLLBACK", "EXPLAIN", "ANALYZE",
    "QUALIFY", "WINDOW", "FILTER", "LATERAL", "VIEW", "ADD", "COLUMN",
    "DAY", "DAYS", "HOUR", "HOURS", "MINUTE", "MINUTES", "SECOND", "MONTH", "YEAR",
    "INT", "BIGINT", "DECIMAL", "VARCHAR", "CHAR", "TEXT", "DATE", "DATETIME", "TIMESTAMP"
  ]);

  const SQL_FUNCTIONS = new Set([
    "COUNT", "SUM", "AVG", "MIN", "MAX", "ROW_NUMBER", "RANK", "DENSE_RANK",
    "NTILE", "PERCENT_RANK", "CUME_DIST", "LAG", "LEAD", "FIRST_VALUE",
    "LAST_VALUE", "NTH_VALUE", "COALESCE", "IFNULL", "NULLIF", "IF", "GREATEST",
    "LEAST", "DATEDIFF", "TIMESTAMPDIFF", "DATE_ADD", "DATE_SUB", "DATE_FORMAT",
    "DATE_TRUNC", "STR_TO_DATE", "NOW", "CURDATE", "CURRENT_DATE", "YEAR",
    "MONTH", "DAY", "HOUR", "MINUTE", "ROUND", "FLOOR", "CEIL", "ABS",
    "CAST", "CONVERT", "CONCAT", "CONCAT_WS", "SUBSTRING", "LENGTH", "LOWER",
    "UPPER", "TRIM", "REPLACE", "MOD", "PERCENTILE_CONT", "PERCENTILE_APPROX"
  ]);

  function highlightSql(raw) {
    const pattern = new RegExp(
      [
        "(--[^\\n]*)",                                 // 1: line comment
        "(\\/\\*[\\s\\S]*?\\*\\/)",                    // 2: block comment
        "('(?:''|\\\\.|[^'\\\\])*')",                  // 3: single-quoted string
        "(`[^`]*`)",                                   // 4: backtick identifier
        "\\b(\\d+(?:\\.\\d+)?)\\b",                    // 5: number
        "\\b([A-Za-z_][A-Za-z0-9_]*)\\b"               // 6: keyword / function / identifier
      ].join("|"),
      "g"
    );

    let out = "";
    let last = 0;
    let m;
    while ((m = pattern.exec(raw)) !== null) {
      out += escapeHtml(raw.slice(last, m.index));
      if (m[1] || m[2]) {
        out += `<span class="tok-com">${escapeHtml(m[1] || m[2])}</span>`;
      } else if (m[3]) {
        out += `<span class="tok-str">${escapeHtml(m[3])}</span>`;
      } else if (m[4]) {
        out += `<span class="tok-cls">${escapeHtml(m[4])}</span>`;
      } else if (m[5]) {
        out += `<span class="tok-num">${escapeHtml(m[5])}</span>`;
      } else if (m[6]) {
        const word = m[6];
        const upper = word.toUpperCase();
        if (SQL_FUNCTIONS.has(upper) && raw[pattern.lastIndex] === "(") {
          out += `<span class="tok-fn">${escapeHtml(word)}</span>`;
        } else if (SQL_KEYWORDS.has(upper)) {
          out += `<span class="tok-kw">${escapeHtml(word)}</span>`;
        } else if (SQL_FUNCTIONS.has(upper)) {
          out += `<span class="tok-bi">${escapeHtml(word)}</span>`;
        } else {
          out += escapeHtml(word);
        }
      }
      last = pattern.lastIndex;
    }
    out += escapeHtml(raw.slice(last));
    return out;
  }

  function initCodeBlocks() {
    document.querySelectorAll("pre code.language-python, pre code.lang-python").forEach((code) => {
      if (code.dataset.highlighted) return;
      const raw = code.textContent;
      code.innerHTML = highlightPython(raw);
      code.dataset.highlighted = "1";
    });

    document.querySelectorAll("pre code.language-sql, pre code.lang-sql").forEach((code) => {
      if (code.dataset.highlighted) return;
      const raw = code.textContent;
      code.innerHTML = highlightSql(raw);
      code.dataset.highlighted = "1";
    });

    document.querySelectorAll(".code-block").forEach((block) => {
      const btn = block.querySelector(".copy-btn");
      const code = block.querySelector("pre code");
      if (!btn || !code) return;
      btn.addEventListener("click", async () => {
        const text = code.textContent;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
          }
          const old = btn.textContent;
          btn.textContent = "已复制";
          btn.classList.add("copied");
          setTimeout(() => {
            btn.textContent = old || "复制";
            btn.classList.remove("copied");
          }, 1500);
        } catch (err) {
          btn.textContent = "失败";
        }
      });
    });
  }

  /* ------------------------------------------------------------------------
     4. Reading Progress Bar & Scroll-Spy TOC
     ------------------------------------------------------------------------ */
  function initProgressBar() {
    const bar = document.querySelector(".reading-progress");
    if (!bar) return;
    const update = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - doc.clientHeight;
      const pct = scrollable > 0 ? Math.min(100, (window.scrollY / scrollable) * 100) : 0;
      bar.style.width = `${pct}%`;
    };
    refreshProgressBarFn = update;
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    update();
  }

  function initTocAndSpy() {
    const toc = document.querySelector(".toc");
    if (!toc) return;

    // Auto-build TOC if empty
    if (toc.children.length === 0) {
      document.querySelectorAll("main section[id], .content section[id]").forEach((sec) => {
        const h2 = sec.querySelector("h2");
        if (!h2) return;
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = `#${sec.id}`;
        a.textContent = h2.textContent.trim();
        li.appendChild(a);
        toc.appendChild(li);
      });
    }

    const links = Array.from(toc.querySelectorAll("a[href^='#']"));
    const map = new Map();
    const targets = [];

    links.forEach((link) => {
      const id = decodeURIComponent(link.getAttribute("href").slice(1));
      const el = document.getElementById(id);
      if (el) {
        map.set(id, link);
        targets.push(el);
      }
      // Close mobile sidebar after click & ensure collapsed target is peeked
      link.addEventListener("click", () => {
        if (todoApi && typeof todoApi.revealTarget === "function") {
          todoApi.revealTarget(id);
        }
        const sb = document.querySelector(".sidebar");
        if (sb && window.innerWidth <= 1080) {
          sb.classList.remove("open");
        }
      });
    });

    if (targets.length === 0 || typeof IntersectionObserver !== "function") return;

    let activeId = targets[0].id;
    const setActive = (id) => {
      if (!map.has(id)) return;
      activeId = id;
      links.forEach((l) => l.classList.remove("active"));
      const cur = map.get(id);
      cur.classList.add("active");
    };
    setActive(activeId);

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActive(visible[0].target.id);
        }
      },
      { rootMargin: "-15% 0px -70% 0px", threshold: 0 }
    );

    targets.forEach((t) => observer.observe(t));
  }

  /* ------------------------------------------------------------------------
     5. Mobile Sidebar Toggle
     ------------------------------------------------------------------------ */
  function initSidebarToggle() {
    const toggle = document.getElementById("sidebar-toggle");
    const sidebar = document.querySelector(".sidebar");
    if (!toggle || !sidebar) return;
    toggle.addEventListener("click", () => sidebar.classList.toggle("open"));
  }

  /* ------------------------------------------------------------------------
     6. Expand / Collapse All Q&A Cards
     ------------------------------------------------------------------------ */
  function initQaToggle() {
    const btn = document.getElementById("toggle-qa");
    const cards = Array.from(document.querySelectorAll("details.qa-card"));
    if (!btn) return;
    if (cards.length === 0) {
      btn.style.display = "none";
      return;
    }

    const syncLabel = () => {
      const anyClosed = cards.some((c) => !c.open);
      btn.textContent = anyClosed ? "展开问答" : "收起问答";
    };

    syncLabel();
    btn.addEventListener("click", () => {
      const shouldOpen = cards.some((c) => !c.open);
      cards.forEach((c) => { c.open = shouldOpen; });
      syncLabel();
    });

    cards.forEach((c) => c.addEventListener("toggle", syncLabel));
  }

  /* ------------------------------------------------------------------------
     7. In-Page Search Filter (section dimming + smooth scroll to first hit)
     ------------------------------------------------------------------------ */
  function initSearch() {
    const input = document.getElementById("page-search");
    if (!input) return;

    const sections = Array.from(document.querySelectorAll(".content section, .portal-inner section"));
    const qaCards = Array.from(document.querySelectorAll("details.qa-card"));
    let countEl = input.parentElement ? input.parentElement.querySelector(".search-count") : null;
    if (!countEl && input.parentElement) {
      countEl = document.createElement("span");
      countEl.className = "search-count";
      input.parentElement.appendChild(countEl);
    }

    let timer = null;
    const doFilter = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        sections.forEach((s) => s.classList.remove("search-dimmed"));
        qaCards.forEach((c) => { c.style.display = ""; });
        if (todoApi && typeof todoApi.setSearchQuery === "function") {
          todoApi.setSearchQuery("");
        }
        if (countEl) countEl.textContent = "";
        return;
      }

      let hitSections = 0;
      let firstHit = null;
      sections.forEach((sec) => {
        const text = sec.textContent.toLowerCase();
        if (text.includes(q)) {
          sec.classList.remove("search-dimmed");
          hitSections += 1;
          if (!firstHit) firstHit = sec;
        } else {
          sec.classList.add("search-dimmed");
        }
      });

      if (todoApi && typeof todoApi.setSearchQuery === "function") {
        todoApi.setSearchQuery(q);
      }

      qaCards.forEach((card) => {
        const match = card.textContent.toLowerCase().includes(q);
        card.style.display = match ? "" : "none";
        if (match) card.open = true;
      });

      if (countEl) countEl.textContent = hitSections > 0 ? `${hitSections}章` : "0";
      if (firstHit && document.activeElement === input) {
        // Keep focus without jumping unexpectedly unless pressing Enter
      }
    };

    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(doFilter, 160);
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const q = input.value.trim().toLowerCase();
        if (!q) return;
        if (todoApi && typeof todoApi.suppressAutoScroll === "function") {
          todoApi.suppressAutoScroll(750);
        }
        const first = sections.find((s) => !s.classList.contains("search-dimmed"));
        if (first) first.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (e.key === "Escape") {
        input.value = "";
        doFilter();
        input.blur();
      }
    });
  }

  /* ------------------------------------------------------------------------
     8. Todo-Style Read Checkmark & Auto-Collapse Sections
     ------------------------------------------------------------------------ */
  function getCurrentModuleKey() {
    const raw = (window.location.pathname || "").split("/").pop() || "index.html";
    try {
      return decodeURIComponent(raw);
    } catch (err) {
      return raw;
    }
  }

  function loadAutoCheckPref() {
    try {
      const saved = localStorage.getItem(AUTO_CHECK_KEY);
      if (saved === "0" || saved === "false") return false;
      return true;
    } catch (err) {
      return true;
    }
  }

  function saveAutoCheckPref(enabled) {
    try {
      localStorage.setItem(AUTO_CHECK_KEY, enabled ? "1" : "0");
    } catch (err) {
      // Ignore storage quota or private-mode errors
    }
  }

  function loadTodoStore() {
    try {
      const raw = localStorage.getItem(TODO_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (err) {
      return {};
    }
  }

  function saveTodoStore(store) {
    try {
      localStorage.setItem(TODO_KEY, JSON.stringify(store));
    } catch (err) {
      // Ignore storage quota or private-mode errors
    }
  }

  function getDoneSetForModule(store, modKey) {
    const entry = store[modKey];
    const arr = entry && Array.isArray(entry.done) ? entry.done : [];
    return new Set(arr);
  }

  function countDoneMajor(entry) {
    if (!entry || !Array.isArray(entry.done)) return 0;
    if (typeof entry.majorDone === "number") return entry.majorDone;
    return entry.done.filter((id) => /^(?:intro|sec-[a-z]+|sec-\d+)$/.test(id)).length;
  }

  function updateTopbarChecks(store) {
    document.querySelectorAll(".topbar .nav-links a[href]").forEach((a) => {
      const href = a.getAttribute("href").split("#")[0];
      const total = MODULE_SEC_TOTALS[href];
      if (!total) return;
      const doneMajor = countDoneMajor(store[href]);
      const existing = a.querySelector(".nav-done-check");
      if (doneMajor >= total && total > 0) {
        if (!existing) {
          const mark = document.createElement("span");
          mark.className = "nav-done-check";
          mark.textContent = "✓";
          mark.setAttribute("aria-label", "已全部读完");
          a.appendChild(mark);
        }
      } else if (existing) {
        existing.remove();
      }
    });
  }

  function initPortalProgress(store) {
    const cards = Array.from(document.querySelectorAll(".module-card[href]"));
    if (cards.length === 0) return;

    let anyProgress = false;
    cards.forEach((card) => {
      const href = card.getAttribute("href").split("#")[0];
      const total = MODULE_SEC_TOTALS[href];
      if (!total) return;
      const entry = store[href];
      const doneArr = entry && Array.isArray(entry.done) ? entry.done : [];
      const doneMajor = Math.min(total, countDoneMajor(entry));
      if (doneMajor > 0 || doneArr.length > 0) anyProgress = true;
      const pct = Math.round((doneMajor / total) * 100);

      let wrap = card.querySelector(".module-card-progress");
      if (!wrap) {
        wrap = document.createElement("div");
        wrap.className = "module-card-progress";
        wrap.innerHTML =
          '<div class="todo-progress-track"><div class="todo-progress-fill"></div></div>' +
          '<span class="module-card-progress-text"></span>';
        card.appendChild(wrap);
      }
      wrap.classList.toggle("is-complete", doneMajor >= total);
      wrap.querySelector(".todo-progress-fill").style.width = `${pct}%`;
      wrap.querySelector(".module-card-progress-text").textContent =
        doneMajor >= total ? `✓ 已学完 (${total}/${total})` : `已读 ${doneMajor} / ${total} 节`;
    });

    const guideSec = document.getElementById("sec-guide");
    if (guideSec) {
      let resetWrap = guideSec.querySelector(".portal-reset-wrap");
      if (anyProgress && !resetWrap) {
        resetWrap = document.createElement("div");
        resetWrap.className = "portal-reset-wrap";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "portal-reset-btn";
        btn.textContent = "重置全部模块阅读进度";
        btn.addEventListener("click", () => {
          if (!window.confirm("确定要清空所有模块的已读标记吗？")) return;
          const empty = {};
          saveTodoStore(empty);
          updateTopbarChecks(empty);
          initPortalProgress(empty);
        });
        resetWrap.appendChild(btn);
        guideSec.appendChild(resetWrap);
      } else if (!anyProgress && resetWrap) {
        resetWrap.remove();
      }
    }
  }

  function wrapHeadingAsTodoRow(heading, itemId, isMajor, onToggleCheck, onTogglePeek) {
    const checkBtn = document.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "todo-check-btn";
    checkBtn.setAttribute("role", "checkbox");
    checkBtn.setAttribute("aria-checked", "false");
    checkBtn.setAttribute("aria-label", isMajor ? "标记本节已读并折叠" : "标记本小节已读并折叠");
    checkBtn.title = isMajor ? "勾选：标记本节已读并折叠" : "勾选：标记本小节已读并折叠";
    checkBtn.textContent = "✓";

    const textWrap = document.createElement("span");
    textWrap.className = "todo-heading-text";
    while (heading.firstChild) {
      textWrap.appendChild(heading.firstChild);
    }

    const actions = document.createElement("span");
    actions.className = "todo-heading-actions";

    let subCountEl = null;
    if (isMajor) {
      subCountEl = document.createElement("span");
      subCountEl.className = "todo-sub-count";
      subCountEl.style.display = "none";
      actions.appendChild(subCountEl);
    }

    const doneBadge = document.createElement("span");
    doneBadge.className = "todo-done-badge";
    doneBadge.textContent = "已读";
    actions.appendChild(doneBadge);

    const peekBtn = document.createElement("button");
    peekBtn.type = "button";
    peekBtn.className = "todo-peek-btn";
    peekBtn.textContent = "展开查看";
    actions.appendChild(peekBtn);

    heading.classList.add("todo-heading-row");
    heading.dataset.todoId = itemId;
    heading.appendChild(checkBtn);
    heading.appendChild(textWrap);
    heading.appendChild(actions);

    checkBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      onToggleCheck();
    });

    peekBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      onTogglePeek();
    });

    heading.addEventListener("click", (e) => {
      if (e.target.closest("button, a")) return;
      onTogglePeek(true);
    });

    return { checkBtn, peekBtn, doneBadge, subCountEl };
  }

  function scrollHeadingComfortably(el) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const targetTop = Math.max(0, window.scrollY + rect.top - 78);
    if (rect.top < 70 || rect.top > window.innerHeight * 0.45) {
      window.scrollTo({ top: targetTop, behavior: "smooth" });
    }
  }

  function initTodoProgress() {
    const store = loadTodoStore();
    updateTopbarChecks(store);

    const modKey = getCurrentModuleKey();
    const sections = Array.from(document.querySelectorAll(".content section[id]"));
    if (sections.length === 0) {
      initPortalProgress(store);
      return;
    }

    const doneSet = getDoneSetForModule(store, modKey);
    const items = new Map();       // id -> { id, type, el, heading, checkBtn, peekBtn, doneBadge, finishBtn, subCountEl, parentId, childIds, engaged, autoCheckedSession, manualUnchecked }
    const majorIds = [];
    const subIdsByParent = new Map();
    let peekAllDone = false;
    let autoCheckEnabled = loadAutoCheckPref();
    let suppressAutoUntil = (typeof performance !== "undefined" ? performance.now() : Date.now()) + 700;
    let lastScrollY = window.scrollY;
    let scrollRafPending = false;

    const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    const suppressAutoScroll = (ms) => {
      suppressAutoUntil = Math.max(suppressAutoUntil, nowMs() + (ms || 700));
      lastScrollY = window.scrollY;
    };

    const persist = () => {
      const majorDone = majorIds.filter((id) => doneSet.has(id)).length;
      store[modKey] = {
        done: Array.from(doneSet),
        majorDone,
        majorTotal: majorIds.length
      };
      saveTodoStore(store);
      updateTopbarChecks(store);
    };

    // Build section and subsection wrappers
    sections.forEach((sec) => {
      const h2 = Array.from(sec.children).find((el) => el.tagName === "H2");
      if (!h2) return;

      const secId = sec.id;
      sec.classList.add("todo-section");
      majorIds.push(secId);

      // Wrap everything after h2 into .todo-sec-body
      const secBody = document.createElement("div");
      secBody.className = "todo-sec-body";
      let sib = h2.nextSibling;
      while (sib) {
        const next = sib.nextSibling;
        secBody.appendChild(sib);
        sib = next;
      }
      sec.appendChild(secBody);

      // Detect direct-child h3[id] elements inside .todo-sec-body and wrap them
      const childH3s = Array.from(secBody.children).filter((el) => el.tagName === "H3" && el.id);
      const childIds = [];
      childH3s.forEach((h3) => {
        const subId = h3.id;
        childIds.push(subId);

        const subWrap = document.createElement("div");
        subWrap.className = "todo-subsec";
        subWrap.dataset.todoId = subId;

        const subBody = document.createElement("div");
        subBody.className = "todo-subsec-body";

        secBody.insertBefore(subWrap, h3);
        subWrap.appendChild(h3);

        let cur = subWrap.nextSibling;
        while (cur) {
          if (cur.nodeType === 1 && cur.tagName === "H3" && cur.id) break;
          const nextNode = cur.nextSibling;
          subBody.appendChild(cur);
          cur = nextNode;
        }

        // Bottom quick-finish button for subsection
        const subBottom = document.createElement("div");
        subBottom.className = "todo-sub-bottom";
        const subFinishBtn = document.createElement("button");
        subFinishBtn.type = "button";
        subFinishBtn.className = "todo-finish-btn";
        subFinishBtn.textContent = "✓ 读完本小节并折叠 ↑";
        subBottom.appendChild(subFinishBtn);
        subBody.appendChild(subBottom);

        subWrap.appendChild(subBody);

        const ui = wrapHeadingAsTodoRow(
          h3,
          subId,
          false,
          () => toggleItem(subId, false),
          (onlyWhenCollapsedDone) => togglePeek(subId, Boolean(onlyWhenCollapsedDone))
        );
        subFinishBtn.addEventListener("click", () => toggleItem(subId, true));

        items.set(subId, {
          id: subId,
          type: "sub",
          el: subWrap,
          heading: h3,
          checkBtn: ui.checkBtn,
          peekBtn: ui.peekBtn,
          doneBadge: ui.doneBadge,
          finishBtn: subFinishBtn,
          subCountEl: null,
          parentId: secId,
          childIds: [],
          engaged: false,
          autoCheckedSession: false,
          manualUnchecked: false
        });
      });

      subIdsByParent.set(secId, childIds);

      // Bottom quick-finish button for major section
      const secBottom = document.createElement("div");
      secBottom.className = "todo-bottom-bar";
      const secFinishBtn = document.createElement("button");
      secFinishBtn.type = "button";
      secFinishBtn.className = "todo-finish-btn";
      secFinishBtn.textContent = "✓ 标记本节已读并折叠 ↑";
      secBottom.appendChild(secFinishBtn);
      secBody.appendChild(secBottom);

      const ui = wrapHeadingAsTodoRow(
        h2,
        secId,
        true,
        () => toggleItem(secId, false),
        (onlyWhenCollapsedDone) => togglePeek(secId, Boolean(onlyWhenCollapsedDone))
      );
      secFinishBtn.addEventListener("click", () => toggleItem(secId, true));

      items.set(secId, {
        id: secId,
        type: "major",
        el: sec,
        heading: h2,
        checkBtn: ui.checkBtn,
        peekBtn: ui.peekBtn,
        doneBadge: ui.doneBadge,
        finishBtn: secFinishBtn,
        subCountEl: ui.subCountEl,
        parentId: null,
        childIds,
        engaged: false,
        autoCheckedSession: false,
        manualUnchecked: false
      });
    });

    // Inject Sidebar Progress Card
    const sidebar = document.querySelector(".sidebar");
    let statEl = null;
    let fillEl = null;
    let peekAllBtn = null;
    let resetBtn = null;
    let autoCheckBtn = null;
    if (sidebar) {
      const card = document.createElement("div");
      card.className = "todo-sidebar-card";
      card.innerHTML =
        '<div class="todo-sidebar-header">' +
          '<span class="todo-sidebar-label">阅读进度</span>' +
          '<span class="todo-sidebar-stat">0 / 0 节 (0%)</span>' +
        '</div>' +
        '<div class="todo-progress-track"><div class="todo-progress-fill"></div></div>' +
        '<div class="todo-sidebar-actions">' +
          '<button type="button" class="todo-mini-btn todo-peek-all-btn">展开已读</button>' +
          '<button type="button" class="todo-mini-btn todo-reset-btn">重置</button>' +
        '</div>' +
        '<button type="button" class="todo-autocheck-toggle" aria-pressed="true" title="划过节末尾时自动打钩，本次保持展开，下次打开再折叠">' +
          '<span class="todo-autocheck-dot" aria-hidden="true"></span>' +
          '<span class="todo-autocheck-text">自动打钩：开</span>' +
        '</button>';
      const tocTitle = sidebar.querySelector(".toc-title");
      if (tocTitle) {
        sidebar.insertBefore(card, tocTitle);
      } else {
        sidebar.insertBefore(card, sidebar.firstChild);
      }
      statEl = card.querySelector(".todo-sidebar-stat");
      fillEl = card.querySelector(".todo-progress-fill");
      peekAllBtn = card.querySelector(".todo-peek-all-btn");
      resetBtn = card.querySelector(".todo-reset-btn");
      autoCheckBtn = card.querySelector(".todo-autocheck-toggle");

      autoCheckBtn.addEventListener("click", () => {
        autoCheckEnabled = !autoCheckEnabled;
        saveAutoCheckPref(autoCheckEnabled);
        syncUI();
      });

      peekAllBtn.addEventListener("click", () => {
        peekAllDone = !peekAllDone;
        items.forEach((item) => {
          if (doneSet.has(item.id)) {
            item.el.classList.toggle("is-peek", peekAllDone);
          } else {
            item.el.classList.remove("is-peek");
          }
        });
        syncUI();
      });

      resetBtn.addEventListener("click", () => {
        if (doneSet.size === 0) return;
        if (!window.confirm("确定要清空当前模块的已读标记吗？")) return;
        doneSet.clear();
        peekAllDone = false;
        items.forEach((item) => {
          item.el.classList.remove("is-peek");
          item.autoCheckedSession = false;
          item.engaged = false;
          item.manualUnchecked = false;
        });
        suppressAutoScroll(500);
        persist();
        syncUI();
      });
    }

    // Attach mini checkboxes to sidebar TOC items
    const tocItems = new Map();
    document.querySelectorAll(".toc li").forEach((li) => {
      const a = li.querySelector("a[href^='#']");
      if (!a) return;
      const id = decodeURIComponent(a.getAttribute("href").slice(1));
      if (!items.has(id)) return;
      li.classList.add("has-todo");
      const box = document.createElement("button");
      box.type = "button";
      box.className = "toc-todo-box";
      box.setAttribute("role", "checkbox");
      box.setAttribute("aria-checked", "false");
      box.setAttribute("aria-label", "切换已读状态");
      box.title = "点击勾选已读并折叠";
      box.textContent = "✓";
      box.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleItem(id, false);
      });
      li.insertBefore(box, a);
      tocItems.set(id, { li, box });
    });

    function syncUI() {
      let majorDoneCount = 0;
      items.forEach((item) => {
        const isDone = doneSet.has(item.id);
        const isExpandedPeek = item.el.classList.contains("is-peek") || item.el.classList.contains("is-search-peek");

        item.el.classList.toggle("is-done", isDone);
        item.checkBtn.setAttribute("aria-checked", isDone ? "true" : "false");
        item.checkBtn.title = isDone ? "取消已读并展开" : "勾选：标记已读并折叠";
        item.peekBtn.textContent = isExpandedPeek ? "收起" : "展开查看";

        if (item.doneBadge) {
          const isAutoDeferred = isDone && item.autoCheckedSession && item.el.classList.contains("is-peek");
          item.doneBadge.textContent = isAutoDeferred ? "已读 · 下次折叠" : "已读";
          item.doneBadge.classList.toggle("is-auto", isAutoDeferred);
        }

        if (item.finishBtn) {
          item.finishBtn.classList.toggle("is-done", isDone);
          if (item.type === "major") {
            item.finishBtn.textContent = isDone ? "↺ 取消本节已读" : "✓ 标记本节已读并折叠 ↑";
          } else {
            item.finishBtn.textContent = isDone ? "↺ 取消本小节已读" : "✓ 读完本小节并折叠 ↑";
          }
        }

        if (item.type === "major") {
          if (isDone) majorDoneCount += 1;
          if (item.subCountEl && item.childIds.length > 0) {
            const cDone = item.childIds.filter((cid) => doneSet.has(cid)).length;
            item.subCountEl.style.display = "inline-flex";
            item.subCountEl.textContent = `${cDone} / ${item.childIds.length} 小节`;
            item.subCountEl.classList.toggle("all-done", cDone === item.childIds.length);
          }
        }

        const tocRef = tocItems.get(item.id);
        if (tocRef) {
          tocRef.li.classList.toggle("is-done", isDone);
          tocRef.box.setAttribute("aria-checked", isDone ? "true" : "false");
        }
      });

      if (statEl && fillEl) {
        const total = majorIds.length;
        const pct = total > 0 ? Math.round((majorDoneCount / total) * 100) : 0;
        statEl.textContent = `${majorDoneCount} / ${total} 节 (${pct}%)`;
        fillEl.style.width = `${pct}%`;
      }

      if (peekAllBtn && resetBtn) {
        const hasAnyDone = doneSet.size > 0;
        peekAllBtn.disabled = !hasAnyDone;
        resetBtn.disabled = !hasAnyDone;
        const allPeeked = hasAnyDone && Array.from(doneSet).every((id) => {
          const it = items.get(id);
          return !it || it.el.classList.contains("is-peek");
        });
        peekAllDone = allPeeked;
        peekAllBtn.textContent = allPeeked ? "折叠已读" : "展开已读";
      }

      if (autoCheckBtn) {
        autoCheckBtn.classList.toggle("is-on", autoCheckEnabled);
        autoCheckBtn.setAttribute("aria-pressed", autoCheckEnabled ? "true" : "false");
        const txtEl = autoCheckBtn.querySelector(".todo-autocheck-text");
        if (txtEl) txtEl.textContent = autoCheckEnabled ? "自动打钩：开" : "自动打钩：关";
      }

      if (typeof refreshProgressBarFn === "function") {
        window.requestAnimationFrame(refreshProgressBarFn);
      }
    }

    function toggleItem(id, shouldScrollTop) {
      const item = items.get(id);
      if (!item) return;
      const willBeDone = !doneSet.has(id);

      if (willBeDone) {
        doneSet.add(id);
        item.autoCheckedSession = false;
        item.manualUnchecked = false;
        item.el.classList.remove("is-peek");
        if (item.type === "major") {
          item.childIds.forEach((cid) => {
            doneSet.add(cid);
            const child = items.get(cid);
            if (child) {
              child.autoCheckedSession = false;
              child.manualUnchecked = false;
              child.el.classList.remove("is-peek");
            }
          });
        }
      } else {
        doneSet.delete(id);
        item.autoCheckedSession = false;
        item.manualUnchecked = true;
        item.engaged = false;
        item.el.classList.remove("is-peek");
        if (item.type === "major") {
          // If all children were checked, uncheck them so expanding reveals the content
          if (item.childIds.length > 0 && item.childIds.every((cid) => doneSet.has(cid))) {
            item.childIds.forEach((cid) => {
              doneSet.delete(cid);
              const child = items.get(cid);
              if (child) {
                child.autoCheckedSession = false;
                child.manualUnchecked = true;
                child.engaged = false;
                child.el.classList.remove("is-peek");
              }
            });
          }
        } else if (item.parentId && doneSet.has(item.parentId)) {
          // Unchecking a subsection reopens its parent section as well
          doneSet.delete(item.parentId);
          const parent = items.get(item.parentId);
          if (parent) {
            parent.autoCheckedSession = false;
            parent.manualUnchecked = true;
            parent.engaged = false;
            parent.el.classList.remove("is-peek");
          }
        }
      }

      persist();
      syncUI();

      if (willBeDone && shouldScrollTop) {
        suppressAutoScroll(750);
        scrollHeadingComfortably(item.heading);
      }
    }

    function onScrollAutoCheck() {
      scrollRafPending = false;
      const curY = window.scrollY;
      const deltaY = curY - lastScrollY;
      const viewH = window.innerHeight || document.documentElement.clientHeight || 800;

      if (!autoCheckEnabled || nowMs() < suppressAutoUntil) {
        lastScrollY = curY;
        return;
      }

      // Skip huge jumps (e.g., scrollbar thumb dragging across multiple chapters)
      if (Math.abs(deltaY) > viewH * 1.35) {
        lastScrollY = curY;
        return;
      }
      lastScrollY = curY;

      const topbarH = 58;
      const doc = document.documentElement;
      const atPageBottom = (curY + viewH) >= (doc.scrollHeight - 36);
      const completeLine = atPageBottom ? (viewH - 36) : Math.max(topbarH + 72, viewH * 0.38);

      // Evaluate subsections before major sections so parent can complete in same pass
      const ordered = [];
      items.forEach((it) => { if (it.type === "sub") ordered.push(it); });
      items.forEach((it) => { if (it.type === "major") ordered.push(it); });

      let changed = false;
      ordered.forEach((item) => {
        if (doneSet.has(item.id)) return;
        const rect = item.el.getBoundingClientRect();
        if (rect.height <= 0) return;

        if (item.manualUnchecked) {
          // Only re-arm auto-check after user scrolls back up into the upper area of this item
          if (rect.top >= topbarH - 20 && rect.bottom > viewH * 0.55) {
            item.manualUnchecked = false;
          } else {
            return;
          }
        }

        if (rect.top <= viewH * 0.85 && rect.bottom > topbarH) {
          item.engaged = true;
        }

        if ((deltaY >= 0 || atPageBottom) && item.engaged && rect.bottom <= completeLine) {
          if (item.type === "major" && item.childIds.length > 0) {
            if (!item.childIds.every((cid) => doneSet.has(cid))) return;
          }
          doneSet.add(item.id);
          item.autoCheckedSession = true;
          // Keep expanded during the current session; collapses automatically on next page open
          item.el.classList.add("is-peek");
          changed = true;
        }
      });

      if (changed) {
        persist();
        syncUI();
      }
    }

    const scheduleAutoCheck = () => {
      if (scrollRafPending) return;
      scrollRafPending = true;
      window.requestAnimationFrame(onScrollAutoCheck);
    };

    window.addEventListener("scroll", scheduleAutoCheck, { passive: true });
    window.addEventListener("hashchange", () => suppressAutoScroll(750));

    function togglePeek(id, onlyWhenCollapsedDone) {
      const item = items.get(id);
      if (!item || !doneSet.has(id)) return;
      if (onlyWhenCollapsedDone && item.el.classList.contains("is-peek")) return;
      item.el.classList.toggle("is-peek");
      syncUI();
    }

    function revealTarget(id) {
      suppressAutoScroll(750);
      const item = items.get(id);
      if (item) {
        if (doneSet.has(id)) item.el.classList.add("is-peek");
        if (item.parentId && doneSet.has(item.parentId)) {
          const parent = items.get(item.parentId);
          if (parent) parent.el.classList.add("is-peek");
        }
        syncUI();
        return;
      }
      // If hash points to an element inside a section/subsection (e.g., #sec-1-1 or inner anchor)
      const targetEl = document.getElementById(id);
      if (!targetEl) return;
      const parentSub = targetEl.closest(".todo-subsec");
      if (parentSub && doneSet.has(parentSub.dataset.todoId)) {
        parentSub.classList.add("is-peek");
      }
      const parentSec = targetEl.closest("section.todo-section");
      if (parentSec && doneSet.has(parentSec.id)) {
        parentSec.classList.add("is-peek");
      }
      syncUI();
    }

    function setSearchQuery(q) {
      items.forEach((item) => {
        if (!q) {
          item.el.classList.remove("is-search-peek");
          return;
        }
        const match = item.el.textContent.toLowerCase().includes(q);
        item.el.classList.toggle("is-search-peek", match && doneSet.has(item.id));
      });
      if (typeof refreshProgressBarFn === "function") {
        window.requestAnimationFrame(refreshProgressBarFn);
      }
    }

    todoApi = { revealTarget, setSearchQuery, suppressAutoScroll };
    syncUI();

    // Auto-reveal deep-linked hash target on initial page load
    if (window.location.hash && window.location.hash.length > 1) {
      try {
        revealTarget(decodeURIComponent(window.location.hash.slice(1)));
      } catch (err) {
        // Ignore malformed hash
      }
    }
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */
  function boot() {
    initTheme();
    initCodeBlocks();
    initTodoProgress();
    initProgressBar();
    initTocAndSpy();
    initSidebarToggle();
    initQaToggle();
    initSearch();
    initKatex();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
