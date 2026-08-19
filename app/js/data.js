/* data.js - 数据层：localStorage 状态 + 内置示例知识库
 * 结构：
 *   books[]     教材
 *   points[]    考点（知识库核心）
 *   cards[]     记忆卡（由考点生成，SRS 调度）
 *   questions[] 自测题（由考点生成）
 *   exams[]     历年真题
 *   logs{}      每日学习记录
 *   plan{}      AI 生成的学习计划
 *   analysis{}  AI 分析会话与待审核考点
 */
"use strict";

(function (global) {
  const KEY = "nju_cphy_state_v3";

  /* ---------------- 内置示例知识库（正式教材分析可后续替换/扩充） ---------------- */
  const BUILTIN_KB = {
    books: [
      { id: "b-zxygjc", title: "中国哲学关键词", note: "示例教材（内置演示数据）" },
      { id: "b-sdjd", title: "影响中国文化的十大经典", note: "" },
      { id: "b-mkszy", title: "马克思主义哲学（第二版）", note: "" },
      { id: "b-zxgll", title: "哲学概论", note: "" },
      { id: "b-slxs", title: "中国哲学史史料学（增订版）", note: "" }
    ],
    points: [
      {
        id: "p-dao", bookId: "b-zxygjc", chapter: "道家",
        title: "老子“道”的哲学意涵",
        keywords: ["道", "老子", "自然", "无"],
        importance: 3,
        summary: "道是老子哲学的最高范畴，兼具本源、规律与境界三重意涵。",
        content: "1. 本源义：道生万物，“道生一，一生二，二生三，三生万物”，是宇宙万物的终极根源。\n2. 规律义：道是万物运行的根本法则，“人法地，地法天，天法道，道法自然”。\n3. 境界义：道是人应效法的存在方式，体道者致虚守静、无为而无不为。\n4. 道不可言：“道可道，非常道”，道超言绝象，需以体悟把握。",
        types: ["名词解释", "简答", "论述"],
        hint: "本源·规律·境界 三义；道法自然",
        mnemonic: "“道生万物、道法自然、道不可道”——生、法、不可说。",
        question: { type: "short", question: "试述老子“道”的哲学意涵。", answer: "参见考点内容：本源义、规律义、境界义、不可言说四层。" }
      },
      {
        id: "p-xuande", bookId: "b-zxygjc", chapter: "道家",
        title: "玄德",
        keywords: ["玄德", "老子", "德"],
        importance: 2,
        summary: "玄德即最深沉的德：生养万物而不自居、不主宰。",
        content: "1. 出处：《老子》第十章“生而不有，为而不恃，长而不宰，是谓玄德”。\n2. 内涵：道对万物生养、成就却不占有、不恃功、不主宰，这种品德称“玄德”。\n3. 意义：玄德是道家理想人格与政治境界的体现，与儒家“仁德”形成对照。",
        types: ["名词解释", "简答"],
        hint: "生而不有，为而不恃，长而不宰",
        mnemonic: "“生而不有，为而不恃，长而不宰”——生·为·长 三不。",
        question: { type: "fill", question: "《老子》云：“生而不有，【 】而不恃，长而不宰，是谓玄德。”", answer: "为" }
      },
      {
        id: "p-ren", bookId: "b-zxygjc", chapter: "儒家",
        title: "孔子的仁学思想",
        keywords: ["仁", "孔子", "礼"],
        importance: 3,
        summary: "仁是孔子思想的核心，以“爱人”为基本内涵，以“克己复礼”为实践路径。",
        content: "1. 仁者爱人：樊迟问仁，子曰“爱人”；仁以血缘亲情为根基（孝悌为仁之本）。\n2. 忠恕之道：己欲立而立人，己欲达而达人（忠）；己所不欲，勿施于人（恕）。\n3. 克己复礼：颜渊问仁，子曰“克己复礼为仁”；仁是礼的内在根据，礼是仁的外在表现。\n4. 为仁由己：强调道德主体性，“我欲仁，斯仁至矣”。",
        types: ["名词解释", "简答", "论述"],
        hint: "爱人；忠恕；克己复礼；为仁由己",
        mnemonic: "“爱人、忠恕、复礼、由己”——八个字串起仁学。",
        question: { type: "choice", question: "孔子对“仁”的基本界定是（　）。", answer: "仁者爱人", options: ["仁者爱人", "兼爱", "性善", "无为"] }
      },
      {
        id: "p-xingshan", bookId: "b-zxygjc", chapter: "儒家",
        title: "孟子性善论",
        keywords: ["孟子", "性善", "四端"],
        importance: 3,
        summary: "孟子以四端论证人性本善，善性需扩而充之以成德。",
        content: "1. 四端：恻隐之心（仁之端）、羞恶之心（义之端）、辞让之心（礼之端）、是非之心（智之端）。\n2. 论证：“人皆有不忍人之心”，见孺子入井而怵惕恻隐，证明善端先天具足。\n3. 扩充：善端须“扩而充之”，否则不足以事父母、保四海；性善强调成德的可能根据。\n4. 与荀子对照：孟子主性善（内在根据），荀子主性恶（礼义教化）。",
        types: ["名词解释", "简答", "论述"],
        hint: "四端→四德；扩而充之",
        mnemonic: "“恻隐、羞恶、辞让、是非”四端对应仁义礼智。",
        question: { type: "judge", question: "孟子认为“人之初，性本善”，善性只需顺其自然即可成德。", answer: "错误" }
      },
      {
        id: "p-xinge", bookId: "b-zxygjc", chapter: "儒家",
        title: "荀子性恶论",
        keywords: ["荀子", "性恶", "礼", "化性起伪"],
        importance: 3,
        summary: "荀子主张人性恶，需以礼义教化“化性起伪”，隆礼重法。",
        content: "1. 性恶：“人之性恶，其善者伪也”；人生而好利、疾恶、好声色。\n2. 化性起伪：善来自后天人为（伪）的教化，圣人制礼义以矫饰人之情性。\n3. 隆礼重法：礼为治之经纬，礼法并用以成人之善。\n4. 与孟子对照：孟主性善（内在），荀主性恶（外在规范），同归于成德。",
        types: ["名词解释", "简答"],
        hint: "性恶；其善者伪；化性起伪",
        mnemonic: "“性恶—伪善—隆礼”三步。",
        question: { type: "short", question: "比较孟子的性善论与荀子的性恶论。", answer: "参见考点内容：人性论前提、成德路径、政治导向三方面比较。" }
      },
      {
        id: "p-qiwu", bookId: "b-zxygjc", chapter: "道家",
        title: "庄子齐物论",
        keywords: ["庄子", "齐物", "逍遥"],
        importance: 2,
        summary: "齐物论主张破除是非、物我界限，以道观之则万物齐一。",
        content: "1. 齐是非：是非无定，“彼亦一是非，此亦一是非”，反对以成心判是非。\n2. 齐物我：天地与我并生，万物与我为一；丧我而后见道。\n3. 方法论：以明（照之于天）、两行（不谴是非）消解对立。\n4. 境界：齐物是逍遥游的前提，破除执着方能逍遥无待。",
        types: ["名词解释", "简答"],
        hint: "齐是非、齐物我；以明、两行",
        mnemonic: "“是非、物我皆齐”——齐物二义。",
        question: { type: "fill", question: "庄子主张“天地与我并生，【 】与我为一”。", answer: "万物" }
      },
      {
        id: "p-baima", bookId: "b-zxygjc", chapter: "名辩",
        title: "公孙龙“白马非马”",
        keywords: ["公孙龙", "白马非马", "名实"],
        importance: 2,
        summary: "白马非马从名实之辨出发，强调“白马”与“马”内涵不同、所指不同。",
        content: "1. 论题：马者所以命形也，白者所以命色也；命色者非命形也，故白马非马。\n2. 内涵：白马（形+色）的外延小于马，概念内涵与马不同。\n3. 意义：揭示个别与一般、名与实的差异，属先秦名辩思潮代表命题。\n4. 局限：割裂个别与一般的联系，后期墨家以“兼名/别名”回应。",
        types: ["名词解释", "简答"],
        hint: "命形·命色；个别与一般",
        mnemonic: "“白=色，马=形”——色非形。",
        question: { type: "judge", question: "公孙龙“白马非马”命题完全否认白马属于马这一类。", answer: "错误" }
      },
      {
        id: "p-wuwei", bookId: "b-zxygjc", chapter: "道家",
        title: "无为而治",
        keywords: ["无为", "老子", "治国"],
        importance: 2,
        summary: "无为不是不作为，而是不妄为、顺任自然，以“无为”达“无不为”。",
        content: "1. 义涵：无为指不违背自然本性的妄为，循道而行、因任物性。\n2. 政治：“我无为而民自化”，统治者少干预，民自正、自富、自朴。\n3. 辩证：为无为则无不治，无为与无不为相反相成。\n4. 影响：汉初黄老“与民休息”即无为而治的实践。",
        types: ["名词解释", "简答"],
        hint: "不妄为；我无为而民自化",
        mnemonic: "“无为=不妄为”，为而无为。",
        question: { type: "choice", question: "老子“无为而治”中“无为”的正确理解是（　）。", answer: "不妄为、顺任自然", options: ["不妄为、顺任自然", "完全无所作为", "取消一切制度", "否定君主政治"] }
      }
    ],
    exams: [
      { id: "e-1", year: "2023", subject: "中国哲学", question: "试论孔子的仁学思想及其历史影响", tags: ["仁", "孔子"] },
      { id: "e-2", year: "2022", subject: "中国哲学", question: "比较孟子性善论与荀子性恶论", tags: ["性善", "性恶", "孟子", "荀子"] },
      { id: "e-3", year: "2021", subject: "中国哲学", question: "论老子“道”的哲学意涵", tags: ["道", "老子"] }
    ]
  };

  /* ---------------- 状态初始化 ---------------- */
  function defaultSettings() {
    return {
      apiBase: "https://api.deepseek.com",
      apiModel: "deepseek-chat",
      apiKey: "",
      newPerDay: 20,
      reviewLimit: 150
    };
  }

  function blankState(kb) {
    kb = kb || BUILTIN_KB;
    const isBuiltin = kb === BUILTIN_KB;
    const books = (kb.books || []).map(b => ({ id: b.id, title: b.title, note: b.note || "" }));
    const points = (kb.points || []).map(p => ({ ...p, source: p.source || (isBuiltin ? "builtin" : "book") }));
    const recitable = points.filter(p => !p.background);
    const cards = (kb.cards && kb.cards.length)
      ? kb.cards.map(normCard)
      : recitable.map(makeCard);
    const questions = (kb.questions && kb.questions.length)
      ? kb.questions.map(q => normQuestion(q, points))
      : points.filter(p => p.question).map(p => makeQuestion(p, p.question));
    return {
      version: 1,
      settings: defaultSettings(),
      books,
      points,
      cards,
      questions,
      exams: (kb.exams || []).map(e => ({ ...e })),
      logs: {},
      deletedPointIds: [],
      deletedExamIds: [],
      plan: { updatedAt: null, items: [] },
      analysis: { sessions: [], pending: [] }
    };
  }

  /* 外部知识库卡片 → 学习状态卡片（补齐 SRS 字段） */
  function normCard(c) {
    return {
      id: c.id,
      pointId: c.pointId || c.point,
      front: c.front || "",
      back: c.back || "",
      hint: c.hint || "",
      mnemonic: c.mnemonic || "",
      type: c.type || "简答",
      status: c.status || "new",
      ease: typeof c.ease === "number" ? c.ease : 2.5,
      interval: c.interval || 0,
      reps: c.reps || 0,
      lapses: c.lapses || 0,
      due: c.due || todayStr(),
      lastReview: c.lastReview || null
    };
  }

  function normQuestion(q, points) {
    const pid = q.pointId || q.point;
    const point = points.find(p => p.id === pid) || {};
    return {
      id: q.id,
      pointId: pid,
      bookId: q.bookId || point.bookId || "",
      type: q.type || "short",
      question: q.question,
      answer: q.answer || "",
      options: q.options || [],
      source: q.source || point.source || "",
      branch: q.branch || point.branch || "",
      explanation: q.explanation || "",
      optionNote: q.optionNote || []
    };
  }

  /* 外部 knowledge.json（v1/v2）规范化为 app 数据形状 */
  function normalizeKB(kb) {
    const books = (kb.books || []).map(b => ({ id: b.id, title: b.title, note: b.note || "" }));
    const points = (kb.points || []).map(p => ({
      id: p.id,
      bookId: p.bookId || (books[0] && books[0].id) || "b-x",
      chapter: p.chapter || "未分章",
      title: p.title || "",
      keywords: p.keywords || [],
      importance: Math.min(3, Math.max(1, parseInt(p.importance, 10) || 2)),
      summary: p.summary || "",
      content: p.content || "",
      types: p.types || [],
      hint: p.hint || "",
      mnemonic: p.mnemonic || "",
      source: p.source || "book",
      branch: p.branch || "",
      background: !!p.background,
      level: p.level || "",
      category: p.category || p.chapter || "",
      question: p.question || null
    }));
    const recitable = points.filter(p => !p.background);
    const cards = (kb.cards && kb.cards.length) ? kb.cards.map(normCard) : recitable.map(makeCard);
    const questions = (kb.questions || []).map(q => normQuestion(q, points));
    return {
      books,
      points,
      cards,
      questions,
      exams: (kb.exams || []).map(e => ({ ...e }))
    };
  }

  function makeCard(p) {
    const q = p.question || {};
    const back = [p.summary, p.content].filter(Boolean).join("\n\n");
    return {
      id: "c-" + p.id,
      pointId: p.id,
      front: q.question || p.title,
      back: back || p.title,
      hint: p.hint || (p.keywords || []).join("、"),
      mnemonic: p.mnemonic || "",
      type: (p.types && p.types[0]) || "简答",
      status: "new",          // new | learning | review
      ease: 2.5,
      interval: 0,            // 天
      reps: 0,
      lapses: 0,
      due: todayStr(),
      lastReview: null
    };
  }

  function makeQuestion(p, q) {
    return {
      id: "q-" + p.id,
      pointId: p.id,
      bookId: p.bookId,
      type: q.type || "short",
      question: q.question,
      answer: q.answer || "",
      options: q.options || [],
      source: p.source || "",
      explanation: q.explanation || "",
      optionNote: q.optionsNote || []
    };
  }

  function todayStr(d) {
    const dt = d || new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const day = String(dt.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  /* ---------------- 数据访问 ---------------- */
  let state = null;

  const DB = {
    KEY,
    todayStr,
    async load() {
      if (state) return state;
      let kb = BUILTIN_KB;
      // 尝试加载 data/knowledge.json（OCR+AI 流水线产出），失败则用内置示例
      try {
        const resp = await global.fetch("data/knowledge.json");
        if (resp.ok) {
          const j = await resp.json();
          if (j && Array.isArray(j.points) && j.points.length) kb = normalizeKB(j);
        }
      } catch (e) { /* file:// 或离线时忽略 */ }
      const saved = global.localStorage.getItem(KEY);
      if (saved) {
        try {
          state = mergeState(JSON.parse(saved), kb);
          mergeExternal(state, kb);   // 新整合的教材考点并入已有学习状态
        } catch (e) {
          state = blankState(kb);
        }
      } else {
        state = blankState(kb);
      }
      DB.save();
      return state;
    },
    save() {
      try { global.localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* 容量满等 */ }
    },
    get() { return state; },
    reset() {
      state = blankState();
      DB.save();
      return state;
    },
    newId(prefix) {
      return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
    }
  };

  function mergeState(saved, kb) {
    const s = saved;
    if (!Array.isArray(s.points)) s.points = [];
    if (!Array.isArray(s.cards)) s.cards = [];
    if (!Array.isArray(s.questions)) s.questions = [];
    if (!Array.isArray(s.books) || !s.books.length) s.books = (kb.books || []).map(b => ({ id: b.id, title: b.title, note: b.note || "" }));
    if (!Array.isArray(s.exams)) s.exams = [];
    if (!s.logs) s.logs = {};
    if (!s.settings) s.settings = defaultSettings();
    if (!s.plan) s.plan = { updatedAt: null, items: [] };
    if (!s.analysis) s.analysis = { sessions: [], pending: [] };
    if (!Array.isArray(s.deletedPointIds)) s.deletedPointIds = [];
    if (!Array.isArray(s.deletedExamIds)) s.deletedExamIds = [];
    return s;
  }

  /* 把外部知识库（新整合教材）并入本地状态：
   * - 已删除的考点（deletedPointIds）不复活；
   * - 已存在的考点同步内容，但保留学习进度；
   * - 新考点追加考点+记忆卡+自测题。 */
  function mergeExternal(state, kb) {
    if (!kb || !Array.isArray(kb.points)) return;
    const deleted = new Set(state.deletedPointIds || []);
    const have = new Set(state.points.map(p => p.id));
    for (const p of kb.points) {
      if (deleted.has(p.id)) continue;
      if (have.has(p.id)) {
        const cur = state.points.find(x => x.id === p.id);
        ["bookId", "chapter", "title", "keywords", "importance", "summary", "content", "types", "hint", "mnemonic", "question", "source", "branch", "background", "level", "category"].forEach(k => {
          if (p[k] !== undefined) cur[k] = p[k];
        });
        const card = state.cards.find(c => c.pointId === p.id);
        if (card) {
          card.front = (p.question && p.question.question) || p.title;
          card.back = [p.summary, p.content].filter(Boolean).join("\n\n") || p.title;
          card.hint = p.hint || (p.keywords || []).join("、");
          card.mnemonic = p.mnemonic || "";
          card.type = (p.types && p.types[0]) || "简答";
        }
      } else {
        const np = { ...p, source: p.source || "book" };
        state.points.push(np);
        const extCard = (kb.cards || []).find(c => (c.pointId || c.point) === p.id);
        if (!np.background) state.cards.push(extCard ? normCard(extCard) : makeCard(np));
        if (np.question && !state.questions.some(q => q.pointId === np.id)) {
          state.questions.push(makeQuestion(np, np.question));
        }
      }
    }
    const qHave = new Set(state.questions.map(q => q.id));
    for (const q of kb.questions || []) {
      if (!q.id || deleted.has(q.pointId)) continue;
      const old = state.questions.find(x => x.id === q.id);
      if (old) {
        // 刷新既有题目的内容/出处/解析（题目无学习进度，可安全覆盖）
        ["bookId", "type", "question", "answer", "options", "source", "branch", "explanation", "optionNote"].forEach(k => {
          if (q[k] !== undefined) old[k] = q[k];
        });
      } else if (!qHave.has(q.id)) {
        state.questions.push(q);
        qHave.add(q.id);
      }
    }
    /* 外部真题同步：移除已过期的外部条目、按 id 刷新内容、并入新条目；不复活已删除 */
    const delExams = new Set(state.deletedExamIds || []);
    const kbExamMap = new Map((kb.exams || []).map(e => [e.id, e]));
    const isExternalId = id => /^e-(673|888)-\d+$/.test(id || "");
    state.exams = state.exams.filter(e => !delExams.has(e.id) && (!isExternalId(e.id) || kbExamMap.has(e.id)));
    state.exams = state.exams.map(e => (kbExamMap.has(e.id) ? { ...kbExamMap.get(e.id) } : e));
    const examHave = new Set(state.exams.map(e => e.id));
    for (const e of kb.exams || []) {
      if (!e.id || examHave.has(e.id) || delExams.has(e.id)) continue;
      state.exams.push({ ...e });
      examHave.add(e.id);
    }
  }

  global.DB = DB;
  global.DB.normalize = function (st) { return mergeState(st, BUILTIN_KB); };
  global.KB_BUILTIN = BUILTIN_KB;
  global.KB_NORM = { normalizeKB, mergeExternal };
})(typeof window !== "undefined" ? window : globalThis);
