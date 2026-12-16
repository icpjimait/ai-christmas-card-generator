// Merry Shipmas AI 文案生成（Nebius Token Factory，OpenAI 兼容接口）。
// 环境变量：NEBIUS_API_KEY（必填，Netlify 后台设置，勿写进代码/前端）；
//           NEBIUS_MODEL（可选，默认 Qwen/Qwen3-30B-A3B-Instruct-2507）；
//           NEBIUS_BASE_URL（可选，默认 https://api.tokenfactory.nebius.com/v1）。
// 纪律：不记录 API key、不记录用户输入（小细节等个人内容）；
//       上游失败统一 502 + error code，前端自动回退本地文案池。
const DEFAULT_BASE_URL = "https://api.tokenfactory.nebius.com/v1";
const DEFAULT_MODEL = "Qwen/Qwen3-30B-A3B-Instruct-2507";
const MAX_BODY_BYTES = 8192;
const TIMEOUT_MS = 20000;
// 限流（2026-12-15 加，接 Key 前置条件）：防公开站点被反复调用烧 Nebius 余额。
// 按 IP 滑动窗口 + 每实例每日总量熔断，超限 429，前端自动回退本地文案。
// 注意：serverless 多实例各自计数，这是节流不是硬上限；硬上限靠 Nebius 余额本身。
// 可用环境变量调：RATE_LIMIT_PER_IP（默认 6/10分钟）、RATE_LIMIT_DAILY（默认 300/实例/天）。
const RATE_WINDOW_MS = 10 * 60 * 1000;
const ipHits = new Map(); // ip -> [timestamps]，只存时间戳不存输入
let dailyCount = 0;
let dailyDay = "";
function rateLimited(req) {
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  if (day !== dailyDay) { dailyDay = day; dailyCount = 0; ipHits.clear(); }
  const dailyCap = Math.max(1, Number(process.env.RATE_LIMIT_DAILY) || 300);
  if (dailyCount >= dailyCap) return true;
  const ip = (req.headers.get("x-nf-client-connection-ip")
    || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim()
    || "unknown");
  const perIp = Math.max(1, Number(process.env.RATE_LIMIT_PER_IP) || 6);
  const hits = (ipHits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= perIp) { ipHits.set(ip, hits); return true; }
  hits.push(now);
  ipHits.set(ip, hits);
  dailyCount += 1;
  if (ipHits.size > 5000) ipHits.clear(); // 防内存膨胀，宁可重置窗口
  return false;
}

