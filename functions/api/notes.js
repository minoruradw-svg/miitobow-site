// 共有ノート（PC秘書・Mac秘書2・スマホで、進捗や決定を書き込み／読み出すための小さな記録帳）
//   GET    /api/notes              → { notes: [...] }（新しい順）
//   POST   /api/notes              → { from, project, text } を先頭に追加
//   DELETE /api/notes?id=<id>      → 1件削除
// すべて X-Board-Pin 必須（掲示板と同じPIN・同じ総当たり対策）。文章だけを扱い、画像やファイルは載せない。
// 保存先：KV(MIITOBOW_BOARD) のキー "notes:all" 1本（件数上限あり。書き込みは人の操作起点で低頻度）。

import { denyIfBadPin } from "./board/_lib.js";

const KEY = "notes:all";
const MAX_NOTES = 400;
const MAX_TEXT = 4000;
const MAX_PROJECT = 40;
const FROMS = ["pc", "mac", "phone", "other"];

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function load(env) {
  const raw = await env.MIITOBOW_BOARD.get(KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

export async function onRequestGet({ request, env }) {
  const denied = await denyIfBadPin(request, env);
  if (denied) return denied;
  return json({ notes: await load(env) });
}

export async function onRequestPost({ request, env }) {
  const denied = await denyIfBadPin(request, env);
  if (denied) return denied;
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: "invalid_json" }, 400);
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const project = typeof body.project === "string" ? body.project.trim().slice(0, MAX_PROJECT) : "";
  const from = FROMS.includes(body.from) ? body.from : "other";
  if (!text) return json({ error: "empty_text" }, 400);
  if (text.length > MAX_TEXT) return json({ error: "text_too_long", max: MAX_TEXT }, 400);
  const note = { id: crypto.randomUUID(), ts: Date.now(), from, project, text };
  const notes = await load(env);
  notes.unshift(note);
  await env.MIITOBOW_BOARD.put(KEY, JSON.stringify(notes.slice(0, MAX_NOTES)));
  return json({ ok: true, note }, 201);
}

export async function onRequestDelete({ request, env }) {
  const denied = await denyIfBadPin(request, env);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!id) return json({ error: "missing_id" }, 400);
  const notes = await load(env);
  const rest = notes.filter((n) => n.id !== id);
  if (rest.length === notes.length) return json({ error: "not_found" }, 404);
  await env.MIITOBOW_BOARD.put(KEY, JSON.stringify(rest));
  return new Response(null, { status: 204 });
}
