/* analyze.js - AI 教材分析流水线
 * 流程：导入文本 → 分块 → 逐块调用 AI 提取考点 → 待审核 → 导入知识库
 *       另支持 AI 生成整体学习规划
 */
"use strict";

(function (global) {
  const EXAM_CONTEXT = [
    "南京大学中国哲学考研（哲学系），参考教材含《中国哲学关键词》《中国哲学史史料学》等。",
    "常考题型：名词解释、简答、论述、选择、判断、填空。"
  ].join("");

  /* ---------------- 文本清洗 ---------------- */
  function normalizeText(text) {
    let t = String(text || "")
      .replace(/\r\n?/g, "\n")
      .replace(/\u00a0/g, " ");
    const lines = t.split("\n").map(l => l.trim()).filter(l => {
      if (!l) return false;
      if (/^\d{1,4}\s*$/.test(l)) return false;                       // 纯页码
      if (/^[-—–·.\s]{3,}$/.test(l)) return false;                    // 分隔线
      if (/^\s*(第\s*\d+\s*页|Page\s*\d+)\s*$/i.test(l)) return false; // 第X页
      return true;
    });
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function detectChapter(line) {
    return /^\s*(第[一二三四五六七八九十百千0-9]+[章节篇部讲卷]|[一二三四五六七八九十]+[、．.])\s*/.test(line);
  }

  /* ---------------- 分块 ---------------- */
  function splitChunks(text, maxLen) {
    maxLen = maxLen || 2600;
    const clean = normalizeText(text);
    if (!clean) return [];
    // 先按章节标题分组
    const lines = clean.split("\n");
    const sections = [];
    let cur = { chapter: "未分章", lines: [] };
    for (const ln of lines) {
      if (detectChapter(ln) && cur.lines.length > 0) {
        sections.push(cur);
        cur = { chapter: ln.replace(/[第章节篇部讲卷]/g, "").trim().slice(0, 24), lines: [] };
        cur.lines.push(ln);
      } else {
        cur.lines.push(ln);
      }
    }
    if (cur.lines.length) sections.push(cur);
    // 再按长度切块（优先在空行/句号处断开）
    const chunks = [];
    let seq = 0;
    for (const sec of sections) {
      const paras = [];
      let buf = "";
      for (const ln of sec.lines) {
        if (!ln) {
          if (buf) { paras.push(buf); buf = ""; }
          continue;
        }
        buf = buf ? buf + ln : ln;
        if (buf.length >= 200 && /[。！？；;]$/.test(ln)) { paras.push(buf); buf = ""; }
        else if (buf.length >= 700) { paras.push(buf); buf = ""; }
      }
      if (buf) paras.push(buf);
      let acc = "";
      for (const p of paras) {
        if (acc && acc.length + p.length > maxLen) {
          chunks.push({ seq: seq++, chapter: sec.chapter, text: acc });
          acc = p;
        } else {
          acc = acc ? acc + "\n" + p : p;
        }
      }
      if (acc) chunks.push({ seq: seq++, chapter: sec.chapter, text: acc });
    }
    return chunks;
  }

  /* ---------------- 会话管理 ---------------- */
  function importSession(title, text, sourceType, bookId) {
    const s = global.DB.get();
    const chunks = splitChunks(text);
    if (!chunks.length) throw new Error("没有可分析的文本内容");
    const session = {
      id: global.DB.newId("an"),
      title: title || ("教材分析 " + global.DB.todayStr()),
      sourceType: sourceType || "paste",
      bookId: bookId || (s.books[0] && s.books[0].id) || "b-ai",
      createdAt: new Date().toISOString(),
      chunkCount: chunks.length,
      chunks,
      status: "ready",          // ready | running | done | error
      error: "",
      chapter: chunks[0] ? chunks[0].chapter : ""
    };
    s.analysis.sessions.unshift(session);
    global.DB.save();
    return session;
  }

  /* ---------------- AI 提取单个分块考点 ---------------- */
  function buildExtractPrompt(chunkText) {
    return [
      { role: "system", content: "你是南京大学中国哲学考研辅导专家，熟悉参考教材与常考题型。请严格按用户要求只输出 JSON，不要输出任何解释性文字。" },
      {
        role: "user",
        content: [
          "背景：" + EXAM_CONTEXT,
          "请从下面的教材原文片段中提取适合考研复习的考点，输出一个 JSON 数组。",
          "提取要求：",
          "1. 只提取原文中确实出现、且有考研价值的考点（概念、命题、人物观点、思想比较、流派术语等），不编造原文没有的内容。",
          "2. 每个考点对象字段如下：",
          '{"title":"考点名称（简洁，如：老子“道”的三种含义）",',
          ' "keywords":["关键词1","关键词2"],',
          ' "importance":3,   // 1=了解 2=重要 3=高频核心',
          ' "summary":"一句话概括（可直接背诵）",',
          ' "content":"展开的答题要点，3-5 条，用\\n分条，200-500字",',
          ' "types":["名词解释","简答"],   // 从 名词解释/简答/论述/选择/判断/填空 中选 1-3 项',
          ' "hint":"背诵提示（关键词或口诀，30字内）",',
          ' "mnemonic":"助记口诀或联想（30字内）",',
          ' "question":{"type":"short", "question":"考题题干", "answer":"参考答案", "options":[]}}',
          "3. question.type 取值：choice(选择，需 options 数组 4 项且第 1 项为正确答案)、judge(判断，answer 写 正确/错误)、fill(填空，answer 用【】标出空)、short(简答/名词解释，answer 写要点)。",
          "4. 没有可提取内容时输出 []。",
          "",
          "教材原文片段：",
          "====================",
          chunkText,
          "====================",
          "现在输出 JSON 数组："
        ].join("\n")
      }
    ];
  }

  async function extractFromChunk(chunk, session) {
    const r = await global.Api.chat(buildExtractPrompt(chunk.text), { temperature: 0.2, maxTokens: 4000 });
    const arr = Array.isArray(r.data) ? r.data : null;
    if (!arr) throw new Error("AI 返回格式无法解析，请重试");
    return arr
      .filter(p => p && typeof p.title === "string" && p.title.trim())
      .map(p => normalizePoint(p, session, chunk));
  }

  function normalizePoint(p, session, chunk) {
    return {
      id: global.DB.newId("pd"),
      sessionId: session.id,
      chunkSeq: chunk.seq,
      chapter: chunk.chapter || session.chapter || "",
      bookId: session.bookId,
      title: String(p.title || "").trim().slice(0, 80),
      keywords: Array.isArray(p.keywords) ? p.keywords.map(k => String(k).trim()).filter(Boolean).slice(0, 6) : [],
      importance: Math.min(3, Math.max(1, parseInt(p.importance, 10) || 1)),
      summary: String(p.summary || "").trim().slice(0, 300),
      content: String(p.content || "").trim().slice(0, 3000),
      types: Array.isArray(p.types) ? p.types.map(t => String(t).trim()).filter(t => ["名词解释", "简答", "论述", "选择", "判断", "填空"].includes(t)).slice(0, 3) : ["简答"],
      hint: String(p.hint || "").trim().slice(0, 80),
      mnemonic: String(p.mnemonic || "").trim().slice(0, 120),
      question: normalizeQuestion(p.question),
      status: "pending"
    };
  }

  function normalizeQuestion(q) {
    if (!q || typeof q !== "object") return null;
    const type = ["choice", "judge", "fill", "short"].includes(q.type) ? q.type : "short";
    const nq = {
      type,
      question: String(q.question || "").trim().slice(0, 500),
      answer: String(q.answer || "").trim().slice(0, 1200),
      options: Array.isArray(q.options) ? q.options.map(o => String(o).trim()).filter(Boolean).slice(0, 4) : []
    };
    if (type === "choice" && nq.options.length < 2) return null;
    if (!nq.question) return null;
    return nq;
  }

  /* ---------------- 逐块分析（串行，避免限流） ---------------- */
  async function runAnalysis(sessionId, onProgress) {
    const s = global.DB.get();
    const session = s.analysis.sessions.find(x => x.id === sessionId);
    if (!session) throw new Error("分析会话不存在");
    session.status = "running";
    session.error = "";
    global.DB.save();
    const results = [];
    for (let i = 0; i < session.chunks.length; i++) {
      const chunk = session.chunks[i];
      if (onProgress) onProgress(i + 1, session.chunks.length, "第 " + (i + 1) + "/" + session.chunks.length + " 块：" + chunk.chapter);
      try {
        const items = await extractFromChunk(chunk, session);
        results.push.apply(results, items);
      } catch (e) {
        if (onProgress) onProgress(i + 1, session.chunks.length, "第 " + (i + 1) + " 块失败：" + e.message);
        session.error += "块" + (i + 1) + "：" + e.message + "\n";
      }
    }
    session.status = "done";
    if (session.error && !results.length) session.status = "error";
    // 去重后进入待审核
    const added = addPending(results);
    global.DB.save();
    return { total: results.length, added };
  }

  function normalizeTitle(t) {
    return String(t || "").toLowerCase().replace(/[\s\u3000“”"''‘’、，。；：！？（）()【】\[\]·\-—…]/g, "");
  }

  function addPending(items) {
    const s = global.DB.get();
    let added = 0;
    const seen = new Set(s.analysis.pending.map(p => normalizeTitle(p.title)));
    for (const p of items) {
      const key = normalizeTitle(p.title);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      s.analysis.pending.push(p);
      added++;
    }
    return added;
  }

  /* ---------------- 待审核 → 知识库 ---------------- */
  function commitPending(ids) {
    const s = global.DB.get();
    let count = 0;
    const kept = [];
    const idSet = ids ? new Set(ids) : null;
    for (const p of s.analysis.pending) {
      if (idSet && !idSet.has(p.id)) { kept.push(p); continue; }
      const point = {
        id: global.DB.newId("p"),
        bookId: p.bookId || firstBookId(s),
        chapter: p.chapter || "未分章",
        title: p.title,
        keywords: p.keywords,
        importance: p.importance,
        summary: p.summary,
        content: p.content,
        types: p.types,
        hint: p.hint,
        mnemonic: p.mnemonic,
        source: "ai",
        sessionId: p.sessionId,
        createdAt: new Date().toISOString()
      };
      s.points.unshift(point);
      s.cards.push(makeCardFromPoint(point, p));
      if (p.question) s.questions.unshift(makeQuestionFromPoint(point, p.question));
      count++;
    }
    s.analysis.pending = kept;
    global.DB.save();
    return count;
  }

  function firstBookId(s) {
    return (s.books && s.books[0] && s.books[0].id) || "b-ai";
  }

  function makeCardFromPoint(point, p) {
    const q = p.question || {};
    const back = [point.summary, point.content].filter(Boolean).join("\n\n");
    return {
      id: global.DB.newId("c"),
      pointId: point.id,
      front: q.question || point.title,
      back: back || point.title,
      hint: point.hint || point.keywords.join("、"),
      mnemonic: point.mnemonic || "",
      type: (point.types && point.types[0]) || "简答",
      status: "new",
      ease: 2.5,
      interval: 0,
      reps: 0,
      lapses: 0,
      due: global.DB.todayStr(),
      lastReview: null
    };
  }

  function makeQuestionFromPoint(point, q) {
    return {
      id: global.DB.newId("q"),
      pointId: point.id,
      bookId: point.bookId,
      type: q.type,
      question: q.question,
      answer: q.answer || "",
      options: q.options || []
    };
  }

  /* ---------------- AI 学习规划 ---------------- */
  async function generatePlan(dayCount) {
    const s = global.DB.get();
    if (!s.points.length) throw new Error("知识库为空，无法生成计划");
    dayCount = Math.max(3, Math.min(90, parseInt(dayCount, 10) || 30));
    const list = s.points
      .slice()
      .sort((a, b) => b.importance - a.importance)
      .slice(0, 200)
      .map((p, i) => (i + 1) + ". [" + "★★★".slice(0, p.importance) + "] " + p.title + "（" + (p.keywords || []).join("、") + "）")
      .join("\n");
    const messages = [
      { role: "system", content: "你是考研规划老师。只输出 JSON，不要解释。" },
      {
        role: "user",
        content: [
          "为南京大学中国哲学考研学生制定 " + dayCount + " 天学习计划，覆盖以下考点清单。",
          "要求：",
          "1. 输出 JSON 数组，每天一项：{\"day\":1,\"title\":\"当日主题\",\"points\":[\"考点标题\",...],\"tasks\":[\"任务1\",\"任务2\",...],\"note\":\"当日提醒\"}",
          "2. 按主题分块推进（如先秦儒道→两汉→魏晋→宋明），先高频核心后扩展；",
          "3. 每天安排：新学考点 + 复习昨日 + 自测 10 题；",
          "4. 标题必须取自考点清单原文，不得改写；",
          "5. day 从 1 连续递增到 " + dayCount + "。",
          "",
          "考点清单：",
          "====================",
          list,
          "====================",
          "现在输出 JSON 数组："
        ].join("\n")
      }
    ];
    const r = await global.Api.chat(messages, { temperature: 0.3, maxTokens: 8000, timeout: 180000 });
    const arr = Array.isArray(r.data) ? r.data : [];
    const items = arr
      .filter(x => x && x.day && x.title)
      .map(x => ({
        day: parseInt(x.day, 10) || 1,
        title: String(x.title).slice(0, 60),
        points: Array.isArray(x.points) ? x.points.map(p => String(p).slice(0, 80)).filter(Boolean) : [],
        tasks: Array.isArray(x.tasks) ? x.tasks.map(t => String(t).slice(0, 120)).filter(Boolean) : [],
        note: String(x.note || "").slice(0, 200)
      }))
      .sort((a, b) => a.day - b.day);
    if (!items.length) throw new Error("AI 返回的计划无法解析，请重试");
    s.plan = { updatedAt: new Date().toISOString(), items };
    global.DB.save();
    return s.plan;
  }

  /* ---------------- 示例文本（用于测试流水线，非正式教材整理） ---------------- */
  function demoText() {
    return [
      "第三章 老子的哲学",
      "（原书第 45-52 页）",
      "",
      "第一节 “道”的形上意涵",
      "老子以“道”为最高哲学范畴。《老子》第一章开宗明义：“道可道，非常道；名可名，非常名。”道既是宇宙万物的本源，又是万物运行所遵循的法则，同时还是人生应当效法的境界。",
      "就本源而言，“道生一，一生二，二生三，三生万物”，道先于天地而生，“可以为天下母”。就法则而言，道以自然为性，“人法地，地法天，天法道，道法自然”，道的运动呈现为“反者道之动，弱者道之用”的辩证规律。就境界而言，体道者应当“致虚极，守静笃”，做到“无为而无不为”。",
      "",
      "第二节 玄德与无为",
      "《老子》第十章说：“生而不有，为而不恃，长而不宰，是谓玄德。”道生养万物却不占有、不主宰，这种最深沉的德性称为“玄德”。",
      "无为不是消极的不作为，而是不妄为、顺任万物自然之性。“我无为而民自化，我好静而民自正”，统治者若能效法道的无为，社会自然归于安定。汉初黄老之学“与民休息”的政策，正是无为而治思想的实践。",
      "",
      "第三节 对儒家的批评",
      "老子批评儒家的仁义礼智，认为“大道废，有仁义；智慧出，有大伪”；“失道而后德，失德而后仁，失仁而后义，失义而后礼”。仁义礼智是大道衰落的产物，真正的治理应当复归于道，使百姓“见素抱朴，少私寡欲”。",
      "（本节完，共 3 页）"
    ].join("\n");
  }

  global.Analyze = {
    normalizeText,
    splitChunks,
    importSession,
    extractFromChunk,
    runAnalysis,
    commitPending,
    generatePlan,
    demoText,
    buildExtractPrompt
  };
})(typeof window !== "undefined" ? window : globalThis);
