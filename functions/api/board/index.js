// GET  /api/board   -> 投稿一覧（新しい順・画像本体は含まない。各画像は/api/board/image/<id>で個別取得）
// POST /api/board   -> 投稿を追加（text/imagesのどちらか、または両方。1投稿で複数枚OK）
// どちらも X-Board-Pin ヘッダーがCloudflareの環境変数(BOARD_PIN)と一致しないと401。
//
// ⚠️ post:キーの一覧はKVのlist()を毎回叩かず、_lib.jsの索引キー(board:index)で管理する
// （2026-09-10、list()の1日1,000回無料枠を掲示板だけで超過した事故の恒久対策）。

import { loadIndex, saveIndex, loadCache, rebuildCache, denyIfBadPin, CACHE_KEY } from "./_lib.js";

// バグ等による無限投稿・容量肥大を防ぐための上限（KV無料枠：保存1GB・書き込み1日1000件に対し、
// 十分すぎるほど余裕を持たせた値。個人用メモとして通常使う分には絶対に到達しない）。
const MAX_POSTS = 500;
// note記事の全文コピペ（数千字）にも余裕を持たせつつ、事故で巨大なテキストが
// 入らないよう上限を設定（KVは1件25MBまで可能だが、そこまでは要らない）。
const MAX_TEXT_LENGTH = 20000;
const MAX_TITLE_LENGTH = 200;
const MAX_URL_LENGTH = 2000;
// 任意のURL。http/https以外（javascript:など）は受け付けない。空なら「なし」
function cleanUrl(v) {
  if (typeof v !== "string") return "";
  const s = v.trim();
  if (!s) return "";
  if (s.length > MAX_URL_LENGTH || !/^https?:\/\/[^\s]+$/i.test(s)) return null;
  return s;
}
// 画像は元画質のままdata URLとして受け取る（リサイズ・圧縮なし）。1枚ずつ個別のKVキーに
// 保存するので、投稿本体（テキスト+画像ID一覧）のJSONが25MB上限に触れる心配はない。
const MAX_IMAGE_DATA_LENGTH = 21 * 1024 * 1024;
// 画像は「直近N枚」だけ残し、それより古い画像は自動で消してテキストだけ残す
// （元画質のまま複数枚貼れるようにする代わりに、容量が際限なく増えないようにする安全弁）。
const MAX_IMAGES = 20;
// 動画は画像よりファイルサイズが大きく容量を圧迫しやすいため、保持件数は少なめ（直近5件）にする。
// 1件あたりの上限はKVの1件25MBハード上限に対して安全マージンを取り、実体（デコード後）で
// 24MBまで許容する（2026-09-11・当初15MB前後にしていたが実運用で不足が判明し引き上げ）。
// base64は元データの約4/3に膨らむため、文字列長の上限はその分大きく取る。
const MAX_VIDEO_DATA_LENGTH = 32 * 1024 * 1024;
const MAX_VIDEOS = 5;


function base64ToBytes(dataUrl) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// 画像は「直近20枚」だけ残す。旧形式（投稿に直接埋め込まれたdata URLの`image`フィールド）は
// 対象外（過去の投稿を壊さないよう触らない）。新形式の`images`（画像ID配列）だけを対象に、
// 新しい投稿から数えて20枚を超えた分の画像実体を削除し、投稿側の参照も外す。
// index引数＝呼び出し元が既に読み込み済みの索引（新しい順）。画像付きエントリ(hasImages)だけを
// 対象に、そのkeyからpost本体をgetする（list()は使わない）。
async function trimOldImages(env, index) {
  const candidates = index.filter((e) => e.hasImages);
  const items = [];
  for (const entry of candidates) {
    const raw = await env.MIITOBOW_BOARD.get(entry.key);
    if (!raw) continue;
    let post;
    try {
      post = JSON.parse(raw);
    } catch (e) {
      continue;
    }
    if (Array.isArray(post.images) && post.images.length) items.push({ key: entry.key, post, entry });
  }
  items.sort((a, b) => b.post.createdAt - a.post.createdAt);

  let kept = 0;
  const toDelete = [];
  let indexChanged = false;
  for (const item of items) {
    const imgs = item.post.images;
    if (kept >= MAX_IMAGES) {
      toDelete.push(...imgs);
      item.post.images = [];
      await env.MIITOBOW_BOARD.put(item.key, JSON.stringify(item.post));
      // 画像を全て間引いたので索引のhasImagesも倒しておく（放置すると次回以降の
      // trimOldImagesが毎回この投稿を無駄にgetし続ける＝読み取り回数の緩やかな増加を招く）。
      item.entry.hasImages = false;
      indexChanged = true;
    } else if (kept + imgs.length <= MAX_IMAGES) {
      kept += imgs.length;
    } else {
      const keepCount = MAX_IMAGES - kept;
      toDelete.push(...imgs.slice(keepCount));
      item.post.images = imgs.slice(0, keepCount);
      await env.MIITOBOW_BOARD.put(item.key, JSON.stringify(item.post));
      kept = MAX_IMAGES;
    }
  }
  for (const id of toDelete) {
    await env.MIITOBOW_BOARD.delete(`img:${id}`);
  }
  if (indexChanged) {
    await saveIndex(env, index);
  }
}