const TONES = {
  "温暖": "warm and heartfelt",
  "幽默": "lightly humorous, playful jokes, never mean",
  "正式": "formal and gracious, suitable for colleagues or clients",
  "俏皮": "cute and playful, with a little sparkle",
};
const RELATIONSHIPS = {
  "朋友": "a friend",
  "家人": "a family member",
  "恋人": "a romantic partner",
  "同事": "a coworker",
  "客户": "a client",
};

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// 去控制字符、折叠空白、截断——用户输入只进 prompt，不进日志。
function clean(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function parseOptions(content) {
  if (typeof content !== "string") return null;
  const text = content.replace(/```(?:json)?/gi, "").trim();
  let list = null;
  try {
    const parsed = JSON.parse(text);
    list = Array.isArray(parsed) ? parsed : parsed.options;
  } catch {
    // 模型没按 JSON 输出时，退而按编号/空行切分
    list = text.split(/\n\s*\n|\n(?=\s*(?:\d+[.、)]|[-*])\s*)/)
      .map((s) => s.replace(/^\s*(?:\d+[.、)]|[-*])\s*/, "").trim())
      .filter(Boolean);
  }
  if (!Array.isArray(list)) return null;
  const options = list
    .filter((s) => typeof s === "string")
    .map((s) => s.replace(/\s+/g, " ").trim().slice(0, 500))
    .filter((s) => s.length >= 10);
  if (options.length < 3) return null;
  const three = options.slice(0, 3);
  if (new Set(three).size < 3) return null; // 三版必须互不相同
  return three;
}

export default async function handler(req) {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (rateLimited(req)) return json(429, { error: "rate_limited" });

  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) return json(413, { error: "payload_too_large" });
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { error: "payload_too_large" });

  let input;
  try { input = JSON.parse(raw); } catch { return json(400, { error: "bad_json" }); }
  if (!input || typeof input !== "object") return json(400, { error: "bad_json" });

  const recipient = clean(input.recipient, 40);
  const relationship = RELATIONSHIPS[clean(input.relationship, 20)] || "someone dear";
  const tone = TONES[clean(input.tone, 20)] || TONES["温暖"];
  const language = input.language === "en" ? "en" : "zh";
  const detail = clean(input.detail, 120);
  const variant = Number.isInteger(input.variant) && input.variant >= 0
    ? Math.min(input.variant, 999) : 0;
  // signature 只作上下文校验长度，卡面落款由前端渲染，文案正文不带签名。
  clean(input.signature, 40);

  const inceptionKey = process.env.INCEPTION_API_KEY;
  const nebiusKey = process.env.NEBIUS_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!inceptionKey && !nebiusKey && !groqKey && !geminiKey) return json(502, { error: "missing_api_key" });
  const useGemini = !inceptionKey && !nebiusKey && !groqKey && !!geminiKey;
  const model = inceptionKey
    ? (clean(process.env.INCEPTION_MODEL, 120) || "mercury-3")
    : useGemini
    ? (clean(process.env.GEMINI_MODEL, 120) || "gemini-2.5-flash")
    : groqKey && !nebiusKey
      ? (clean(process.env.GROQ_MODEL, 120) || "llama-3.3-70b-versatile")
      : (clean(process.env.NEBIUS_MODEL, 120) || DEFAULT_MODEL);

  const langName = language === "zh" ? "Simplified Chinese" : "English";
  const system = [
    "You write short Christmas card greetings.",
    `Reply with JSON only, exactly: {"options":["...","...","..."]}`,
    `Write all three options entirely in ${langName}.`,
    "Each option: 2-4 sentences, distinct wording and angle, no placeholders,",
    "no brackets, no salutation line (the card already shows the recipient),",
    "no signature, no markdown, no numbering inside the strings.",
  ].join(" ");
  const user = [
    `Tone: ${tone}. The card is for ${relationship}${recipient ? ` named ${recipient}` : ""}.`,
    detail
      ? `Weave this personal detail only the sender and recipient understand into ALL THREE options, naturally and differently each time: "${detail}"`
      : "No personal detail was given; do not invent a specific shared memory.",
    variant > 0
      ? `This is shuffle batch ${variant}: make these noticeably different from a first batch.`
      : "This is the first batch.",
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let upstream;
  try {
    upstream = useGemini
      ? await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": geminiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: user }] }],
            generationConfig: { temperature: 0.9, maxOutputTokens: 900, responseMimeType: "application/json" },
          }),
          signal: controller.signal,
        })
      : await fetch(inceptionKey ? "https://api.inceptionlabs.ai/v1/chat/completions" : groqKey && !nebiusKey ? "https://api.groq.com/openai/v1/chat/completions" : `${(clean(process.env.NEBIUS_BASE_URL, 200) || DEFAULT_BASE_URL).replace(/\/+$/, "")}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${inceptionKey || nebiusKey || groqKey}` },
          body: JSON.stringify({
            model,
            messages: [{ role: "system", content: system }, { role: "user", content: user }],
            temperature: 0.9, max_tokens: 900,
          }),
          signal: controller.signal,
        });
  } catch (err) {
    return json(502, { error: err && err.name === "AbortError" ? "upstream_timeout" : "upstream_unreachable" });
  } finally {
    clearTimeout(timer);
  }

  if (!upstream.ok) return json(502, { error: "upstream_error" });

  let data;
  try { data = await upstream.json(); } catch { return json(502, { error: "bad_upstream_response" }); }
  const options = parseOptions(useGemini ? data?.candidates?.[0]?.content?.parts?.map((x) => x.text || "").join("") : data?.choices?.[0]?.message?.content);
  if (!options) return json(502, { error: "bad_upstream_response" });

  return json(200, { options, model });
}
