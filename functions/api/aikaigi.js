// POST /api/aikaigi -> 「ミートボーのAI作戦会議」参加希望フォームの受付。
// GET  /api/aikaigi -> 受付一覧（X-Aikaigi-Passヘッダー必須。AIKAIGI_PASS未登録の間はX-Board-Pin）。?format=csv でスプレッドシートに貼れるCSV。
//
// 【試作・未公開】このフォルダ（form-test）はこのPCの中だけで動かす試作。サイト(miitobow-site)にはまだ入れていない。
// 保存先: 既存のMIITOBOW_BOARD KV。キーは「aikaigi:r:<受付ID>」＋索引「aikaigi:index」（list()は使わない＝無料枠の節約）。
// 順序: 先に保存 → スプレッドシートへ1行追加（SHEET_WEBHOOK_URLがある時だけ）→ LINE通知。
//       後ろの2つが失敗しても受付データは失われない（状態を残す）。通知本文に個人情報は載せない。
import { denyIfBadPin, loadIndex, saveIndex, rebuildCache } from "./board/_lib.js";

const AREAS = ["北九州", "福岡", "佐賀", "大分"];
const TIMES = ["平日の昼", "平日の夜", "土日の昼", "土日の夜"];
const GENRES = ["SNS・集客", "事務・書類づくり", "お店やサービスの案内", "家事・暮らし", "勉強・調べもの", "その他"];
const EXPS = ["使ったことがない", "ときどき使う", "よく使う"];
const CAP = 4;   // 1組の定員。5人目からは別の日の2組目（2人以上で成立）
const STATUSES = ["new", "scheduling", "paid", "confirmed", "cancelled"];   // cancelledは人数に数えない
const MAX_TEXT = 200, MAX_MEMO = 1000, MAX_CONTACT = 254;
const RATE_MAX = 5, RATE_TTL = 3600;
const RETENTION_TTL = 60 * 60 * 24 * 183;   // 約6か月で自動的に消える（個人情報の文面と一致させること）
const NL = String.fromCharCode(10);

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
async function sha(text) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 24);
}
function newId() {
  const d = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
  const r = [...crypto.getRandomValues(new Uint8Array(3))].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `A-${d}-${r}`;
}
function clean(s, max) {
  return typeof s === "string" ? s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max) : "";
}
function pick(arr, allowed) {   // 選択肢の中にあるものだけ残す（重複なし）
  return Array.isArray(arr) ? allowed.filter((v) => arr.includes(v)) : [];
}
// スプレッドシートの数式として解釈される先頭文字を無効化（CSV/Sheets取り込み時の対策）
function safeCell(v) {
  const s = String(v ?? "");
  return /^[\s=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/.test(s) ? "'" + s : s;   // 全角の＝＋－＠・先頭の空白/改行も無効化
}

async function appendToSheet(env, rec) {
  if (!env.SHEET_WEBHOOK_URL) return "unconfigured";
  try {
    const res = await fetch(env.SHEET_WEBHOOK_URL, {
      method: "POST", redirect: "follow",
      headers: { "content-type": "text/plain;charset=utf-8" },   // Apps Scriptはプリフライトを受けないのでtext/plain
      body: JSON.stringify({
        token: env.SHEET_WEBHOOK_TOKEN || "",
        row: [rec.at, rec.id, rec.areas.join("・"), rec.station, rec.times.join("・"), rec.genres.join("・"), rec.exp, rec.nick, rec.contact, rec.memo, rec.status].map(safeCell),
      }),
    });
    if (!res.ok) return "failed";
    const t = await res.text();
    return t.trim() === "ok" ? "sent" : "failed";
  } catch (e) { return "failed"; }
}

async function notifyLine(env, rec) {
  if (!env.LINE_TOKEN || !env.LINE_ADMIN_TO) return "unconfigured";   // 宛先が無い時にbroadcast（全友だちへ一斉送信）へ落とさない
  const text = `【AI作戦会議・参加希望】${NL}受付ID：${rec.id}${NL}希望地域：${rec.areas.join("・")}${NL}（くわしくはスプレッドシートで確認できます）`;
  const url = "https://api.line.me/v2/bot/message/push";
  const payload = { to: env.LINE_ADMIN_TO, messages: [{ type: "text", text }] };
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer " + env.LINE_TOKEN }, body: JSON.stringify(payload) });
    return res.ok ? "sent" : "failed";
  } catch (e) { return "failed"; }
}

