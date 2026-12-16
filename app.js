"use strict";
// Merry Shipmas 贺卡 app（骨架 V0.1 预搭 + 2026-12-12 按开场包 V1.3 §六设计决定拼装）。
// AI 文案：优先 POST /.netlify/functions/generate（Nebius，Key 只在服务端环境变量），
// 失败/超时自动回退本地文案池 generateCopy()，流程不断。
// 分享模式无后端：卡面状态编码进短链 /c/<base64url(JSON)>（Netlify redirect 回 index），
// 旧版 ?view=share&t=&to=&body=&from=&lang= 链接继续兼容。
// 限制：无后端存储就做不到真·短 ID，payload 仍随文案变长（约为旧链接一半）；
// 拿到链接者可见文案、改 payload 即改卡。
const TEMPLATES = {
  minimal:   { src: "/templates/template-01-minimal.jpg",   color: "#23402e", top: 0.46 },
  warm:      { src: "/templates/template-02-warm.jpg",      color: "#5a2e1c", top: 0.58 },
  retro:     { src: "/templates/template-03-retro.jpg",     color: "#43301f", top: 0.40 },
  playful:   { src: "/templates/template-04-playful.jpg",   color: "#1f4d33", top: 0.34 },
  premium:   { src: "/templates/template-05-premium.jpg",   color: "#f3e9d2", top: 0.36, shadow: true, shadowColor: "rgba(0,0,0,0.6)" },
  snownight: { src: "/templates/template-06-snownight.jpg", color: "#f4f7ff", top: 0.38, shadow: true },
};
// 卡面衬线（中文思源宋体一类）；界面保持无衬线（styles.css）。
const SERIF = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif';
// 长文溢出：正文字号三档（1080 宽导出 px），行距按 1.65 等比。
const FONT_TIERS = [46, 40, 36];
// 文案安全区下限（占画布高比例）——工作值，待 Ethan 看真实渲染后定版。
const SAFE_BOTTOM = 0.92;
const EXPORT_W = 1080, EXPORT_H = 1920;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let current = "minimal";
const $ = (id) => document.getElementById(id);

// 界面双语（@connolly201988 反馈）：切语言时全部 UI 标签/按钮/占位/选项一起换，
// 不只是生成文案。关系/语气选项的 value 保持中文键（文案池索引），只换显示文字。
const I18N = {
  zh: {
    title: "Merry Shipmas · AI 圣诞贺卡", h1: "🎄 AI 圣诞贺卡",
    sub: "选模板，写一句只有你们懂的话，生成一张能分享的卡。",
    templates: "模板", tplMinimal: "极简", tplWarm: "温暖", tplRetro: "复古",
    tplPlayful: "俏皮", tplPremium: "高级", tplSnow: "雪夜",
    recipient: "收卡人", recipientPh: "例如：小满",
    relationship: "你们的关系", relFriend: "朋友", relFamily: "家人",
    relPartner: "恋人", relCoworker: "同事", relClient: "客户",
    tone: "语气", toneWarm: "温暖", toneFunny: "幽默", toneFormal: "正式", tonePlayful: "俏皮",
    lang: "语言", detail: "一个只有你们懂的小细节（可选）", detailPh: "例如：楼下那家热可可",
    sender: "落款", senderPh: "你的名字", generate: "生成 3 版文案",
    options: "文案版本", shuffle: "🔀 换一批文案",
    shuffleAria: "换一批文案（不会覆盖已编辑的卡面文案）",
    shuffled: "已换一批——点任意一版才会替换卡面，你已编辑的文案还在。",
    generating: "AI 正在写…", aiBusy: "AI 暂时忙，已为你准备本地文案。",
    copy: "卡面文案（可手改）", download: "⬇ 下载 PNG", share: "复制分享链接",
    note: "文案可自由手改，点「换一批文案」再来几版灵感。分享链接把卡面内容编码在网址里，无需账号；链接较长，且拿到链接的人都能看到文案。",
    previewAria: "贺卡预览",
    overflow: "文案太长，缩到最小字号也放不进卡面安全区——请删减几句再下载/分享。",
    exportFail: "导出失败：模板图没加载出来，请刷新页面再试。",
    shareCopied: "分享链接已复制，打开就是这张卡。", sharePrompt: "复制分享链接：",
    makeMine: "做一张我的 · Make mine",
  },
  en: {
    title: "Merry Shipmas · AI Christmas Card", h1: "🎄 AI Christmas Card",
    sub: "Pick a template, add a detail only you two know, and make a card you can share.",
    templates: "Template", tplMinimal: "Minimal", tplWarm: "Warm", tplRetro: "Vintage",
    tplPlayful: "Playful", tplPremium: "Premium", tplSnow: "Snowy Night",
    recipient: "Recipient", recipientPh: "e.g. Alex",
    relationship: "Your relationship", relFriend: "Friend", relFamily: "Family",
    relPartner: "Partner", relCoworker: "Coworker", relClient: "Client",
    tone: "Tone", toneWarm: "Warm", toneFunny: "Funny", toneFormal: "Formal", tonePlayful: "Playful",
    lang: "Language", detail: "A detail only you two know (optional)", detailPh: "e.g. that hot cocoa place downstairs",
    sender: "From", senderPh: "Your name", generate: "Generate 3 versions",
    options: "Wording options", shuffle: "🔀 Shuffle wording",
    shuffleAria: "Shuffle wording (keeps your edited card text)",
    shuffled: "Shuffled — tap a version to use it; your edited text is untouched.",
    generating: "AI is writing…", aiBusy: "AI is busy, local wording shown.",
    copy: "Card text (editable)", download: "⬇ Download PNG", share: "Copy share link",
    note: "Edit the wording freely, or shuffle for fresh ideas. The share link encodes the card in the URL — no account needed; the link is long, and anyone with it can read the card.",
    previewAria: "Card preview",
    overflow: "Too long — even at the smallest size it won't fit the card. Please trim a few lines before downloading or sharing.",
    exportFail: "Export failed: the template image didn't load. Please refresh and try again.",
    shareCopied: "Share link copied — opening it shows this card.", sharePrompt: "Copy your share link:",
    makeMine: "Make mine · 做一张我的",
  },
};
const uiLang = () => ($("lang") && $("lang").value === "en" ? "en" : "zh");
const t = (key) => I18N[uiLang()][key];

