/* stats.js - 打卡统计：热力图 / 累计 / 教材进度 */
"use strict";

(function (global) {
  const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

  function totals() {
    const s = global.DB.get();
    let newCards = 0, reviews = 0, quiz = 0, correct = 0, minutes = 0;
    const days = new Set();
    for (const d in s.logs) {
      const l = s.logs[d];
      newCards += l.new || 0;
      reviews += l.review || 0;
      quiz += l.quiz || 0;
      correct += l.correct || 0;
      minutes += l.minutes || 0;
      if ((l.new || 0) + (l.review || 0) + (l.quiz || 0) + (l.minutes || 0) > 0) days.add(d);
    }
    return {
      newCards, reviews, quiz, correct, minutes,
      days: days.size,
      quizRate: quiz ? Math.round(correct * 100 / quiz) : 0,
      streak: global.SRS.streak()
    };
  }

  /* 近 12 周热力图：以周日为一周起点，网格完整覆盖本周（未来日期记 0） */
  function heatmap(weeks) {
    weeks = weeks || 12;
    const s = global.DB.get();
    const cells = [];
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    const weekStart = new Date(end);
    weekStart.setDate(end.getDate() - end.getDay());          // 本周周日
    const start = new Date(weekStart);
    start.setDate(start.getDate() - (weeks - 1) * 7);          // 往前推 (weeks-1) 周
    const gridEnd = new Date(weekStart);
    gridEnd.setDate(gridEnd.getDate() + 6);                    // 本周周六（未来日计 0）
    const d = new Date(start);
    while (d <= gridEnd) {
      const ds = global.DB.todayStr(d);
      const l = s.logs[ds];
      const n = l ? (l.new || 0) + (l.review || 0) + (l.quiz || 0) : 0;
      cells.push({ date: ds, count: n, future: d > end, level: n === 0 ? 0 : (n >= 10 ? 3 : (n >= 5 ? 2 : 1)) });
      d.setDate(d.getDate() + 1);
    }
    return { cells, weekdayLabels: WEEKDAYS };
  }

  function perBookProgress() {
    const s = global.DB.get();
    const byBook = {};
    for (const p of s.points) {
      byBook[p.bookId] = byBook[p.bookId] || { total: 0, learned: 0, cards: 0 };
      byBook[p.bookId].total++;
    }
    const learnedByPoint = new Set(s.cards.filter(c => c.status !== "new").map(c => c.pointId));
    for (const b of s.books) {
      const info = byBook[b.id] || { total: 0, learned: 0, cards: 0 };
      info.title = b.title;
      info.learned = s.points.filter(p => p.bookId === b.id && learnedByPoint.has(p.id)).length;
      byBook[b.id] = info;
    }
    return byBook;
  }

  global.Stats = { totals, heatmap, perBookProgress };
})(typeof window !== "undefined" ? window : globalThis);
