/* ask.js - AI 智能问答：本地知识库检索 + 可选 AI 组织答案 */
"use strict";

(function (global) {
  function tokenize(text) {
    const runs = String(text || "").toLowerCase().match(/[a-z0-9\u4e00-\u9fff]+/g) || [];
    const terms = [];
    for (const run of runs) {
      terms.push(run);
      // 中文整串加拆双字组，避免"什么是玄德"匹配不到"玄德"
      if (/^[\u4e00-\u9fff]+$/.test(run)) {
        for (let i = 0; i < run.length - 1; i++) terms.push(run.slice(i, i + 2));
      }
    }
    return terms;
  }

  /* 关键词检索：对标题/关键词/概述打分（双向包含匹配） */
  function retrieve(query, topK) {
    const s = global.DB.get();
    const terms = tokenize(query);
    if (!terms.length) return [];
    const scored = [];
    for (const p of s.points) {
      let score = 0;
      const title = String(p.title || "").toLowerCase();
      const kw = (p.keywords || []).map(k => String(k).toLowerCase());
      const sum = String(p.summary || "").toLowerCase();
      const ch = String(p.chapter || "").toLowerCase();
      for (const t of terms) {
        if (!t || t.length < 2) continue;
        if (title.includes(t) || t.includes(title)) score += 5;
        if (kw.some(k => k.includes(t) || (t.length >= 2 && t.includes(k)))) score += 4;
        if (sum.includes(t) || (t.length >= 3 && t.includes(sum))) score += 2;
        if (ch && (ch.includes(t) || t.includes(ch))) score += 1;
      }
      if (score > 0) scored.push({ point: p, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK || 5);
  }

  function localAnswer(query) {
    const hits = retrieve(query, 4);
    if (!hits.length) {
      return { answer: "本地知识库未检索到相关内容。可配置 API Key 让 AI 回答，或在“🤖 分析”中用 AI 从教材中提取考点。", sources: [] };
    }
    const parts = ["根据本地知识库检索结果：\n"];
    hits.forEach((h, i) => {
      const p = h.point;
      parts.push((i + 1) + ". " + p.title + "\n" + (p.summary || "") + "\n" + (p.content || "").split("\n").slice(0, 6).join("\n"));
    });
    return { answer: parts.join("\n\n"), sources: hits.map(h => h.point) };
  }

  async function aiAnswer(query) {
    const hits = retrieve(query, 5);
    const ctx = hits.map(h => {
      const p = h.point;
      return "【" + p.title + "】（" + (p.chapter || "未分章") + "）\n" + (p.summary || "") + "\n" + (p.content || "");
    }).join("\n\n");
    const messages = [
      { role: "system", content: "你是南京大学中国哲学考研辅导老师。回答要准确、有条理，适合考试答题；若引用了知识库内容请标注“据知识库”。" },
      {
        role: "user",
        content: [
          "学生问题：" + query,
          "",
          ctx ? "知识库参考（可能相关）：\n" + ctx : "（知识库无相关命中）",
          "",
          "请给出回答：先给结论/定义，再分点展开；不确定的地方如实说明。"
        ].join("\n")
      }
    ];
    const r = await global.Api.chat(messages, { parse: false, temperature: 0.3 });
    return { answer: r.content, sources: hits.map(h => h.point) };
  }

  global.Ask = { retrieve, localAnswer, aiAnswer, askLocal: localAnswer };
})(typeof window !== "undefined" ? window : globalThis);