function applyLang() {
  const dict = I18N[uiLang()];
  document.documentElement.lang = uiLang() === "en" ? "en" : "zh-CN";
  document.title = dict.title;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const v = dict[el.dataset.i18n];
    if (v) el.textContent = v;
  });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
    const v = dict[el.dataset.i18nPh];
    if (v) el.placeholder = v;
  });
  $("shuffle").textContent = dict.shuffle;
  $("shuffle").setAttribute("aria-label", dict.shuffleAria);
  $("previewWrap").setAttribute("aria-label", dict.previewAria);
  $("shuffleStatus").textContent = "";
  $("shareStatus").textContent = "";
}

const FALLBACK = {
  zh: {
    "温暖": [
      "圣诞快乐。愿你这一年没说出口的辛苦，都被冬天轻轻接住；新的一年，有人陪你吃热乎的饭。",
      "愿这个圣诞的灯火，照到你心里最安静的角落。明年也要好好被爱、好好休息。",
      "把祝福折进雪里寄给你：身体健康，心里有光，身边有人。",
      "圣诞快乐。愿你被温柔以待，也愿你对自己的好，不用等到明年。",
      "这一年辛苦了。圣诞这几天，把节奏放慢，把喜欢的人和热乎的饭都安排上。",
      "愿雪落下的声音，能替我说一句：有你在，真好。圣诞快乐。",
    ],
    "幽默": [
      "圣诞快乐！愿你的烦恼像雪一样，落地就化；愿你的好运像圣诞老人，半夜偷偷塞满袜子。",
      "祝你明年：工资涨得比体重快，假期多得比会议多。圣诞先快乐起来！",
      "愿圣诞老人今年别迷路，把你许的愿一个不落全送到——包括那个有点贪心的。",
      "圣诞快乐！愿你的袜子被塞满，愿你的闹钟在假期集体失灵。",
      "祝你圣诞有火鸡、有蛋糕，还有人替你洗碗。",
      "愿今年的圣诞老人懂你：少送袜子，多送假期和好运。",
    ],
    "正式": [
      "值此圣诞佳节，谨致诚挚祝福。愿新的一年合作顺遂、身体健康、万事胜意。",
      "圣诞快乐。感谢这一年的信任与支持，期待来年继续携手，共创佳绩。",
      "谨祝圣诞愉快、新年吉祥。愿您与家人平安喜乐，事业蒸蒸日上。",
      "圣诞佳节至，谨祝您阖家安康、诸事顺遂，新年再创佳绩。",
      "感谢您这一年的支持与陪伴。圣诞快乐，愿新年合作更上一层楼。",
      "值此佳节，送上最诚挚的问候：平安、健康、顺遂，圣诞快乐。",
    ],
    "俏皮": [
      "叮！你的圣诞快乐已送达，请签收～愿你被糖果、雪花和喜欢的人包围！",
      "圣诞快乐呀！今天的任务只有一个：开心。其他都交给圣诞老人加班。",
      "愿你的圣诞像热可可一样甜，像毛线袜一样暖，像拆礼物一样惊喜连连！",
      "圣诞快乐！愿你今天收到的礼物，比你偷偷许的愿还多一件。",
      "雪花在跳舞，铃铛在唱歌，你负责美美地开心就好。圣诞快乐！",
      "把烦恼挂到圣诞树上当装饰吧——看，瞬间顺眼多了。圣诞快乐！",
    ],
  },
  en: {
    "温暖": [
      "Merry Christmas — may your holidays be warm, your cocoa hot, and your people close.",
      "Wishing you a quiet, golden Christmas and a new year that treats you gently.",
      "May the lights of this season find the softest corner of your heart. Merry Christmas.",
      "Merry Christmas. May you be loved as gently as you love everyone else.",
      "You worked hard this year. This Christmas, slow down — good food, close people, no rush.",
      "May the falling snow say it for me: I'm glad you're in my life. Merry Christmas.",
    ],
    "幽默": [
      "Merry Christmas! May your troubles melt like snow and your luck arrive like Santa — overnight, in bulk.",
      "Wishing you a raise bigger than your holiday weight gain. Merry Christmas!",
      "Hope Santa doesn't get lost this year — especially with that one greedy wish of yours.",
      "Merry Christmas! May your stocking be full and your alarm clock mysteriously broken all holiday.",
      "Wishing you turkey, cake, and someone else doing the dishes. Merry Christmas!",
      "May Santa get you this year: fewer socks, more days off and good luck.",
    ],
    "正式": [
      "Warmest Christmas wishes. Thank you for your trust this year; here's to a successful year ahead.",
      "Merry Christmas and best wishes for health, prosperity, and continued partnership in the new year.",
      "Season's greetings to you and your family — peace, joy, and every success in the coming year.",
      "Warmest wishes this Christmas — health, peace, and continued success in the new year.",
      "Thank you for your support this year. Merry Christmas, and here's to an even better year together.",
      "With sincere greetings for Christmas and the new year: good health and every success.",
    ],
    "俏皮": [
      "Ding! Your Merry Christmas has been delivered — please sign with a smile!",
      "Merry Christmas! Today's only assignment: be happy. Santa handles the rest.",
      "May your Christmas be as sweet as cocoa, as cozy as wool socks, and full of surprises!",
      "Merry Christmas! May you receive one more gift than you secretly wished for.",
      "Snowflakes are dancing, bells are singing — your only job is to sparkle. Merry Christmas!",
      "Hang your worries on the tree as ornaments. See? Instantly cuter. Merry Christmas!",
    ],
  },
};

