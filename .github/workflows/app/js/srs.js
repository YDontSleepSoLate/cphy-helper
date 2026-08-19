/* srs.js - 间隔重复记忆（SM-2 变体）
 * 四档评分：0 重来 / 1 困难 / 2 良好 / 3 简单
 * 新卡 → 1天 → 6天 → 15天 → …（按 ease 递增）
 */
"use strict";

(function (global) {
  const today = () => global.DB.todayStr();

  function getState() { return global.DB.get(); }

  function dayLog(date) {
    const s = getState();
    if (!s.logs[date]) s.logs[date] = { new: 0, review: 0, quiz: 0, correct: 0, minutes: 0 };
    return s.logs[date];
  }

  /* 到期卡 + 今日新卡（新卡受 newPerDay、复习受 reviewLimit 限制；bookIds 为空=全部） */
  function dueCards(bookIds) {
    const s = getState();
    const t = today();
    const filter = bookIds && bookIds.length ? c => bookIds.includes(cardBookId(c)) : null;
    const dueAll = s.cards.filter(c => c.status !== "new" && c.due <= t && (!filter || filter(c)));
    const newToday = dayLog(t).new;
    const freshAll = s.cards.filter(c => c.status === "new" && (!filter || filter(c)));
    const newLimit = Math.max(0, (s.settings.newPerDay || 20) - newToday);
    const fresh = freshAll.slice(0, newLimit);
    const reviewToday = dayLog(t).review;
    const reviewLimit = Math.max(0, parseInt(s.settings.reviewLimit, 10) || 150);
    const due = dueAll.slice(0, Math.max(0, reviewLimit - reviewToday));
    return { due, fresh, dueTotal: dueAll.length, reviewCap: reviewLimit };
  }

  function nextInterval(card, rating) {
    const ease = card.ease;
    if (rating === 0) return { interval: 0, ease: Math.max(1.3, ease - 0.2), status: "learning" };
    if (rating === 1) {
      const interval = card.interval <= 0 ? 1 : Math.max(1, Math.round(card.interval * 1.2));
      return { interval, ease: Math.max(1.3, ease - 0.15), status: interval < 21 ? "learning" : "review" };
    }
    if (rating === 2) {
      let interval;
      if (card.reps === 0) interval = 1;
      else if (card.reps === 1) interval = 6;
      else interval = Math.max(6, Math.round(card.interval * ease));
      return { interval, ease, status: interval < 21 ? "learning" : "review" };
    }
    // 简单
    let interval;
    if (card.reps === 0) interval = 4;
    else if (card.reps === 1) interval = 15;
    else interval = Math.max(6, Math.round(card.interval * ease * 1.3));
    return { interval, ease: Math.min(3.5, ease + 0.15), status: interval < 21 ? "learning" : "review" };
  }

  function rate(cardId, rating) {
    const s = getState();
    const card = s.cards.find(c => c.id === cardId);
    if (!card) return null;
    const isNew = card.status === "new";
    const st = nextInterval(card, rating);
    card.ease = st.ease;
    card.interval = st.interval;
    card.status = st.status;
    card.reps += 1;
    if (rating === 0) card.lapses += 1;
    card.lastReview = today();
    card.due = addDays(today(), st.interval);
    const log = dayLog(today());
    if (isNew) log.new += 1;
    log.review += 1;
    global.DB.save();
    return card;
  }

  function addDays(dateStr, days) {
    if (days <= 0) return dateStr;
    const d = new Date(dateStr + "T00:00:00");
    d.setDate(d.getDate() + days);
    return global.DB.todayStr(d);
  }

  function cardStats() {
    const s = getState();
    const t = today();
    return {
      total: s.cards.length,
      learned: s.cards.filter(c => c.status !== "new").length,
      due: s.cards.filter(c => c.status !== "new" && c.due <= t).length,
      fresh: s.cards.filter(c => c.status === "new").length
    };
  }

  /* 复习会话：排队（到期优先，其次新卡） */
  function cardBookId(c) {
    const p = getState().points.find(x => x.id === c.pointId);
    return p ? p.bookId : null;
  }

  function buildReviewSession(includeAll, bookIds) {
    const d = dueCards(bookIds);
    const filter = bookIds && bookIds.length ? c => bookIds.includes(cardBookId(c)) : null;
    let list = d.due.concat(d.fresh);
    if (includeAll) {
      const s = getState();
      const doneIds = new Set(list.map(c => c.id));
      list = list.concat(s.cards.filter(c => !doneIds.has(c.id) && (!filter || filter(c))));
    }
    return list.map(c => c.id);
  }

  function recordMinutes(m) {
    dayLog(today()).minutes += (m || 0);
    global.DB.save();
  }

  function activeDays() {
    const s = getState();
    return Object.keys(s.logs).filter(d => {
      const l = s.logs[d];
      return (l.new || 0) + (l.review || 0) + (l.quiz || 0) + (l.minutes || 0) > 0;
    }).sort();
  }

  function streak() {
    const days = activeDays();
    if (!days.length) return 0;
    const set = new Set(days);
    let n = 0;
    let d = new Date();
    // 今天没打卡则从昨天起算
    if (!set.has(today())) d.setDate(d.getDate() - 1);
    while (set.has(global.DB.todayStr(d))) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  function exportJSON() {
    const s = JSON.parse(JSON.stringify(getState()));
    return { version: 1, exportedAt: new Date().toISOString(), state: s, knowledge: { points: s.points, questions: s.questions, exams: s.exams } };
  }

  function importJSON(str) {
    const j = JSON.parse(str);
    const st = j.state || j;
    if (!st.points || !st.cards) throw new Error("备份格式不正确");
    const norm = global.DB.normalize(st);
    global.DB.set(norm);
    global.DB.save();
    return norm;
  }

  global.SRS = {
    getState, dueCards, rate, cardStats, buildReviewSession, cardBookId,
    recordMinutes, streak, exportJSON, importJSON, today, addDays
  };
})(typeof window !== "undefined" ? window : globalThis);
