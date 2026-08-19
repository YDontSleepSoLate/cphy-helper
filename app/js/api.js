/* api.js - AI 接口层（兼容 OpenAI / DeepSeek 等 /chat/completions 协议）
 * - 配置存于 state.settings：apiBase / apiModel / apiKey
 * - 支持 JSON 输出自动解析（剥离 ``` 代码围栏、容错截取）
 * - fetch 超时 + 友好错误信息
 */
"use strict";

(function (global) {
  const MAX_RETRY = 1;

  function settings() {
    const s = global.DB.get();
    return (s && s.settings) || {};
  }

  function buildUrl(base) {
    let b = String(base || "").trim().replace(/\/+$/, "");
    if (!b) b = "https://api.deepseek.com";
    if (/\/chat\/completions$/i.test(b)) return b;
    if (/\/v1$/i.test(b)) return b + "/chat/completions";
    return b + "/chat/completions";
  }

  function post(url, body, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 120000) : null;
    return global.fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + (settings().apiKey || "")
      },
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined
    }).finally(() => { if (timer) clearTimeout(timer); });
  }

  async function chat(messages, opts) {
    opts = opts || {};
    const s = settings();
    if (!s.apiKey) {
      const err = new Error("尚未配置 API Key");
      err.code = "NO_KEY";
      throw err;
    }
    const url = buildUrl(s.apiBase);
    const payload = {
      model: s.apiModel || "deepseek-chat",
      messages,
      temperature: opts.temperature !== undefined ? opts.temperature : 0.3,
      max_tokens: opts.maxTokens || 4000,
      stream: false
    };
    let lastErr = null;
    for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
      try {
        const resp = await post(url, payload, opts.timeout || 120000);
        const text = await resp.text();
        let j = null;
        try { j = JSON.parse(text); } catch (e) { /* 非 JSON */ }
        if (!resp.ok) {
          const msg = (j && (j.error && (j.error.message || j.message))) || text || ("HTTP " + resp.status);
          const err = new Error("AI 接口返回错误：" + msg);
          err.code = "API_ERR";
          throw err;
        }
        if (!j || !j.choices || !j.choices.length) {
          const err = new Error("AI 接口返回内容为空");
          err.code = "API_ERR";
          throw err;
        }
        const content = (j.choices[0].message && j.choices[0].message.content) || "";
        if (!content.trim()) {
          const err = new Error("AI 接口返回内容为空");
          err.code = "API_ERR";
          throw err;
        }
        return {
          content: content.trim(),
          data: opts.parse !== false ? parseJson(content) : null
        };
      } catch (e) {
        lastErr = e;
        // 网络类错误可重试一次；业务错误（NO_KEY/API_ERR）直接抛出
        if (e.code === "NO_KEY" || e.code === "API_ERR" || attempt >= MAX_RETRY) throw e;
      }
    }
    throw lastErr;
  }

  /* 从文本中容错提取 JSON（数组或对象） */
  function parseJson(text) {
    const t = String(text).trim();
    // 去除 ```json ... ``` 围栏
    const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1].trim() : t;
    try { return JSON.parse(body); } catch (e) { /* fallthrough */ }
    // 截取第一个 [ 或 { 到最后一个匹配 ] 或 }
    const firstArr = body.indexOf("[");
    const firstObj = body.indexOf("{");
    const starts = [firstArr, firstObj].filter(i => i >= 0);
    if (starts.length) {
      const start = Math.min.apply(null, starts);
      const lastArr = body.lastIndexOf("]");
      const lastObj = body.lastIndexOf("}");
      const ends = [lastArr, lastObj].filter(i => i >= start);
      if (ends.length) {
        const end = Math.max.apply(null, ends);
        try { return JSON.parse(body.slice(start, end + 1)); } catch (e2) { /* fallthrough */ }
      }
    }
    return null;
  }

  /* 测试连接：发送最小请求 */
  async function test() {
    const r = await chat(
      [{ role: "user", content: "请只回复两个字：正常" }],
      { parse: false, maxTokens: 50, temperature: 0 }
    );
    return r.content;
  }

  global.Api = { chat, parseJson, test, buildUrl };
})(typeof window !== "undefined" ? window : globalThis);