// 小细节织入句式（shuffle 时轮换说法与落点，让每批真的不一样；第 0 批保持原句式）
const DETAIL_WEAVES = {
  zh: [
    (d) => `对了，还想起${d}——明年也要一起去。`,
    (d) => `一想到${d}就忍不住笑，这个圣诞也分你一半。`,
    (d) => `${d}，这件事我可一直记着呢。圣诞快乐。`,
    (d) => `愿明年的我们，还能一起去${d}。`,
    (d) => `说到冬天，就会想起${d}，心里一下就暖了。`,
    (d) => `把${d}也写进今年的祝福里——愿我们年年都有新故事。`,
  ],
  en: [
    (d) => `P.S. Still thinking of ${d} — let's do it again next year.`,
    (d) => `Thinking of ${d} still makes me smile — sharing this Christmas with you.`,
    (d) => `And ${d} — I haven't forgotten. Merry Christmas.`,
    (d) => `Here's to doing ${d} together again next year.`,
    (d) => `Winter always brings ${d} to mind, and it warms me right up.`,
    (d) => `Counting ${d} among this year's blessings — here's to more stories together.`,
  ],
};

// variant=0 为首批（原 3 版 + 原织入句式）；shuffle 时 variant 递增：
// 文案池滑动取 3 版、顺序轮转、小细节换句式换落点，连续 shuffle 不重样。
function generateCopy({ tone, lang, detail, variant = 0 }) {
  const pool = FALLBACK[lang][tone];
  const start = (variant * 2) % pool.length;
  const base = [0, 1, 2].map((i) => pool[(start + i) % pool.length]);
  if (variant > 0) base.push(base.shift()); // 轮转顺序，避免首版总是同一句
  if (detail) {
    // 小细节织入每一版（@connolly201988 反馈）：每版换一种说法，
    // shuffle 时整体轮换句式，同一批三版互不相同、批与批也不同。
    const weaves = DETAIL_WEAVES[lang];
    const sep = lang === "zh" ? "" : " ";
    for (let i = 0; i < base.length; i++) {
      base[i] = base[i] + sep + weaves[(variant + i) % weaves.length](detail);
    }
  }
  return base;
}