// 参加希望が届いたら、掲示板（運営者だけが見る）に1件投稿して知らせる。LINEが未設定でも気づけるようにするため。
// 本文に載せるのは受付IDと希望地域だけ（名前・メール・困りごとは載せない）。失敗しても受付は成功のまま。
async function notifyBoard(env, rec) {
  try {
    // 掲示板が通知であふれないよう、全体で1時間に20件まで（超えた分は通知だけ飛ばす。受付自体は成功・保存済み）
    const hkey = "aikaigi:bn:" + new Date().toISOString().slice(0, 13);
    const n = parseInt((await env.MIITOBOW_BOARD.get(hkey)) || "0", 10);
    if (n >= 20) return "skipped";
    await env.MIITOBOW_BOARD.put(hkey, String(n + 1), { expirationTtl: 7200 });
    const createdAt = Date.now();
    const id = crypto.randomUUID();
    const post = { id, createdAt, title: "【AI作戦会議】新しい参加希望", text: `受付ID：${rec.id}${NL}希望地域：${rec.areas.join("・")}${NL}（くわしくは管理用の一覧で確認。個人情報はここに載せていません）` };
    const key = `post:${createdAt}:${id}`;
    await env.MIITOBOW_BOARD.put(key, JSON.stringify(post));
    const index = await loadIndex(env);
    const newIndex = [{ id, key, createdAt, hasImages: false, hasVideo: false }, ...index];
    await saveIndex(env, newIndex);
    await rebuildCache(env, newIndex);
    return "sent";
  } catch (e) { return "failed"; }
}

export async function onRequestPost({ request, env }) {
  if (!env.MIITOBOW_BOARD) return json({ error: "storage_unavailable" }, 503);
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: "invalid_body" }, 400); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({ error: "invalid_body" }, 400);
  if (b.hp) return json({ ok: true, id: "A-ignored" });   // 見えない欄に値＝機械の送信。受け付けたふりをして捨てる

  const areas = pick(b.areas, AREAS), times = pick(b.times, TIMES);
  const genres = pick(b.genres, GENRES), exp = EXPS.includes(b.exp) ? b.exp : "";
  const station = clean(b.station, MAX_TEXT), nick = clean(b.nick, 50);
  const contact = clean(b.contact, MAX_CONTACT), memo = clean(b.memo, MAX_MEMO);
  const idem = /^[0-9a-f-]{16,64}$/i.test(String(b.key || "")) ? String(b.key) : "";

  const errors = {};
  if (!areas.length) errors.areas = "希望の地域を選んでください。";
  if (!station) errors.station = "来やすい駅や市を入れてください。";
  if (!times.length) errors.times = "都合のよい曜日・時間帯を選んでください。";
  if (!genres.length) errors.genres = "困りごとのジャンルを選んでください。";
  if (!exp) errors.exp = "AIを使った経験を選んでください。";
  if (!nick) errors.nick = "呼び名を入れてください。";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) errors.contact = "メールアドレスを正しく入れてください。";
  if (b.agree !== true) errors.agree = "お願いと返金についての確認が必要です。";
  if (Object.keys(errors).length) return json({ error: "validation", fields: errors }, 400);

  if (idem) {   // 二重送信の防止
    const prev = await env.MIITOBOW_BOARD.get("aikaigi:k:" + idem);
    if (prev) return json({ ok: true, id: prev, duplicate: true });
  }
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";   // 接続元はハッシュ化して1時間だけ保持
  const rkey = "aikaigi:rl:" + (await sha(ip));
  const cnt = parseInt((await env.MIITOBOW_BOARD.get(rkey)) || "0", 10);
  if (cnt >= RATE_MAX) return json({ error: "rate_limited" }, 429);
  await env.MIITOBOW_BOARD.put(rkey, String(cnt + 1), { expirationTtl: RATE_TTL });

  const rec = { id: newId(), at: new Date().toISOString(), areas, station, times, genres, exp, nick, contact, memo, status: "new", sheet: "pending", notify: "pending" };
  try {   // 1) 保存（失敗したら受付成功とは言わない）
    await env.MIITOBOW_BOARD.put("aikaigi:r:" + rec.id, JSON.stringify(rec), { expirationTtl: RETENTION_TTL });
    let idx = [];
    try { idx = JSON.parse((await env.MIITOBOW_BOARD.get("aikaigi:index")) || "[]"); } catch (e) { idx = []; }
    idx.push(rec.id);
    await env.MIITOBOW_BOARD.put("aikaigi:index", JSON.stringify(idx.slice(-500)));
    if (idem) await env.MIITOBOW_BOARD.put("aikaigi:k:" + idem, rec.id, { expirationTtl: 86400 });
    const counts = { ...emptyCounts(), ...(await readCounts(env)) };
    for (const a of areas) counts[a]++;
    await env.MIITOBOW_BOARD.put("aikaigi:counts", JSON.stringify(counts));
  } catch (e) { return json({ error: "save_failed" }, 500); }
  // 2) スプレッドシート 3) LINE通知（失敗しても受付は成功のまま。状態だけ残す）
  rec.sheet = await appendToSheet(env, rec);
  rec.notify = await notifyLine(env, rec);
  rec.board = await notifyBoard(env, rec);
  try { await env.MIITOBOW_BOARD.put("aikaigi:r:" + rec.id, JSON.stringify(rec), { expirationTtl: RETENTION_TTL }); } catch (e) { /* 保存済み */ }
  return json({ ok: true, id: rec.id });
}

