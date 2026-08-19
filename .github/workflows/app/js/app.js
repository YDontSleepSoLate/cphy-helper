/* app.js - 主控制器：页面渲染、交互、复习/自测会话、AI 分析工作台 */
"use strict";

(function (global) {
  const $ = id => document.getElementById(id);
  let TREE_DATA = null;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function stars(n) { return "★★★".slice(0, n) + "☆☆☆".slice(0, 3 - n); }

  function chips(arr, cls) {
    return (arr || []).map(x => '<span class="tag">' + esc(x) + "</span>").join("");
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  const App = {
    state: {
      tab: "review",
      review: null,
      quiz: null,
      chat: [],
      analyzeRunning: false,
      treeSearch: "",
      examFilter: { course: "", type: "", q: "" }
    },

    async init() {
      await DB.load();
      await this.loadTree();
      bindTabs();
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
        navigator.serviceWorker.register("sw.js").catch(() => { /* 离线缓存失败不影响使用 */ });
      }
      this.switchTab("review");
    },

    /* 思维导图知识树（data/knowledge_tree.json），加载失败时回退到“书→章→考点” */
    async loadTree() {
      try {
        const resp = await fetch("data/knowledge_tree.json");
        if (resp.ok) {
          const j = await resp.json();
          if (j && j.tree) { TREE_DATA = j.tree; this.state.treeOpen = {}; this.state.treeInited = false; }
        }
      } catch (e) { /* 本地回退 */ }
      if (this.state.tab === "tree") this.renderTree();
    },

    /* ================= 标签页切换 ================= */
    switchTab(name) {
      this.state.tab = name;
      document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
      document.querySelectorAll(".tabview").forEach(v => v.classList.remove("active"));
      const el = $("tab-" + name);
      if (el) el.classList.add("active");
      this.renderTab(name);
      window.scrollTo(0, 0);
    },

    renderTab(name) {
      ({ review: this.renderReview, analyze: this.renderAnalyze, tree: this.renderTree,
         quiz: this.renderQuiz, ask: this.renderAsk, exams: this.renderExams,
         stats: this.renderStats })[name].call(this);
    },

    /* ================= 📖 复习（百词斩式翻卡） ================= */
    renderReview() {
      const el = $("tab-review");
      const rv = this.state.review;
      if (rv && !rv.done) return this.renderReviewSession(el);
      const s = DB.get();
      const sel = this.selectedBooks();
      const inSel = c => !sel || sel.includes(SRS.cardBookId(c));
      const d = SRS.dueCards(sel || []);
      const due = d.due;
      const fresh = d.fresh;
      const dueCapped = d.dueTotal > due.length;
      const t = SRS.today();
      const log = s.logs[t] || { new: 0, review: 0 };
      const done = (log.new || 0) + (log.review || 0);
      const target = due.length + fresh.length || 1;
      const pct = Math.min(100, Math.round(done * 100 / target));
      const cs = SRS.cardStats();
      const selCards = s.cards.filter(inSel).length;
      const pendingCount = (s.analysis.pending || []).length;
      const planItem = planCurrent(s.plan);
      let planHtml = "";
      if (planItem) {
        planHtml = '<div class="card"><h3>📅 学习计划 · 第' + planItem.day + '天</h3><div style="font-weight:600">' + esc(planItem.title) + "</div>" +
          '<div style="margin-top:4px">' + chips(planItem.points) + "</div>" +
          (planItem.note ? '<p class="hint" style="margin-top:6px">' + esc(planItem.note) + "</p>" : "") +
          '<button class="btn ghost block" style="margin-top:8px" onclick="App.switchTab(\'analyze\')">查看完整计划</button></div>';
      }
      el.innerHTML =
        bookSelectorHtml(s) +
        '<div class="card"><h3>📖 今日复习</h3>' +
        '<div class="ring-wrap">' +
        ringSvg(pct) +
        '<div style="flex:1"><p style="margin:0">到期 <b>' + due.length + "</b> 张" +
        (dueCapped ? '（今日上限内，共 ' + d.dueTotal + ' 张到期）' : "") +
        ' · 新卡 <b>' + fresh.length + "</b> 张</p>" +
        '<p class="hint">今日已完成 <b>' + done + "</b> / " + target + " 张（所选书目共 " + selCards + " 张）</p></div></div>" +
        '<div class="btn-row" style="margin-top:10px">' +
        '<button class="btn grow" onclick="App.startReview(false)">开始复习（' + (due.length + fresh.length) + "）</button>" +
        '<button class="btn ghost" onclick="App.startReview(true)">全部卡片</button></div></div>' +
        (pendingCount ? '<div class="card" style="background:#fdf7ea"><h3>🤖 待审核考点</h3><p class="hint">AI 已提取 <b>' + pendingCount + "</b> 个新考点，待审核后导入知识库。</p>" +
          '<button class="btn warn block" onclick="App.switchTab(\'analyze\')">去审核</button></div>' : "") +
        planHtml +
        '<div class="card"><h3>🔥 打卡</h3><p class="hint">连续打卡 <b>' + SRS.streak() + "</b> 天。复习后系统按遗忘曲线安排下次复习时间（新卡→1天→6天→…）。</p></div>";
    },

    startReview(includeAll) {
      const ids = SRS.buildReviewSession(includeAll, this.selectedBooks() || []);
      if (!ids.length) { toast("暂无卡片可复习"); return; }
      this.state.review = { ids, idx: 0, done: false, revealed: false, showHint: false, doneCount: 0 };
      this.renderReview();
    },

    renderReviewSession(el) {
      const rv = this.state.review;
      if (rv.idx >= rv.ids.length) {
        rv.done = true;
        const total = rv.ids.length;
        el.innerHTML =
          '<div class="card" style="text-align:center;padding:34px 16px"><h3 style="justify-content:center">🎉 本轮完成</h3>' +
          '<div style="font-size:40px;margin:10px 0">' + (rv.doneCount === total ? "🏆" : "📚") + "</div>" +
          '<p>复习 <b>' + rv.doneCount + " / " + total + "</b> 张卡片</p>" +
          '<p class="hint">坚持就是胜利，明天按遗忘曲线再见这些考点。</p>' +
          '<div class="btn-row"><button class="btn block" onclick="App.finishReview()">完成</button></div></div>';
        return;
      }
      const s = DB.get();
      const card = s.cards.find(c => c.id === rv.ids[rv.idx]);
      if (!card) { rv.idx++; return this.renderReviewSession(el); }
      const point = s.points.find(p => p.id === card.pointId);
      const book = point && s.books.find(b => b.id === point.bookId);
      const pct = Math.round(rv.idx * 100 / rv.ids.length);
      let body;
      if (!rv.revealed) {
        body =
          '<div class="review-card">' +
          '<div class="rc-head"><span>' + esc(point ? point.chapter : "") + "</span><span>" + (rv.idx + 1) + " / " + rv.ids.length + "</span></div>" +
          '<div class="rc-front">' + esc(card.front) + "</div>" +
          (rv.showHint && card.hint ? '<div class="rc-meta" style="text-align:center">💡 ' + esc(card.hint) + "</div>" : "") +
          '<div class="btn-row"><button class="btn ghost grow" onclick="App.toggleHint()">💡 提示</button>' +
          '<button class="btn grow" onclick="App.revealCard()">显示答案</button></div></div>';
      } else {
        body =
          '<div class="review-card">' +
          '<div class="rc-head"><span>' + esc(point ? point.chapter : "") + "</span><span>" + (rv.idx + 1) + " / " + rv.ids.length + "</span></div>" +
          '<div class="rc-front" style="font-size:17px">' + esc(card.front) + "</div>" +
          '<div class="rc-back"><div class="back-title">答案</div><pre>' + esc(card.back) + "</pre>" +
          (card.hint ? '<div class="rc-meta" style="margin-top:8px">💡 ' + esc(card.hint) + "</div>" : "") +
          (card.mnemonic ? '<div class="rc-meta">🧠 ' + esc(card.mnemonic) + "</div>" : "") +
          (point && point.source ? '<div class="rc-meta">📚 ' + esc(point.source) + "</div>" : "") +
          '<div class="rc-meta">📚 ' + esc(book ? book.title : "") + (point && point.importance ? " · 重要度 " + stars(point.importance) : "") + "</div></div>" +
          '<div class="rate-row">' +
          '<button class="btn rate-0" onclick="App.rateCard(0)">重来</button>' +
          '<button class="btn rate-1" onclick="App.rateCard(1)">困难</button>' +
          '<button class="btn rate-2" onclick="App.rateCard(2)">良好</button>' +
          '<button class="btn rate-3" onclick="App.rateCard(3)">简单</button></div></div>';
      }
      el.innerHTML =
        '<div class="progress-line"><div style="width:' + pct + '%"></div></div>' +
        body +
        '<button class="btn ghost block" style="margin-top:10px" onclick="App.cancelReview()">退出复习</button>';
    },

    toggleHint() { this.state.review.showHint = !this.state.review.showHint; this.renderReview(); },
    revealCard() { this.state.review.revealed = true; this.state.review.showHint = false; this.renderReview(); },
    rateCard(r) {
      const rv = this.state.review;
      SRS.rate(rv.ids[rv.idx], r);
      rv.doneCount++;
      rv.idx++;
      rv.revealed = false;
      rv.showHint = false;
      this.renderReview();
    },
    finishReview() { this.state.review = null; this.renderReview(); },
    cancelReview() { this.state.review = null; this.renderReview(); },

    /* ================= 🤖 AI 分析 ================= */
    renderAnalyze() {
      const el = $("tab-analyze");
      const s = DB.get();
      const st = s.settings;
      const statusHtml = st.apiKey
        ? '<div class="api-status api-ok">● API 已配置：' + esc(st.apiModel) + " · " + esc(st.apiBase) + "</div>"
        : '<div class="api-status api-no">● 未配置 API Key：请在「🔥 打卡 → 设置」中填写（DeepSeek 等 OpenAI 兼容接口）</div>';
      const running = this.state.analyzeRunning;
      const sessions = s.analysis.sessions || [];
      const pending = s.analysis.pending || [];
      el.innerHTML =
        '<div class="card">' + statusHtml +
        '<div class="btn-row"><button class="btn ghost" onclick="App.testApi()">测试连接</button>' +
        '<button class="btn ghost" onclick="App.switchTab(\'stats\')">打开设置</button></div></div>' +
        /* ① 导入教材文本 */
        '<div class="card"><h3>① 导入教材文本</h3>' +
        '<p class="hint">粘贴教材原文（可用 OCR 流水线输出的清洗文本），或上传 .txt/.md 文件。AI 将按章节自动分块分析。</p>' +
        '<label>归属教材</label><select id="an-book">' +
        s.books.map(b => '<option value="' + b.id + '">' + esc(b.title) + "</option>").join("") +
        "</select>" +
        '<textarea id="an-text" placeholder="在此粘贴教材原文…"></textarea>' +
        '<div class="btn-row">' +
        '<button class="btn ghost" onclick="App.loadDemoText()">载入示例片段</button>' +
        '<button class="btn ghost" onclick="document.getElementById(\'text-file\').click()">选择文件</button>' +
        '<button class="btn" ' + (running ? "disabled" : "") + ' onclick="App.startAnalysis()">开始 AI 分析</button></div>' +
        (running ? '<div id="an-progress" class="ok-msg" style="margin-top:10px">准备中…</div>' : "") +
        '</div>' +
        /* ② 分析会话 */
        '<div class="card"><h3>② 分析会话</h3>' +
        (sessions.length ? sessions.map(x =>
          '<div class="chunk-item"><div class="c-head"><span>' + esc(x.title) + "</span><span>" + statusLabel(x.status) + "</span></div>" +
          '<div class="c-prev">' + x.chunkCount + " 个分块 · " + fmtDate(x.createdAt) + (x.error ? " · ⚠ " + esc(x.error.split("\n")[0]) : "") + "</div>" +
          '<div class="btn-row" style="margin-top:6px">' +
          '<button class="btn ghost small" onclick="App.viewSession(\'' + x.id + '\')">分块</button>' +
          '<button class="btn ghost small" ' + (running ? "disabled" : "") + ' onclick="App.startAnalysis(\'' + x.id + '\')">' + (x.status === "done" ? "重新分析" : "分析") + "</button>" +
          '<button class="btn bad small" onclick="App.delSession(\'' + x.id + '\')">删除</button></div></div>'
        ).join("") : '<div class="empty">还没有分析会话</div>') +
        '</div>' +
        /* ③ 待审核考点 */
        '<div class="card"><h3>③ 待审核考点（' + pending.length + "）</h3>" +
        (pending.length ? pending.map(p => pendingHtml(p)).join("") + '<div class="btn-row"><button class="btn good grow" onclick="App.commitPending()">导入所选（默认全部）</button><button class="btn bad" onclick="App.discardPending()">清空</button></div>'
          : '<div class="empty">暂无待审核考点。完成 AI 分析后，考点会出现在这里，审核后可一键导入知识库。</div>') +
        '</div>' +
        /* ④ 学习规划 */
        '<div class="card"><h3>④ AI 学习规划</h3>' +
        '<div class="inline-form"><input type="number" id="plan-days" value="30" min="3" max="90"><button class="btn" ' + (running ? "disabled" : "") + ' onclick="App.generatePlan()">生成计划</button></div>' +
        '<p class="hint">基于知识库考点，按“先高频核心、再扩展”的原则生成逐日计划，覆盖新学+复习+自测。</p>' +
        planHtml(s.plan) +
        (s.plan && s.plan.items.length ? '<button class="btn ghost block" style="margin-top:6px" onclick="App.clearPlan()">清除计划</button>' : "") +
        '</div>';
      const ta = $("an-text");
      if (ta && this.state.lastText) ta.value = this.state.lastText;
    },

    testApi() {
      const btn = event.target;
      btn.disabled = true; btn.textContent = "测试中…";
      Api.test().then(r => { toast("连接成功：" + r); btn.disabled = false; btn.textContent = "测试连接"; })
        .catch(e => { toast(e.message, true); btn.disabled = false; btn.textContent = "测试连接"; });
    },

    loadDemoText() {
      this.state.lastText = Analyze.demoText();
      const ta = $("an-text");
      if (ta) ta.value = this.state.lastText;
    },

    onTextFile(file) {
      const reader = new FileReader();
      reader.onload = () => {
        this.state.lastText = String(reader.result || "");
        const ta = $("an-text");
        if (ta) ta.value = this.state.lastText;
        toast("已载入文件：" + file.name);
      };
      reader.readAsText(file, "utf-8");
    },

    async startAnalysis(sessionId) {
      if (this.state.analyzeRunning) return;
      const ta = $("an-text");
      if (ta && ta.value.trim()) this.state.lastText = ta.value;
      let session;
      try {
        if (sessionId) {
          session = DB.get().analysis.sessions.find(x => x.id === sessionId);
          if (!session) throw new Error("会话不存在");
        } else {
          const text = this.state.lastText || "";
          if (!text.trim()) { toast("请先粘贴教材文本", true); return; }
          const title = "粘贴文本 " + SRS.today();
          const bookSel = $("an-book");
          const bookId = bookSel ? bookSel.value : "";
          session = Analyze.importSession(title, text, "paste", bookId);
        }
      } catch (e) { toast(e.message, true); return; }
      this.state.analyzeRunning = true;
      this.renderAnalyze();
      const prog = $("an-progress");
      try {
        const r = await Analyze.runAnalysis(session.id, (i, total, msg) => {
          if (prog) prog.textContent = "AI 分析中… " + msg + "（此步骤需调用 API，请稍候）";
        });
        toast("分析完成：提取 " + r.total + " 个候选考点，新增 " + r.added + " 个待审核");
      } catch (e) {
        toast("分析失败：" + e.message, true);
      } finally {
        this.state.analyzeRunning = false;
        this.renderAnalyze();
      }
    },

    viewSession(id) {
      const s = DB.get();
      const x = s.analysis.sessions.find(y => y.id === id);
      if (!x) return;
      const html = '<h3>分块预览 · ' + esc(x.title) + "</h3>" +
        x.chunks.map(c => '<div class="chunk-item"><div class="c-head"><span>#' + (c.seq + 1) + " " + esc(c.chapter) + "</span><span>" + c.text.length + " 字</span></div>" +
          '<div class="c-prev" style="max-height:90px;overflow-y:auto">' + esc(c.text.slice(0, 300)) + "</div></div>").join("");
      openModal(html);
    },

    delSession(id) {
      if (!confirm("删除该分析会话？")) return;
      const s = DB.get();
      s.analysis.sessions = s.analysis.sessions.filter(x => x.id !== id);
      s.analysis.pending = s.analysis.pending.filter(p => p.sessionId !== id);
      DB.save();
      this.renderAnalyze();
    },

    editPending(id) {
      const s = DB.get();
      const p = s.analysis.pending.find(x => x.id === id);
      if (!p) return;
      p.title = ($("pe-title-" + id) || { value: p.title }).value.trim() || p.title;
      p.summary = ($("pe-summary-" + id) || { value: p.summary }).value;
      p.content = ($("pe-content-" + id) || { value: p.content }).value;
      p.importance = parseInt(($("pe-imp-" + id) || { value: p.importance }).value, 10) || p.importance;
      p.hint = ($("pe-hint-" + id) || { value: p.hint }).value;
      p.mnemonic = ($("pe-mnemonic-" + id) || { value: p.mnemonic }).value;
      DB.save();
      toast("已保存");
      this.renderAnalyze();
    },

    commitPending() {
      const s = DB.get();
      const checked = s.analysis.pending.filter(p => {
        const cb = $("pd-" + p.id);
        return !cb || cb.checked;
      }).map(p => p.id);
      if (!checked.length) { toast("请选择要导入的考点", true); return; }
      const n = Analyze.commitPending(checked);
      toast("已导入 " + n + " 个考点到知识库（含记忆卡与自测题）");
      this.renderAnalyze();
    },

    discardPending() {
      if (!confirm("清空全部待审核考点？")) return;
      DB.get().analysis.pending = [];
      DB.save();
      this.renderAnalyze();
    },

    async generatePlan() {
      const days = parseInt(($("plan-days") || {}).value, 10) || 30;
      const btn = event.target;
      btn.disabled = true; btn.textContent = "生成中…";
      try {
        await Analyze.generatePlan(days);
        toast("学习计划已生成");
      } catch (e) {
        toast(e.message, true);
      } finally {
        btn.disabled = false; btn.textContent = "生成计划";
        this.renderAnalyze();
      }
    },

    clearPlan() {
      DB.get().plan = { updatedAt: null, items: [] };
      DB.save();
      this.renderAnalyze();
    },

    /* ================= 🌳 框架 ================= */
    renderTree() {
      const el = $("tab-tree");
      const s = DB.get();
      const q = (this.state.treeSearch || "").trim().toLowerCase();
      const recCount = s.points.filter(p => !p.background).length;
      const bgCount = s.points.length - recCount;
      if (TREE_DATA) {
        const open = this.state.treeOpen;
        if (!this.state.treeInited) {
          this.state.treeInited = true;
          this.defaultOpen(TREE_DATA, 0);
        }
        const root = this.renderTreeNode(TREE_DATA, 0, q, open);
        el.innerHTML =
          '<div class="card"><h3>🧠 知识体系思维导图</h3>' +
          '<input type="text" id="tree-q" placeholder="搜索考点 / 关键词 / 人物…" value="' + esc(q) + '" onkeyup="App.treeSearch(this.value)">' +
          '<div class="btn-row" style="margin-top:8px">' +
          '<button class="btn ghost small" onclick="App.expandTree()">展开全部</button>' +
          '<button class="btn ghost small" onclick="App.collapseTree()">收起全部</button></div>' +
          '<p class="hint">背诵考点 <b>' + recCount + "</b> 个" +
          (bgCount ? " · 背景知识 <b>" + bgCount + "</b> 条（仅辅助理解，不背诵）" : "") +
          "。点击分支展开，点击考点查看详情。</p></div>" +
          (root ? '<div class="card mm-node mm-root">' + root.html + "</div>" : '<div class="card empty">暂无知识树数据</div>');
        return;
      }
      /* 回退：书 → 章 → 考点 */
      const books = s.books.map(b => {
        const pts = s.points.filter(p => p.bookId === b.id);
        return { book: b, pts };
      }).filter(x => x.pts.length);
      let html =
        '<div class="card"><h3>🔍 知识框架</h3>' +
        '<input type="text" id="tree-q" placeholder="搜索考点 / 关键词…" value="' + esc(q) + '" onkeyup="App.treeSearch(this.value)">' +
        '<p class="hint">背诵考点 <b>' + recCount + "</b> 个" +
        (bgCount ? " · 背景知识 <b>" + bgCount + "</b> 条（仅辅助理解，不背诵）" : "") +
        " · <b>" + s.cards.length + "</b> 张记忆卡。点击考点查看详情。</p></div>";
      if (!books.length) {
        html += '<div class="card empty">知识库为空。请到「🤖 分析」导入教材文本，用 AI 提取考点。</div>';
      }
      for (const { book, pts } of books) {
        const chapters = {};
        for (const p of pts) (chapters[p.chapter || "未分章"] = chapters[p.chapter || "未分章"] || []).push(p);
        const chapterHtml = Object.keys(chapters).map(ch => {
          const items = chapters[ch]
            .filter(p => !q || [p.title, (p.keywords || []).join(" "), p.summary].join(" ").toLowerCase().includes(q))
            .map(p =>
              '<div class="tree-row tree-point" onclick="App.openPoint(\'' + p.id + '\')">' +
              '<span class="grow t">' + esc(p.title) + ' <span class="imp">' + stars(p.importance) + "</span></span>" +
              '<span class="hint">' + (p.types || []).slice(0, 2).join("/") + "</span></div>"
            ).join("");
          return items ? '<div class="tree-child">' + items + "</div>" : "";
        }).join("");
        html += '<div class="card tree-book"><div class="tree-row"><span class="grow t">📚 ' + esc(book.title) + "</span><span class='hint'>" + pts.length + " 考点</span></div>" + chapterHtml + "</div>";
      }
      el.innerHTML = html;
    },

    defaultOpen(n, depth) {
      if (depth <= 2) this.state.treeOpen[n.id] = true;
      for (const c of (n.children || [])) this.defaultOpen(c, depth + 1);
    },

    pointMatch(p, q) {
      return [p.title, (p.keywords || []).join(" "), p.summary].join(" ").toLowerCase().includes(q);
    },

    renderTreeNode(n, depth, q, open, hideCount) {
      const s = DB.get();
      const kids = n.children || [];
      const search = !!q;
      const isBg = !hideCount && String(n.title || "").includes("理解背景知识库");
      let content = "", count = 0;
      if (!kids.length) {
        let pts = (n.pointIds || []).map(id => s.points.find(p => p.id === id)).filter(Boolean);
        if (q) pts = pts.filter(p => this.pointMatch(p, q));
        count = pts.length;
        if (!count) return null;
        content = pts.map(p =>
          '<div class="tree-row tree-point mm-point" onclick="App.openPoint(\'' + p.id + '\')">' +
          '<span class="grow t">' + esc(p.title) + ' <span class="imp">' + stars(p.importance) + "</span></span>" +
          '<span class="hint">' + (p.types || []).slice(0, 2).join("/") + "</span></div>").join("");
      } else {
        for (const c of kids) {
          const r = this.renderTreeNode(c, depth + 1, q, open, hideCount || isBg);
          if (!r) continue;
          count += r.count;
          content += r.html;
        }
        if (!count && !search) return null;
        if (!count && search) return null;
      }
      const expanded = search || !!open[n.id];
      const arrow = expanded && content ? "▾" : "▸";
      const badgeHtml = hideCount ? "" : '<span class="mm-count">' + (search ? "命中 " + count : String(count)) + "</span>";
      const note = expanded && n.note ? '<div class="mm-note">' + esc(n.note) + "</div>" : "";
      const childrenHtml = expanded && content ? '<div class="mm-node">' + content + "</div>" : "";
      const row = '<div class="mm-row mm-depth-' + depth + '"' + (search ? "" : ' onclick="App.toggleTree(\'' + n.id + '\')"') + ">" +
        '<span class="mm-toggle">' + arrow + "</span>" +
        '<span class="mm-title">' + esc(n.title) + "</span>" +
        badgeHtml + "</div>";
      return { html: row + note + childrenHtml, count };
    },

    toggleTree(id) {
      const open = this.state.treeOpen;
      open[id] = !open[id];
      this.renderTree();
    },

    expandTree() {
      const open = this.state.treeOpen;
      const walk = n => { open[n.id] = true; (n.children || []).forEach(walk); };
      walk(TREE_DATA);
      this.renderTree();
    },

    collapseTree() {
      const open = this.state.treeOpen;
      const walk = n => { open[n.id] = false; (n.children || []).forEach(walk); };
      walk(TREE_DATA);
      this.state.treeInited = true;
      this.renderTree();
    },

    treeSearch(v) {
      this.state.treeSearch = v;
      this.renderTree();
    },

    /* 考点顺序（思维导图深度优先；无树数据时回退书→章），用于上一条/下一条导航 */
    pointOrder() {
      const s = DB.get();
      const q = (this.state.treeSearch || "").trim().toLowerCase();
      const order = [];
      if (TREE_DATA) {
        const walk = n => {
          const kids = n.children || [];
          if (!kids.length) {
            (n.pointIds || []).forEach(id => {
              const p = s.points.find(x => x.id === id);
              if (p && (!q || this.pointMatch(p, q))) order.push(p.id);
            });
            return;
          }
          kids.forEach(walk);
        };
        walk(TREE_DATA);
        return order;
      }
      for (const b of s.books) {
        const pts = s.points.filter(p => p.bookId === b.id);
        const chapters = {};
        for (const p of pts) (chapters[p.chapter || "未分章"] = chapters[p.chapter || "未分章"] || []).push(p);
        for (const ch of Object.keys(chapters)) {
          for (const p of chapters[ch]) {
            if (q && ![p.title, (p.keywords || []).join(" "), p.summary].join(" ").toLowerCase().includes(q)) continue;
            order.push(p.id);
          }
        }
      }
      return order;
    },

    openPoint(id) {
      const s = DB.get();
      const p = s.points.find(x => x.id === id);
      if (!p) return;
      const book = s.books.find(b => b.id === p.bookId);
      const card = s.cards.find(c => c.pointId === id);
      const related = s.exams.filter(e =>
        (e.pointIds || []).includes(id) ||
        (e.tags || []).some(t => (p.keywords || []).map(k => k.toLowerCase()).includes(String(t).toLowerCase()) || (p.title || "").includes(t)));
      const order = this.pointOrder();
      const idx = order.indexOf(id);
      const prev = idx > 0 ? order[idx - 1] : null;
      const next = idx >= 0 && idx < order.length - 1 ? order[idx + 1] : null;
      const navBtn = (target, label, arrow) =>
        '<button class="btn ghost small" ' + (target ? 'onclick="App.openPoint(\'' + target + '\')"' : "disabled") + ">" + arrow + " " + label + "</button>";
      const html =
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
        navBtn(prev, "上一条", "‹") +
        '<span class="hint">' + (idx >= 0 ? (idx + 1) + " / " + order.length : "") + "</span>" +
        navBtn(next, "下一条", "›") +
        "</div>" +
        '<h3>' + esc(p.title) + "</h3>" +
        '<div>' + chips(p.keywords) + '<span class="badge light">' + esc(book ? book.title : "") + " · " + esc(p.chapter || "未分章") + "</span>" +
        '<span class="badge light">重要度 ' + stars(p.importance) + "</span></div>" +
        (p.source ? '<p class="hint" style="margin-top:6px">📚 出处：' + esc(p.source) + (p.branch ? "　🧭 " + esc(p.branch) : "") + "</p>" : "") +
        '<p style="font-weight:600;margin:10px 0 4px">概述</p><p style="margin:0">' + esc(p.summary || "（无）") + "</p>" +
        '<p style="font-weight:600;margin:10px 0 4px">内容</p><pre style="white-space:pre-wrap;font-family:inherit;margin:0;font-size:13.5px">' + esc(p.content || "") + "</pre>" +
        (p.hint || p.mnemonic ? '<p class="hint" style="margin-top:8px">💡 ' + esc(p.hint || "") + (p.mnemonic ? "　🧠 " + esc(p.mnemonic) : "") + "</p>" : "") +
        '<div style="margin-top:8px">' + (p.types || []).map(t => '<span class="tag">' + esc(t) + "</span>").join("") + "</div>" +
        (related.length ? '<p style="font-weight:600;margin:10px 0 4px">相关真题</p>' + related.map(e => '<div class="small">' + '<span class="badge light">' + esc(e.year) + "</span>" + esc(e.question) + "</div>").join("") : "") +
        '<div class="btn-row" style="margin-top:14px">' +
        '<button class="btn grow" onclick="App.studyNow(\'' + id + '\')">加入今日复习</button>' +
        '<button class="btn ghost" onclick="App.editPoint(\'' + id + '\')">编辑</button>' +
        '<button class="btn bad" onclick="App.delPoint(\'' + id + '\')">删除</button></div>' +
        '<p class="hint">' + (card ? "记忆卡：" + (card.status === "new" ? "新卡" : "已学 " + card.reps + " 次 · 下次 " + card.due) : "") + "</p>";
      openModal(html);
    },

    studyNow(id) {
      const s = DB.get();
      const card = s.cards.find(c => c.pointId === id);
      if (!card) return;
      card.due = SRS.today();
      if (card.status !== "new") { card.status = "learning"; card.interval = 0; }
      DB.save();
      closeModal();
      toast("已加入今日复习队列");
      this.switchTab("review");
    },

    editPoint(id) {
      const s = DB.get();
      const p = s.points.find(x => x.id === id);
      if (!p) return;
      const html =
        '<h3>编辑考点</h3>' +
        '<label>标题</label><input type="text" id="ep-title" value="' + esc(p.title) + '">' +
        '<label>章节</label><input type="text" id="ep-chapter" value="' + esc(p.chapter || "") + '">' +
        '<label>关键词（逗号分隔）</label><input type="text" id="ep-kw" value="' + esc((p.keywords || []).join(",")) + '">' +
        '<label>重要度</label><select id="ep-imp">' + [1, 2, 3].map(n => '<option value="' + n + '"' + (p.importance === n ? " selected" : "") + ">" + stars(n) + "</option>").join("") + "</select>" +
        '<label>概述</label><textarea id="ep-summary">' + esc(p.summary || "") + "</textarea>" +
        '<label>内容</label><textarea id="ep-content" style="min-height:150px">' + esc(p.content || "") + "</textarea>" +
        '<label>提示</label><input type="text" id="ep-hint" value="' + esc(p.hint || "") + '">' +
        '<label>助记</label><input type="text" id="ep-mnemonic" value="' + esc(p.mnemonic || "") + '">' +
        '<button class="btn block" style="margin-top:8px" onclick="App.savePoint(\'' + id + '\')">保存</button>';
      openModal(html);
    },

    savePoint(id) {
      const s = DB.get();
      const p = s.points.find(x => x.id === id);
      if (!p) return;
      p.title = $("ep-title").value.trim() || p.title;
      p.chapter = $("ep-chapter").value.trim() || "未分章";
      p.keywords = $("ep-kw").value.split(/[,，]/).map(k => k.trim()).filter(Boolean);
      p.importance = parseInt($("ep-imp").value, 10) || 1;
      p.summary = $("ep-summary").value;
      p.content = $("ep-content").value;
      p.hint = $("ep-hint").value;
      p.mnemonic = $("ep-mnemonic").value;
      const card = s.cards.find(c => c.pointId === id);
      if (card) { card.front = card.front.indexOf("？") >= 0 ? card.front : p.title; card.hint = p.hint || p.keywords.join("、"); card.mnemonic = p.mnemonic; }
      card.back = [p.summary, p.content].filter(Boolean).join("\n\n") || p.title;
      DB.save();
      closeModal();
      toast("已保存");
      this.renderTree();
    },

    delPoint(id) {
      if (!confirm("删除该考点及其记忆卡、自测题？")) return;
      const s = DB.get();
      if (!Array.isArray(s.deletedPointIds)) s.deletedPointIds = [];
      s.deletedPointIds.push(id);   // 记录删除，避免外部知识库刷新后复活
      s.points = s.points.filter(p => p.id !== id);
      s.cards = s.cards.filter(c => c.pointId !== id);
      s.questions = s.questions.filter(q => q.pointId !== id);
      DB.save();
      closeModal();
      toast("已删除");
      this.renderTree();
    },

    /* ================= ✏️ 自测 ================= */
    renderQuiz() {
      const el = $("tab-quiz");
      if (this.state.quiz) return this.renderQuizSession(el);
      const s = DB.get();
      el.innerHTML =
        '<div class="card"><h3>✏️ 自测设置</h3>' +
        '<label>范围（教材，可多选；全不选=全部教材）</label><div>' +
        s.books.map(b => '<label class="inline"><input type="checkbox" class="q-book" value="' + b.id + '" checked> ' + esc(b.title) + "</label>").join("") + "</div>" +
        '<label>题型（可多选）</label><div>' +
        [["choice", "选择"], ["judge", "判断"], ["fill", "填空"], ["short", "简答/名词解释"]].map(t =>
          '<label class="inline"><input type="checkbox" class="q-type" value="' + t[0] + '" checked> ' + t[1] + "</label>").join("") + "</div>" +
        '<label>题目数量</label><select id="q-count">' + [5, 10, 15, 20].map(n => '<option value="' + n + '"' + (n === 10 ? " selected" : "") + ">" + n + " 题</option>").join("") + "</select>" +
        '<button class="btn block" onclick="App.startQuiz()">开始自测</button></div>' +
        '<div class="card"><h3>题库统计</h3><p class="hint">当前题目 <b>' + s.questions.length + "</b> 道（含 AI 生成与自定义）。</p></div>";
    },

    startQuiz() {
      const types = Array.from(document.querySelectorAll(".q-type:checked")).map(c => c.value);
      const bookIds = Array.from(document.querySelectorAll(".q-book:checked")).map(c => c.value);
      const opts = { types, count: parseInt($("q-count").value, 10) || 10, bookIds };
      const sess = Quiz.buildSession(opts);
      if (!sess.items.length) { toast("题库中暂无符合条件的题目", true); return; }
      this.state.quiz = { items: sess.items, idx: 0, results: [], answered: false, given: "", meta: sess.meta };
      this.renderQuiz();
    },

    renderQuizSession(el) {
      const z = this.state.quiz;
      if (z.idx >= z.items.length) {
        const total = z.results.filter(r => r !== null).length;
        const correct = z.results.filter(r => r === true).length;
        el.innerHTML =
          '<div class="card" style="text-align:center;padding:34px 16px"><h3 style="justify-content:center">📊 自测完成</h3>' +
          '<div style="font-size:40px;margin:10px 0">' + (correct / Math.max(1, total) >= 0.8 ? "🌟" : "💪") + "</div>" +
          '<p>答对 <b>' + correct + " / " + total + "</b> 题</p>" +
          '<p class="hint">正确率 ' + Math.round(correct * 100 / Math.max(1, total)) + "%（已计入打卡统计）</p>" +
          '<div class="btn-row"><button class="btn block" onclick="App.finishQuiz()">完成</button></div></div>';
        return;
      }
      const q = z.items[z.idx];
      const point = DB.get().points.find(p => p.id === q.pointId);
      const qSource = q.source || (point && point.source) || "";
      let inputHtml = "";
      if (q.type === "choice") {
        inputHtml = q.options.map((o, i) =>
          '<button class="btn ghost block" style="margin-bottom:8px;text-align:left" onclick="App.quizChoice(' + i + ')">' + String.fromCharCode(65 + i) + ". " + esc(o) + "</button>").join("");
      } else if (q.type === "judge") {
        inputHtml = '<div class="btn-row">' +
          '<button class="btn ghost grow" onclick="App.quizAnswer(\'正确\')">正确</button>' +
          '<button class="btn ghost grow" onclick="App.quizAnswer(\'错误\')">错误</button></div>';
      } else if (q.type === "fill") {
        inputHtml = '<input type="text" id="q-input" placeholder="填写答案（多个空用；分隔）">' +
          '<button class="btn block" onclick="App.quizAnswer(document.getElementById(\'q-input\').value)">提交</button>';
      } else {
        inputHtml = '<textarea id="q-input" placeholder="简要写出要点，自评对错"></textarea>' +
          '<div class="btn-row"><button class="btn good grow" onclick="App.quizAnswer(\'__self_ok__\')">✓ 我会了</button>' +
          '<button class="btn bad grow" onclick="App.quizAnswer(\'__self_no__\')">✗ 不会</button></div>';
      }
      let feedback = "";
      if (z.answered) {
        const last = z.results[z.results.length - 1];
        const given = (z.given === "__self_ok__" || z.given === "__self_no__") ? "" : z.given;
        let optFeedback = "";
        if (q.type === "choice" && Array.isArray(q.options) && q.options.length) {
          const notes = Array.isArray(q.optionNote) ? q.optionNote : [];
          optFeedback = q.options.map((o, i) => {
            const isCorrect = Quiz.check(q, o);
            const note = notes[i] || "";
            const chosen = z.given === o;
            return '<div class="opt-line ' + (isCorrect ? "opt-correct" : "opt-wrong") + (chosen ? " opt-chosen" : "") + '">' +
              (isCorrect ? "✓" : "✗") + " " + String.fromCharCode(65 + i) + ". " + esc(o) +
              (note ? '<div class="opt-note">' + esc(note) + "</div>" : "") + "</div>";
          }).join("");
        }
        feedback = '<div class="' + (last === true ? "ok-msg" : "err-msg") + '" style="margin-top:10px">' +
          (last === true ? "✓ 回答正确" : "✗ 回答有误 / 自评不会") +
          (given ? '<div style="margin-top:4px">你的答案：' + esc(given) + "</div>" : "") +
          '<div style="margin-top:4px">参考答案：' + esc(q.answer) + "</div></div>" +
          (qSource ? '<p class="hint" style="margin:8px 0 0">📚 出处：' + esc(qSource) + "</p>" : "") +
          optFeedback +
          (q.explanation ? '<div class="q-expl">📖 解析：' + esc(q.explanation) + "</div>" : "") +
          '<button class="btn block" onclick="App.nextQuiz()">下一题</button>';
      }
      el.innerHTML =
        '<div class="card"><div class="progress-line"><div style="width:' + Math.round(z.idx * 100 / z.items.length) + '%"></div></div>' +
        '<p class="hint">' + typeName(q.type) + " · " + (point ? esc(point.chapter || "") : "") + " · " + (z.idx + 1) + " / " + z.items.length + "</p>" +
        (qSource ? '<p class="hint" style="margin:0 0 4px">📚 ' + esc(qSource) + "</p>" : "") +
        '<div style="font-size:16px;font-weight:600;margin:8px 0 12px">' + esc(q.question) + "</div>" +
        inputHtml + feedback +
        '<button class="btn ghost block" style="margin-top:10px" onclick="App.cancelQuiz()">退出自测</button></div>';
    },

    quizChoice(i) {
      const z = this.state.quiz;
      if (z.answered || !z || !z.items[z.idx]) return;
      const opt = z.items[z.idx].options[i];
      this.quizAnswer(opt != null ? opt : "");
    },

    quizAnswer(ans) {
      const z = this.state.quiz;
      if (z.answered) return;
      const q = z.items[z.idx];
      let result;
      if (ans === "__self_ok__") result = true;
      else if (ans === "__self_no__") result = false;
      else result = Quiz.check(q, ans);
      z.results.push(result);
      z.given = ans;
      z.answered = true;
      this.renderQuiz();
    },

    nextQuiz() {
      const z = this.state.quiz;
      z.idx++; z.answered = false;
      this.renderQuiz();
    },

    finishQuiz() {
      const z = this.state.quiz;
      Quiz.recordResults(z.items, z.results);
      this.state.quiz = null;
      this.renderQuiz();
    },

    cancelQuiz() { this.state.quiz = null; this.renderQuiz(); },

    /* ================= 💬 问答 ================= */
    renderAsk() {
      const el = $("tab-ask");
      const s = DB.get();
      const hasKey = !!s.settings.apiKey;
      const msgs = this.state.chat.map(m =>
        '<div class="chat-msg ' + m.role + '">' + esc(m.text) + "</div>" +
        (m.sources && m.sources.length ? '<div>' + m.sources.map(p => '<span class="src-chip" onclick="App.openPoint(\'' + p.id + '\')">' + esc(p.title) + "</span>").join("") + "</div>" : "")
      ).join("");
      el.innerHTML =
        '<div class="card">' +
        '<p class="hint" style="margin:0 0 8px">' + (hasKey ? "AI 模式：将基于知识库检索 + AI 组织答案" : "本地模式：知识库检索回答（配置 API Key 后升级为 AI 完整回答）") + "</p>" +
        '<div class="chat-box" id="chat-box">' + (msgs || '<div class="empty">试试提问：什么是玄德？</div>') + "</div>" +
        '<div class="chat-input-row"><input type="text" id="ask-input" placeholder="输入问题…" onkeydown="if(event.key===\'Enter\')App.sendAsk()">' +
        '<button class="btn" onclick="App.sendAsk()">发送</button></div></div>';
      const box = $("chat-box");
      if (box) box.scrollTop = box.scrollHeight;
    },

    async sendAsk() {
      const inp = $("ask-input");
      const q = inp.value.trim();
      if (!q) return;
      inp.value = "";
      this.state.chat.push({ role: "user", text: q });
      this.renderAsk();
      const hasKey = !!DB.get().settings.apiKey;
      const msg = $("chat-box");
      const loading = document.createElement("div");
      loading.className = "chat-msg ai";
      loading.textContent = "思考中…";
      if (msg) { msg.appendChild(loading); msg.scrollTop = msg.scrollHeight; }
      try {
        const r = hasKey ? await Ask.aiAnswer(q) : Ask.localAnswer(q);
        this.state.chat.push({ role: "ai", text: r.answer, sources: r.sources || [] });
      } catch (e) {
        this.state.chat.push({ role: "ai", text: "出错：" + e.message });
      }
      this.renderAsk();
    },

    /* ================= 📊 真题 ================= */
    renderExams() {
      const el = $("tab-exams");
      const s = DB.get();
      const exams = s.exams || [];
      const f = this.state.examFilter || { course: "", type: "", q: "" };
      const q = (f.q || "").trim().toLowerCase();
      const filtered = exams.filter(e =>
        (!f.course || e.course === f.course) &&
        (!f.type || e.type === f.type) &&
        (!q || (e.question || "").toLowerCase().includes(q) || (e.tags || []).join(" ").toLowerCase().includes(q)));
      /* 近年 → 2026…2012 → 未标注（从近到远） */
      const yrRank = y => y === "近年" ? 0 : (/^\d{4}$/.test(String(y)) ? 1 : 2);
      filtered.sort((a, b) => {
        const ra = yrRank(a.year), rb = yrRank(b.year);
        if (ra !== rb) return ra - rb;
        if (ra === 1) return Number(b.year) - Number(a.year);
        return String(a.year).localeCompare(String(b.year));
      });
      const subjOf = e => e.course === "888" ? "哲学专题" : e.course === "673" ? "哲学综合" : (e.subject || "未分类");
      const subjects = new Set(filtered.map(subjOf)).size;
      const years = new Set(filtered.map(e => e.year)).size;
      const freq = {};
      filtered.forEach(e => (e.tags || []).forEach(t => { freq[t] = (freq[t] || 0) + 1; }));
      const top = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 8);
      const maxF = Math.max(1, ...Object.values(freq));
      const courses = Array.from(new Set(exams.map(e => e.course))).sort();
      const types = Array.from(new Set(exams.map(e => e.type))).filter(Boolean).sort();
      const sel = v => v ? "selected" : "";
      el.innerHTML =
        '<div class="card"><h3>📊 考频统计</h3><div class="stat-row">' +
        '<div class="stat-box"><div class="num">' + filtered.length + '</div><div class="lbl">当前列表</div></div>' +
        '<div class="stat-box"><div class="num">' + exams.length + '</div><div class="lbl">真题总数</div></div>' +
        '<div class="stat-box"><div class="num">' + subjects + '</div><div class="lbl">科目数</div></div>' +
        '<div class="stat-box"><div class="num">' + years + '</div><div class="lbl">覆盖年份</div></div></div>' +
        (top.length ? "<p style='margin:10px 0 4px'><b>高频考点 TOP：</b></p>" + top.map(t =>
          '<div style="display:flex;align-items:center;gap:8px;margin-top:6px">' +
          '<span style="width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px">' + esc(t) + "</span>" +
          '<div class="bar-wrap" style="flex:1"><div style="width:' + Math.round(freq[t] * 100 / maxF) + '%"></div></div>' +
          '<span class="hint">' + freq[t] + "</span></div>").join("") : "") +
        "</div>" +
        '<div class="card"><h3>真题列表</h3>' +
        '<div class="inline-form">' +
        '<select id="ex-f-course" onchange="App.examFilterChange(\'course\', this.value)"><option value=""' + sel(!f.course) + '>全部科目</option>' +
        courses.map(c => '<option value="' + esc(c) + '"' + sel(f.course === c) + ">" + esc(c) + "（" + (c === "673" ? "哲学综合" : "哲学专题") + "）</option>").join("") + "</select>" +
        '<select id="ex-f-type" onchange="App.examFilterChange(\'type\', this.value)"><option value=""' + sel(!f.type) + '>全部题型</option>' +
        types.map(t => '<option value="' + esc(t) + '"' + sel(f.type === t) + ">" + esc(t) + "</option>").join("") + "</select></div>" +
        '<input type="text" id="ex-f-q" placeholder="搜索题干 / 标签…" value="' + esc(f.q || "") + '" onkeyup="App.examFilterChange(\'q\', this.value)">' +
        (filtered.length ? filtered.map(e =>
          '<div style="padding:8px 0;border-bottom:1px solid var(--line)">' +
          '<span class="badge">' + esc(e.year) + "</span><span class='badge light'>" + esc(e.course ? e.course + " · " + subjOf(e) : subjOf(e)) + "</span><span class='badge light'>" + esc(e.type || "") + "</span>" + chips(e.tags) +
          '<button class="btn bad small" style="float:right;padding:3px 8px" onclick="App.delExam(\'' + e.id + '\')">删</button>' +
          '<div style="margin-top:4px;clear:both">' + esc(e.question) + "</div></div>").join("") : '<div class="empty">没有符合条件的真题</div>') +
        "</div>" +
        '<div class="card"><h3>＋ 添加真题</h3>' +
        '<div class="inline-form"><input type="number" id="ex-year" placeholder="年份（如 2024）"><input type="text" id="ex-subject" placeholder="科目"></div>' +
        '<input type="text" id="ex-question" placeholder="题目内容">' +
        '<input type="text" id="ex-tags" placeholder="考点标签（逗号分隔，如：仁,孔子）">' +
        '<button class="btn block" onclick="App.addExam()">添加</button></div>';
    },

    examFilterChange(key, val) {
      this.state.examFilter = this.state.examFilter || { course: "", type: "", q: "" };
      this.state.examFilter[key] = val;
      this.renderExams();
    },

    addExam() {
      const s = DB.get();
      const year = $("ex-year").value.trim();
      const subject = $("ex-subject").value.trim() || "中国哲学";
      const question = $("ex-question").value.trim();
      const tags = $("ex-tags").value.split(/[,，]/).map(t => t.trim()).filter(Boolean);
      if (!year || !question) { toast("请填写年份和题目", true); return; }
      s.exams.unshift({ id: DB.newId("e"), year, subject, question, tags });
      DB.save();
      toast("已添加真题");
      this.renderExams();
    },

    delExam(id) {
      if (!confirm("删除该真题？")) return;
      const s = DB.get();
      s.exams = s.exams.filter(e => e.id !== id);
      if (!Array.isArray(s.deletedExamIds)) s.deletedExamIds = [];
      s.deletedExamIds.push(id);
      DB.save();
      this.renderExams();
    },

    /* ================= 🔥 打卡 ================= */
    renderStats() {
      const el = $("tab-stats");
      const s = DB.get();
      const t = Stats.totals();
      const hm = Stats.heatmap(12);
      const books = s.books.map(b => {
        const pts = s.points.filter(p => p.bookId === b.id);
        const learned = s.cards.filter(c => c.status !== "new" && pts.some(p => p.id === c.pointId)).length;
        return { title: b.title, total: pts.length, learned };
      }).filter(b => b.total);
      el.innerHTML =
        '<div class="card"><h3>🔥 打卡热力图（近 12 周）</h3>' +
        '<div class="weekday-lbl">' + hm.weekdayLabels.map(d => "<span>" + d + "</span>").join("") + "</div>" +
        '<div class="heat-grid">' + hm.cells.map(c =>
          '<div class="heat-cell l' + c.level + '" title="' + c.date + "：" + (c.count ? c.count + " 张" : "未学习") + '"></div>').join("") + "</div>" +
        '<p class="hint" style="margin-top:6px">数字为当日复习卡片数。连续打卡 <b>' + t.streak + "</b> 天。</p></div>" +
        '<div class="card"><h3>📈 累计统计</h3><div class="stat-row">' +
        '<div class="stat-box"><div class="num">' + t.newCards + '</div><div class="lbl">新学卡片</div></div>' +
        '<div class="stat-box"><div class="num">' + t.reviews + '</div><div class="lbl">复习次数</div></div>' +
        '<div class="stat-box"><div class="num">' + t.days + '</div><div class="lbl">学习天数</div></div>' +
        '<div class="stat-box"><div class="num">' + t.quizRate + '%</div><div class="lbl">自测正确率</div></div></div></div>' +
        (books.length ? '<div class="card"><h3>📚 教材进度</h3>' + books.map(b =>
          '<div style="margin-top:8px"><div style="display:flex;justify-content:space-between"><span style="font-size:13px">' + esc(b.title) + "</span><span class='hint'>" + b.learned + "/" + b.total + "</span></div>" +
          '<div class="bar-wrap"><div style="width:' + (b.total ? Math.round(b.learned * 100 / b.total) : 0) + '%"></div></div></div>').join("") + "</div>" : "") +
        '<div class="card"><h3>⚙️ 设置</h3>' +
        '<label>每日新卡上限</label><input type="number" id="set-new" value="' + s.settings.newPerDay + '">' +
        '<label>每日复习上限</label><input type="number" id="set-review" value="' + s.settings.reviewLimit + '">' +
        '<div class="divider"></div>' +
        '<label>API Key（DeepSeek 等，仅存本机）</label><input type="password" id="set-key" value="' + esc(s.settings.apiKey || "") + '" placeholder="sk-...">' +
        '<label>API 地址</label><input type="text" id="set-base" value="' + esc(s.settings.apiBase) + '">' +
        '<label>模型</label><input type="text" id="set-model" value="' + esc(s.settings.apiModel) + '">' +
        '<button class="btn block" onclick="App.saveSettings()">保存设置</button>' +
        '<div class="btn-row" style="margin-top:12px">' +
        '<button class="btn ghost" onclick="App.exportData()">导出数据</button>' +
        '<button class="btn ghost" onclick="document.getElementById(\'import-file\').click()">导入数据</button></div>' +
        '<button class="btn bad block" style="margin-top:10px" onclick="App.resetData()">重置所有学习数据</button>' +
        '<p class="hint" style="margin-top:8px">数据保存在本机浏览器（localStorage）。API Key 仅存于本机，不会上传。</p></div>';
    },

    saveSettings() {
      const s = DB.get();
      s.settings.newPerDay = parseInt($("set-new").value, 10) || 20;
      s.settings.reviewLimit = parseInt($("set-review").value, 10) || 150;
      s.settings.apiKey = $("set-key").value.trim();
      s.settings.apiBase = $("set-base").value.trim() || "https://api.deepseek.com";
      s.settings.apiModel = $("set-model").value.trim() || "deepseek-chat";
      DB.save();
      toast("设置已保存");
      this.renderStats();
    },

    exportData() {
      const j = SRS.exportJSON();
      const blob = new Blob([JSON.stringify(j, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "中哲考研备份-" + SRS.today() + ".json";
      a.click();
      URL.revokeObjectURL(a.href);
      toast("已导出备份");
    },

    importData(file) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          SRS.importJSON(String(reader.result || ""));
          toast("导入成功");
          this.state.chat = [];
          this.switchTab("review");
        } catch (e) {
          toast("导入失败：" + e.message, true);
        }
      };
      reader.readAsText(file, "utf-8");
    },

    resetData() {
      if (!confirm("确认重置所有学习数据？（知识库示例内容将恢复，AI 分析结果将被清空）")) return;
      DB.reset();
      this.state.chat = [];
      this.state.review = null;
      this.state.quiz = null;
      toast("已重置");
      this.switchTab("review");
    },

    /* ================= 📚 书目筛选（复习/自测共用） ================= */
    selectedBooks() {
      const sel = DB.get().settings.selectedBooks || [];
      return sel.length ? sel : null;   // null = 全部
    },

    toggleBook(id) {
      const s = DB.get();
      let sel = (s.settings.selectedBooks || []).slice();
      if (id === "__all__") {
        sel = [];
      } else if (sel.includes(id)) {
        sel = sel.filter(x => x !== id);
      } else {
        sel.push(id);
      }
      s.settings.selectedBooks = sel;
      DB.save();
      this.renderReview();
    }
  };

  /* ================= 工具 ================= */
  function bindTabs() {
    document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => App.switchTab(b.dataset.tab)));
    document.getElementById("text-file").addEventListener("change", e => {
      const f = e.target.files[0];
      if (f) App.onTextFile(f);
      e.target.value = "";
    });
    document.getElementById("import-file").addEventListener("change", e => {
      const f = e.target.files[0];
      if (f) App.importData(f);
      e.target.value = "";
    });
  }

  function ringSvg(pct) {
    const r = 28, c = 2 * Math.PI * r;
    return '<svg class="ring" viewBox="0 0 64 64">' +
      '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="#eee" stroke-width="7"/>' +
      '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="#4a3f8f" stroke-width="7" stroke-linecap="round" ' +
      'stroke-dasharray="' + c + '" stroke-dashoffset="' + (c * (1 - pct / 100)) + '" transform="rotate(-90 32 32)"/>' +
      '<text class="num" x="32" y="38" text-anchor="middle">' + pct + "%</text></svg>";
  }

  function statusLabel(st) {
    return { ready: "待分析", running: "分析中…", done: "已完成", error: "部分失败" }[st] || st;
  }

  function bookSelectorHtml(s) {
    const sel = App.selectedBooks();
    const all = !sel;
    const chips = ['<button class="sel-chip' + (all ? " active" : "") + '" onclick="App.toggleBook(\'__all__\')">全部</button>'];
    for (const b of s.books) {
      const on = !all && sel.includes(b.id);
      chips.push('<button class="sel-chip' + (on ? " active" : "") + '" onclick="App.toggleBook(\'' + b.id + '\')">' + esc(b.title) + "</button>");
    }
    const scope = all ? "全部教材" : s.books.filter(b => sel.includes(b.id)).map(b => b.title).join("、");
    return '<div class="card"><h3>📚 书目筛选</h3><div class="chip-row">' + chips.join("") + "</div>" +
      '<p class="hint" style="margin-top:6px">当前范围：<b>' + esc(scope) + "</b>（影响复习与自测）</p></div>";
  }

  function pendingHtml(p) {
    return '<div class="pending-card">' +
      '<label class="inline" style="font-weight:700"><input type="checkbox" id="pd-' + p.id + '" checked> ' + esc(p.title) + "</label>" +
      '<div class="small" style="margin:4px 0">' +
      '<span class="badge light">重要度 ' + stars(p.importance) + "</span>" +
      '<span class="badge light">' + esc(p.chapter || "未分章") + "</span>" + chips(p.types) +
      "</div>" +
      '<div class="small" style="margin:4px 0">' + chips(p.keywords) + "</div>" +
      '<details><summary style="font-size:12.5px;color:var(--primary);cursor:pointer">编辑 / 详情</summary>' +
      '<label>标题</label><input type="text" id="pe-title-' + p.id + '" value="' + esc(p.title) + '">' +
      '<label>重要度</label><select id="pe-imp-' + p.id + '">' + [1, 2, 3].map(n => '<option value="' + n + '"' + (p.importance === n ? " selected" : "") + ">" + stars(n) + "</option>").join("") + "</select>" +
      '<label>概述</label><textarea id="pe-summary-' + p.id + '">' + esc(p.summary || "") + "</textarea>" +
      '<label>内容</label><textarea id="pe-content-' + p.id + '" style="min-height:120px">' + esc(p.content || "") + "</textarea>" +
      '<label>提示</label><input type="text" id="pe-hint-' + p.id + '" value="' + esc(p.hint || "") + '">' +
      '<label>助记</label><input type="text" id="pe-mnemonic-' + p.id + '" value="' + esc(p.mnemonic || "") + '">' +
      (p.question ? '<p class="hint">题目：' + esc(p.question.question) + "</p>" : "") +
      '<button class="btn ghost block" onclick="App.editPending(\'' + p.id + '\')">保存修改</button></details></div>';
  }

  function planHtml(plan) {
    if (!plan || !plan.items || !plan.items.length) return "";
    return '<div style="margin-top:10px">' + plan.items.map(x =>
      '<div class="plan-day"><div class="d">第 ' + x.day + " 天 · " + esc(x.title) + "</div>" +
      (x.points && x.points.length ? '<div style="margin:4px 0">' + x.points.slice(0, 8).map(p => '<span class="tag">' + esc(p) + "</span>").join("") + (x.points.length > 8 ? '<span class="hint">…</span>' : "") + "</div>" : "") +
      (x.tasks && x.tasks.length ? "<ul>" + x.tasks.slice(0, 4).map(t => "<li>" + esc(t) + "</li>").join("") + "</ul>" : "") +
      (x.note ? '<p class="hint">' + esc(x.note) + "</p>" : "") + "</div>").join("") +
      '<p class="hint">生成时间：' + fmtDate(plan.updatedAt) + "</p></div>";
  }

  /* 计算当前进行到计划第几天（按计划生成日期推算） */
  function planCurrent(plan) {
    if (!plan || !plan.items || !plan.items.length) return null;
    const updated = new Date(plan.updatedAt);
    if (isNaN(updated.getTime())) return plan.items[0];
    const start = new Date(updated.getFullYear(), updated.getMonth(), updated.getDate());
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const idx = Math.round((today - start) / 86400000);
    if (idx < 0) return plan.items[0];
    return plan.items[Math.min(idx, plan.items.length - 1)];
  }

  function typeName(t) {
    return { choice: "选择", judge: "判断", fill: "填空", short: "简答/名词解释" }[t] || t;
  }

  function openModal(html) {
    $("modal-box").innerHTML = html;
    $("modal-mask").style.display = "flex";
  }

  function closeModal() {
    $("modal-mask").style.display = "none";
  }

  let toastTimer = null;
  function toast(msg, isErr) {
    let t = document.getElementById("toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      t.style.cssText = "position:fixed;left:50%;bottom:86px;transform:translateX(-50%);z-index:99;background:rgba(30,26,50,0.92);color:#fff;padding:10px 16px;border-radius:12px;font-size:13.5px;max-width:86%;box-shadow:0 4px 14px rgba(0,0,0,0.25)";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.background = isErr ? "rgba(190,60,55,0.95)" : "rgba(30,26,50,0.92)";
    t.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.style.display = "none"; }, 2600);
  }

  global.App = App;
  global.toast = toast;
  global.openModal = openModal;
  global.closeModal = closeModal;
  App.openModal = openModal;
  App.closeModal = closeModal;
  global.esc = esc;
  global.stars = stars;

  document.addEventListener("DOMContentLoaded", () => App.init());
})(window);