/* ---------- 文案排版判定（按导出尺寸，预览与导出共用同一结论） ---------- */
const measureCtx = document.createElement("canvas").getContext("2d");

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxWidth && line) { lines.push(line); line = ch; }
      else line += ch;
    }
    lines.push(line);
  }
  return lines;
}

// 返回 { size, lineHeight, lines, fits }：依次试 46→40→36，取第一个能放进安全区的档位；
// 三档都放不下时 fits=false，调用方提示用户删减（不静默截断）。
function fitBody(text, templateKey, hasTo, hasFrom) {
  const t = TEMPLATES[templateKey];
  let last = null;
  for (const size of FONT_TIERS) {
    measureCtx.font = `${size}px ${SERIF}`;
    const lines = wrapText(measureCtx, text, EXPORT_W * 0.8);
    const lineHeight = Math.round(size * 1.65);
    let height = lines.length * lineHeight;
    if (hasTo) height += 84;            // 称呼行 + 间隔（与导出一致）
    if (hasFrom) height += 36 + 38;     // 落款间隔 + 落款字高
    const fits = EXPORT_H * t.top + height <= EXPORT_H * SAFE_BOTTOM;
    last = { size, lineHeight, lines, fits };
    if (fits) return last;
  }
  return last;
}

function applyTier(cardEl, fit) {
  if (fit.size === FONT_TIERS[0]) delete cardEl.dataset.fontTier;
  else cardEl.dataset.fontTier = String(fit.size);
}

/* ---------- 编辑视图 ---------- */
function cardLines() {
  const to = $("recipient").value.trim();
  const from = $("sender").value.trim();
  return {
    to: to ? ($("lang").value === "zh" ? `致 ${to}` : `Dear ${to}`) : "",
    body: $("copy").value,
    from: from ? `— ${from}` : "",
  };
}

function render() {
  const { to, body, from } = cardLines();
  $("cardTo").textContent = to;
  $("cardBody").textContent = body;
  $("cardFrom").textContent = from;
  const fit = fitBody(body, current, Boolean(to), Boolean(from));
  applyTier($("card"), fit);
  const warn = $("overflowWarn");
  if (!fit.fits && body.trim()) {
    warn.textContent = t("overflow");
    warn.hidden = false;
  } else {
    warn.hidden = true;
    warn.textContent = "";
  }
  return fit;
}

function reveal(cardEl) {
  if (reducedMotion.matches) return;
  cardEl.classList.remove("reveal");
  void cardEl.offsetWidth; // 重启动画
  cardEl.classList.add("reveal");
}

function setTemplate(key, { fade = true } = {}) {
  current = key;
  document.querySelectorAll("#templates button").forEach((b) => {
    const active = b.dataset.t === key;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", String(active));
  });
  const img = $("bg");
  const swap = () => { img.src = TEMPLATES[key].src; };
  if (fade && !reducedMotion.matches && img.getAttribute("src") !== TEMPLATES[key].src) {
    img.classList.add("is-fading");
    window.setTimeout(() => {
      if (current !== key) return; // 快速连点时只认最后一次选择
      swap();
      img.addEventListener("load", () => img.classList.remove("is-fading"), { once: true });
      // 图片已缓存时 load 可能不触发，兜底移除淡出态
      window.setTimeout(() => img.classList.remove("is-fading"), 250);
    }, 180);
  } else {
    swap();
  }
  $("card").dataset.t = key;
  render();
}

$("templates").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-t]");
  if (btn && btn.dataset.t !== current) setTemplate(btn.dataset.t);
});