// 動画は「直近MAX_VIDEOS件」だけ残す。trimOldImagesと同じ考え方だが、動画は1投稿につき1本
// （images配列と違い複数本は想定しない）なので、間引き判定は投稿単位でよい。
async function trimOldVideos(env, index) {
  const candidates = index.filter((e) => e.hasVideo);
  if (candidates.length <= MAX_VIDEOS) return;
  const items = [];
  for (const entry of candidates) {
    const raw = await env.MIITOBOW_BOARD.get(entry.key);
    if (!raw) continue;
    let post;
    try {
      post = JSON.parse(raw);
    } catch (e) {
      continue;
    }
    if (post.video) items.push({ post, entry });
  }
  items.sort((a, b) => b.post.createdAt - a.post.createdAt);

  let indexChanged = false;
  for (let i = MAX_VIDEOS; i < items.length; i++) {
    const item = items[i];
    await env.MIITOBOW_BOARD.delete(`vid:${item.post.video}`);
    delete item.post.video;
    await env.MIITOBOW_BOARD.put(item.entry.key, JSON.stringify(item.post));
    item.entry.hasVideo = false;
    indexChanged = true;
  }
  if (indexChanged) {
    await saveIndex(env, index);
  }
}

// 文字列の短いハッシュ（ETag用。変わったかどうかの判定にだけ使う）
function etagOf(str) {
  let h1 = 0x811c9dc5, h2 = 5381;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c; h1 = Math.imul(h1, 0x01000193);
    h2 = (Math.imul(h2, 33) + c) | 0;
  }
  return '"' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + "-" + str.length.toString(36) + '"';
}

