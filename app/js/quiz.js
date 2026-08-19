/* quiz.js - 自测题库：选择 / 判断 / 填空 / 简答 */
"use strict";

(function (global) {
  function buildSession(opts) {
    const s = global.DB.get();
    opts = opts || {};
    const types = opts.types && opts.types.length ? opts.types : ["choice", "judge", "fill", "short"];
    let pool = s.questions.filter(q => types.includes(q.type));
    if (opts.bookIds && opts.bookIds.length) pool = pool.filter(q => opts.bookIds.includes(q.bookId));
    else if (opts.bookId) pool = pool.filter(q => q.bookId === opts.bookId);
    pool = shuffle(pool);
    const count = Math.min(pool.length, parseInt(opts.count, 10) || 10);
    return { items: pool.slice(0, count), meta: { total: s.questions.length, pool: pool.length } };
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function norm(t) {
    return String(t || "")
      .toLowerCase()
      .replace(/[\s\u3000“”"''‘’、，。；：！？（）()【】\[\]·\-—…]/g, "")
      .replace(/的|之|了|也/g, "");
  }

  /* 填空按 ； 或 ｜ 分隔多个空；judge/choice 直接比较 */
  function check(q, answer) {
    if (q.type === "fill") {
      const blanks = String(q.answer || "").split(/[；;｜|]/);
      const got = String(answer || "").split(/[；;｜|]/);
      if (blanks.length !== got.length) return false;
      for (let i = 0; i < blanks.length; i++) {
        if (!blanks[i].trim()) continue;
        if (norm(blanks[i]) !== norm(got[i])) return false;
      }
      return true;
    }
    return norm(q.answer) === norm(answer);
  }

  function recordResults(items, results) {
    const s = global.DB.get();
    const log = s.logs[global.DB.todayStr()] || (s.logs[global.DB.todayStr()] = { new: 0, review: 0, quiz: 0, correct: 0, minutes: 0 });
    const total = results.filter(r => r !== null).length;
    const correct = results.filter(r => r === true).length;
    log.quiz += total;
    log.correct += correct;
    global.DB.save();
    return { total, correct };
  }

  global.Quiz = { buildSession, check, recordResults, shuffle };
})(typeof window !== "undefined" ? window : globalThis);