let shuffleSeed = 0;

function renderOptions(options, { selectFirst }) {
  const box = $("options");
  box.innerHTML = "";
  options.forEach((text, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    const active = selectFirst && i === 0;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", String(active));
    b.addEventListener("click", () => {
      box.querySelectorAll("button").forEach((x) => {
        const on = x === b;
        x.classList.toggle("active", on);
        x.setAttribute("aria-pressed", String(on));
      });
      $("copy").value = text;
      $("shuffleStatus").textContent = "";
      render();
    });
    box.appendChild(b);
  });
}

function currentInputs(variant) {
  return {
    tone: $("tone").value, lang: $("lang").value,
    detail: $("detail").value.trim(), variant,
  };
}

/* ---------- AI 文案（Nebius 经 Netlify Function，失败回退本地池） ---------- */
let copyBusy = false;

function setCopyBusy(busy) {
  copyBusy = busy;
  const gen = $("generate"), shuf = $("shuffle");
  gen.disabled = busy;
  shuf.disabled = busy;
  gen.setAttribute("aria-busy", String(busy));
  shuf.setAttribute("aria-busy", String(busy));
  gen.textContent = busy ? t("generating") : t("generate");
  // shuffle 按钮保留原标签（disabled 态已示忙），不加动画，reduced-motion 安全。
}

// 成功返回 3 版字符串数组；任何失败返回 null，调用方回退本地池。
async function requestAICopy(variant) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch("/.netlify/functions/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        recipient: $("recipient").value.trim(),
        relationship: $("relationship").value,
        tone: $("tone").value,
        language: $("lang").value,
        detail: $("detail").value.trim(),
        signature: $("sender").value.trim(),
        variant,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !Array.isArray(data.options)) return null;
    const options = data.options
      .filter((s) => typeof s === "string")
      .map((s) => s.trim().slice(0, 500))
      .filter(Boolean);
    return options.length >= 3 ? options.slice(0, 3) : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

$("generate").addEventListener("click", async () => {
  if (copyBusy) return;
  shuffleSeed = 0;
  setCopyBusy(true);
  const ai = await requestAICopy(0);
  setCopyBusy(false);
  const options = ai || generateCopy(currentInputs(0));
  renderOptions(options, { selectFirst: true });
  $("copy").value = options[0];
  $("shuffleStatus").textContent = ai ? "" : t("aiBusy");
  render();
  reveal($("card"));
});

// Shuffle（@lvam 反馈）：只换候选文案，不动编辑框里已改的文案、
// 不动模板与各项输入；点任意一版才替换卡面。AI 失败回退本地池换一批。
$("shuffle").addEventListener("click", async () => {
  if (copyBusy) return;
  shuffleSeed += 1;
  const seed = shuffleSeed;
  setCopyBusy(true);
  const ai = await requestAICopy(seed);
  setCopyBusy(false);
  renderOptions(ai || generateCopy(currentInputs(seed)), { selectFirst: false });
  $("shuffleStatus").textContent = ai ? t("shuffled") : t("aiBusy");
});

$("lang").addEventListener("change", () => { applyLang(); render(); });
applyLang();

["recipient", "sender", "copy", "lang"].forEach((id) => $(id).addEventListener("input", render));