export async function onRequestGet({ request, env }) {
  const denied = await denyIfBadPin(request, env);
  if (denied) return denied;
  // 一覧取得はキャッシュ1本のgetだけで完結させる（board.htmlの15秒間隔ポーリングと組み合わさって
  // 投稿ごとに毎回get()していた頃に読み取り回数が線形に増え続けた事故の恒久対策）。
  // 第2段階：キャッシュがあれば索引は読まない（読み取り3回→2回）。キャッシュが無い/壊れている時だけ索引から再構築する。
  let body = null;
  const raw = await env.MIITOBOW_BOARD.get(CACHE_KEY);
  if (raw !== null) {
    try {
      if (Array.isArray(JSON.parse(raw))) body = raw;
    } catch (e) {
      body = null;
    }
  }
  if (body === null) {
    const index = await loadIndex(env);
    body = JSON.stringify(await loadCache(env, index));
  }
  // 変わっていなければ中身を返さない（304）。ブラウザは自動でIf-None-Matchを付けて確かめる
  const etag = etagOf(body);
  const headers = {
    "content-type": "application/json",
    "X-Board-Api": "3",           // 2＝投稿の編集・カテゴリーを外す/消す／3＝「非表示」の投稿（hidden）に対応していることを画面へ知らせる
    "ETag": etag,
    "Cache-Control": "private, no-cache",
    "Vary": "X-Board-Pin",
  };
  if (request.headers.get("If-None-Match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { headers });
}

export async function onRequestPost({ request, env }) {
  const denied = await denyIfBadPin(request, env);
  if (denied) return denied;
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ error: "invalid_body" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const rawImages = Array.isArray(body.images) ? body.images : [];
  const rawVideo = typeof body.video === "string" ? body.video : "";
  if (title.length > MAX_TITLE_LENGTH) {
    return new Response(
      JSON.stringify({ error: "invalid_title", message: `題名は${MAX_TITLE_LENGTH}文字までです（${title.length}文字）` }),
      { status: 400, headers: { "content-type": "application/json" } }
    );
  }
  const url = cleanUrl(body.url);
  if (url === null) {
    return new Response(
      JSON.stringify({ error: "invalid_url", message: "URLは http:// か https:// で始まる形で入れてください" }),
      { status: 400, headers: { "content-type": "application/json" } }
    );
  }
  const rawCategories = Array.isArray(body.categories)
    ? body.categories.filter((c) => typeof c === "string" && c.length && c.length <= 64).slice(0, 20)
    : [];

  for (const img of rawImages) {
    if (typeof img !== "string" || !/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(img)) {
      return new Response(
        JSON.stringify({ error: "invalid_image", message: "画像の形式が正しくありません" }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }
    if (img.length > MAX_IMAGE_DATA_LENGTH) {
      return new Response(
        JSON.stringify({ error: "invalid_image", message: "画像サイズが大きすぎます。別の画像を試してください" }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }
  }
  if (rawImages.length > MAX_IMAGES) {
    return new Response(
      JSON.stringify({ error: "invalid_image", message: `1回に選べる画像は${MAX_IMAGES}枚までです` }),
      { status: 400, headers: { "content-type": "application/json" } }
    );
  }
  if (rawVideo) {
    if (!/^data:video\/[a-zA-Z0-9.+-]+;base64,/.test(rawVideo)) {
      return new Response(
        JSON.stringify({ error: "invalid_video", message: "動画の形式が正しくありません" }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }
    if (rawVideo.length > MAX_VIDEO_DATA_LENGTH) {
      return new Response(
        JSON.stringify({ error: "invalid_video", message: "動画サイズが大きすぎます。別の動画を試してください" }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }
  }
  if ((!text && !rawImages.length && !rawVideo && !title && !url) || text.length > MAX_TEXT_LENGTH) {
    return new Response(
      JSON.stringify({ error: "invalid_text", message: `1件あたり${MAX_TEXT_LENGTH}文字までです（${text.length}文字）` }),
      { status: 400, headers: { "content-type": "application/json" } }
    );
  }
  // 現在の件数がMAX_POSTS以上なら新規投稿を拒否（索引の長さを見るだけ＝list()不要）
  const index = await loadIndex(env);
  if (index.length >= MAX_POSTS) {
    return new Response(
      JSON.stringify({ error: "limit_reached", message: `投稿数が上限(${MAX_POSTS}件)に達しています。古い投稿を削除してください。` }),
      { status: 507, headers: { "content-type": "application/json" } }
    );
  }

  // 「続き」＝親の投稿にひも付ける（parentId）。親が存在しなければ拒否。親自身が続きなら、その親（大元）にひも付ける（1段だけ）
  let parentId = null;
  let parentCats = [];   // 続きは親のカテゴリーを引き継ぐ（絞り込み中でも続きが一覧に並ぶように）
  if (typeof body.parentId === "string" && body.parentId.trim()) {
    const pe = index.find((e) => e.id === body.parentId.trim());
    let parent = null;
    if (pe) {
      const praw = await env.MIITOBOW_BOARD.get(pe.key);
      if (praw) { try { parent = JSON.parse(praw); } catch (e) { parent = null; } }
    }
    if (!parent) {
      return new Response(
        JSON.stringify({ error: "invalid_parent", message: "続きの元の投稿が見つかりません（削除された可能性があります）" }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }
    if (Array.isArray(parent.categories)) {
      parentCats = parent.categories.filter((c) => typeof c === "string" && c !== "image" && c !== "video");
    }
    parentId = parent.parentId && index.some((e) => e.id === parent.parentId) ? parent.parentId : parent.id;
  }

  const imageIds = [];
  for (const dataUrl of rawImages) {
    const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,/.exec(dataUrl);
    const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
    const bytes = base64ToBytes(dataUrl);
    const imgId = crypto.randomUUID();
    await env.MIITOBOW_BOARD.put(`img:${imgId}`, bytes, { metadata: { mime } });
    imageIds.push(imgId);
  }

  let videoId = null;
  if (rawVideo) {
    const mimeMatch = /^data:(video\/[a-zA-Z0-9.+-]+);base64,/.exec(rawVideo);
    const mime = mimeMatch ? mimeMatch[1] : "video/mp4";
    const bytes = base64ToBytes(rawVideo);
    videoId = crypto.randomUUID();
    await env.MIITOBOW_BOARD.put(`vid:${videoId}`, bytes, { metadata: { mime } });
  }

  // 画像を貼った投稿には「画像」カテゴリー(id: image)、動画を貼った投稿には「動画」カテゴリー
  // (id: video)を自動付与する（クライアント側でも自動選択するが、念のためサーバー側でも保証する）。
  // 続きでも、画面が categories を送ってきた時はそれを正とする（ユーザーが引き継ぎを外せるように）。
  // 送ってこない古い画面の時だけ、これまでどおり親のカテゴリーを引き継ぐ。
  const clientSentCats = Array.isArray(body.categories);
  const categories = Array.from(new Set(clientSentCats ? rawCategories : rawCategories.concat(parentCats))).slice(0, 20);
  if (imageIds.length && !categories.includes("image")) {
    categories.push("image");
  }
  if (videoId && !categories.includes("video")) {
    categories.push("video");
  }

  const createdAt = Date.now();
  const id = crypto.randomUUID();
  const post = { id, text, createdAt };
  if (title) post.title = title;
  if (url) post.url = url;
  if (parentId) post.parentId = parentId;
  if (imageIds.length) post.images = imageIds;
  if (videoId) post.video = videoId;
  if (categories.length) post.categories = categories;
  const key = `post:${createdAt}:${id}`;
  await env.MIITOBOW_BOARD.put(key, JSON.stringify(post));

  const newIndex = [{ id, key, createdAt, hasImages: imageIds.length > 0, hasVideo: !!videoId }, ...index];
  await saveIndex(env, newIndex);
  if (imageIds.length) {
    await trimOldImages(env, newIndex);
  }
  if (videoId) {
    await trimOldVideos(env, newIndex);
  }
  await rebuildCache(env, newIndex);
  return new Response(JSON.stringify(post), {
    status: 201,
    headers: { "content-type": "application/json" },
  });
}