async function readCounts(env) {
  try { return JSON.parse((await env.MIITOBOW_BOARD.get("aikaigi:counts")) || "{}"); } catch (e) { return {}; }
}
function emptyCounts() { return Object.fromEntries(AREAS.map((a) => [a, 0])); }
async function recount(env) {   // 受付データから人数を数え直す（管理操作のときだけ。list()は使わない）
  let idx = [];
  try { idx = JSON.parse((await env.MIITOBOW_BOARD.get("aikaigi:index")) || "[]"); } catch (e) { idx = []; }
  const c = emptyCounts();
  for (const id of idx) {
    const raw = await env.MIITOBOW_BOARD.get("aikaigi:r:" + id);
    if (!raw) continue;
    const r = JSON.parse(raw);
    if (r.status === "cancelled") continue;
    for (const a of r.areas || []) if (a in c) c[a]++;
  }
  await env.MIITOBOW_BOARD.put("aikaigi:counts", JSON.stringify(c));
  return c;
}

// 申込みデータ専用の合言葉（2027-01-02）。環境変数 AIKAIGI_PASS があればそれだけを受け付け、掲示板のPINでは開かない。
// 未登録の間だけ従来のPINで動く（登録した時点で切り替わる）。短すぎる値は設定ミスとして誰も通さない。
const MIN_PASS = 12, PASS_FAILS = 10, PASS_LOCK = 15 * 60;
async function denyIfNotAdmin(request, env) {
  const want = String(env.AIKAIGI_PASS || "").trim();
  if (!want) return denyIfBadPin(request, env);
  if (want.length < MIN_PASS) return json({ error: "pass_misconfigured" }, 503);
  const sent = request.headers.get("X-Aikaigi-Pass") || "";
  const tried = sent || request.headers.get("X-Board-Pin") || "";
  if (!tried) return json({ error: "unauthorized" }, 401);   // 何も入れていない要求は失敗に数えない
  const key = "aikaigi:pf:" + (await sha(request.headers.get("CF-Connecting-IP") || "unknown"));
  const fails = parseInt((await env.MIITOBOW_BOARD.get(key)) || "0", 10) || 0;
  if (fails >= PASS_FAILS) return json({ error: "locked", retryAfterSeconds: PASS_LOCK }, 429);
  let got = ""; try { got = decodeURIComponent(sent).trim(); } catch (e) { got = ""; }   // ヘッダーに日本語は入らないのでURLエンコードで届く
  if (got && (await sha(got)) === (await sha(want))) {   // ハッシュ同士で比べる（比較時間から推測されないように）
    if (fails) { try { await env.MIITOBOW_BOARD.delete(key); } catch (e) { /* 回数は15分で消える */ } }
    return null;
  }
  try { await env.MIITOBOW_BOARD.put(key, String(fails + 1), { expirationTtl: PASS_LOCK }); } catch (e) { /* 数えられなくても通さない */ }
  return json({ error: "unauthorized" }, 401);
}

function csvCell(v) { const s = safeCell(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

export async function onRequestGet({ request, env }) {
  if (new URL(request.url).searchParams.get("status") === "1") {   // 公開：地域ごとの人数だけ（個人情報なし）
    const counts = { ...emptyCounts(), ...(await readCounts(env)) };
    return new Response(JSON.stringify({ cap: CAP, counts }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=60" } });
  }
  const denied = await denyIfNotAdmin(request, env);
  if (denied) return denied;
  let idx = [];
  try { idx = JSON.parse((await env.MIITOBOW_BOARD.get("aikaigi:index")) || "[]"); } catch (e) { idx = []; }
  const items = [];
  for (const id of idx) {
    const raw = await env.MIITOBOW_BOARD.get("aikaigi:r:" + id);
    if (raw) items.push(JSON.parse(raw));
  }
  items.sort((a, b) => (a.at < b.at ? 1 : -1));
  if (new URL(request.url).searchParams.get("format") === "csv") {
    const head = ["受付日時", "受付ID", "希望の地域", "来やすい駅や市", "曜日・時間帯", "困りごとのジャンル", "AIの経験", "呼び名", "連絡先", "困りごと", "状態"];
    const rows = items.map((r) => [r.at, r.id, r.areas.join("・"), r.station, r.times.join("・"), (r.genres || []).join("・"), r.exp, r.nick, r.contact, r.memo, r.status].map(csvCell).join(","));
    return new Response("\ufeff" + [head.join(","), ...rows].join("\r\n"), { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store" } });
  }
  return json({ count: items.length, items });
}

export async function onRequestPatch({ request, env }) {   // 運営用：{id, status} で状態を変える（キャンセル＝人数から外れる）
  const denied = await denyIfNotAdmin(request, env);
  if (denied) return denied;
  let b; try { b = await request.json(); } catch (e) { return json({ error: "invalid_body" }, 400); }
  if (!b || !/^A-\d{8}-[0-9a-f]{6}$/.test(String(b.id || "")) || !STATUSES.includes(b.status)) return json({ error: "invalid" }, 400);
  const raw = await env.MIITOBOW_BOARD.get("aikaigi:r:" + b.id);
  if (!raw) return json({ error: "not_found" }, 404);
  const rec = JSON.parse(raw); rec.status = b.status;
  await env.MIITOBOW_BOARD.put("aikaigi:r:" + b.id, JSON.stringify(rec), { expirationTtl: RETENTION_TTL });
  const counts = await recount(env);
  return json({ ok: true, id: b.id, status: rec.status, counts });
}