/* ---------- PNG 导出 ---------- */
async function ensureCardFonts() {
  // 导出前等卡面衬线加载完成，避免分享图与预览字体不一致；加载失败则回退系统衬线。
  try {
    await Promise.all([
      document.fonts.load(`600 44px "Noto Serif SC"`),
      document.fonts.load(`400 46px "Noto Serif SC"`),
    ]);
    await document.fonts.ready;
  } catch { /* 回退字体栈继续导出 */ }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

$("download").addEventListener("click", async () => {
  const { to, body, from } = cardLines();
  const fit = fitBody(body, current, Boolean(to), Boolean(from));
  if (!fit.fits && body.trim()) {
    render(); // 显示删减提示
    $("copy").focus();
    return;
  }
  const btn = $("download");
  btn.disabled = true;
  try {
    await ensureCardFonts();
    const img = await loadImage(TEMPLATES[current].src);
    const W = EXPORT_W, H = EXPORT_H;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    // 模板图 1120x2240，居中裁到 9:16
    const cropH = img.width * H / W;
    ctx.drawImage(img, 0, (img.height - cropH) / 2, img.width, cropH, 0, 0, W, H);
    const t = TEMPLATES[current];
    ctx.fillStyle = t.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    if (t.shadow) {
      // 深底模板（雪夜/高级）：导出补文字阴影与预览一致（预览 0 1px 10px @380px 宽 → 导出等比放大）
      ctx.shadowColor = t.shadowColor || "rgba(10,20,50,0.55)";
      ctx.shadowOffsetY = 3;
      ctx.shadowBlur = 28;
    }
    let y = H * t.top;
    if (to) { ctx.font = `600 44px ${SERIF}`; ctx.fillText(to, W / 2, y); y += 84; }
    ctx.font = `${fit.size}px ${SERIF}`;
    for (const line of fit.lines) { ctx.fillText(line, W / 2, y); y += fit.lineHeight; }
    if (from) { ctx.font = `38px ${SERIF}`; ctx.fillText(from, W / 2, y + 36); }
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    const a = document.createElement("a");
    a.download = "christmas-card.png";
    a.href = canvas.toDataURL("image/png");
    a.click();
  } catch {
    $("shareStatus").textContent = t("exportFail");
  } finally {
    btn.disabled = false;
  }
});

/* ---------- 分享短链 /c/<payload>（base64url 编码，无后端） ---------- */
function encodeCard(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeCard(payload) {
  const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
function shareUrl() {
  const { body } = cardLines();
  const payload = encodeCard({
    t: current, l: $("lang").value,
    to: $("recipient").value.trim(), b: body, f: $("sender").value.trim(),
  });
  return `${location.origin}/c/${payload}`;
}

$("share").addEventListener("click", async () => {
  const fit = render();
  if (!fit.fits && $("copy").value.trim()) { $("copy").focus(); return; }
  const url = shareUrl();
  try {
    await navigator.clipboard.writeText(url);
    $("shareStatus").textContent = t("shareCopied");
  } catch {
    window.prompt(t("sharePrompt"), url);
  }
});

/* ---------- 分享视图 ---------- */
function initShare(state) {
  const key = TEMPLATES[state.t] ? state.t : "minimal";
  const lang = state.l === "en" ? "en" : "zh";
  const toName = String(state.to || "").slice(0, 40);
  const fromName = String(state.f || "").slice(0, 40);
  const body = String(state.b || "").slice(0, 500);
  const to = toName ? (lang === "zh" ? `致 ${toName}` : `Dear ${toName}`) : "";
  const from = fromName ? `— ${fromName}` : "";

  $("editorView").hidden = true;
  $("shareView").hidden = false;
  document.title = lang === "zh" ? "一张圣诞贺卡 🎄" : "A Christmas card for you 🎄";
  document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  $("makeMine").textContent = I18N[lang].makeMine;
  const card = $("shareCard");
  card.dataset.t = key;
  // 模板图走根绝对路径：/c/<payload> 下相对路径会解析到 /c/ 下面导致背景 404
  $("shareBg").src = TEMPLATES[key].src;
  $("makeMine").href = location.origin + "/";
  $("shareTo").textContent = to;
  $("shareBody").textContent = body;
  $("shareFrom").textContent = from;
  card.setAttribute("aria-label", [to, body, from].filter(Boolean).join(" "));
  applyTier(card, fitBody(body, key, Boolean(to), Boolean(from)));
  reveal(card);
}

/* ---------- 启动 ---------- */
const params = new URLSearchParams(location.search);
const shortMatch = location.pathname.match(/^\/c\/([A-Za-z0-9_-]+)\/?$/);
let shareState = null;
if (shortMatch) {
  try { shareState = decodeCard(shortMatch[1]); } catch { shareState = null; }
} else if (params.get("view") === "share") {
  shareState = {
    t: params.get("t"), l: params.get("lang"),
    to: params.get("to"), b: params.get("body"), f: params.get("from"),
  };
}
if (shareState) {
  initShare(shareState);
} else {
  $("card").dataset.t = current;
  $("generate").click();
}
// 衬线字体到位后按真实字宽重判一次溢出档位（分享视图只重判档位，不重播揭示动画）
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => {
    if (shareState) {
      const key = TEMPLATES[shareState.t] ? shareState.t : "minimal";
      applyTier($("shareCard"), fitBody(
        String(shareState.b || "").slice(0, 500), key,
        Boolean(shareState.to), Boolean(shareState.f)));
    } else {
      render();
    }
  }).catch(() => {});
}
