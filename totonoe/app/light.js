/* 窓の明かり（DOMに依存しない）。色の加工が終わった画像の上に、窓の形の光と影を入れる（無地の壁だけ、または写真全体）。
   位置と大きさは画像の大きさに対する割合なので、確認用と書き出しで同じ見た目になる。 */
(function (root) {
  'use strict';

  /* 形は「横の区間 × 縦の区間」。単位は光の大きさ。slant は上辺の傾き、turn は形がもともと持つ角度(度) */
  var SHAPES = {
    window: { xs: [[-0.62, 0.10], [0.26, 0.72]], ys: [[-0.52, 0.52]], slant: 0.16, turn: 0 },
    grid: { xs: [[-0.46, -0.04], [0.04, 0.46]], ys: [[-0.62, -0.23], [-0.16, 0.23], [0.30, 0.69]], slant: 0.16, turn: 0 },
    bands: { xs: [[-0.75, 0.75]], ys: [[-0.52, -0.36], [-0.22, -0.06], [0.08, 0.24], [0.38, 0.54]], slant: 0, turn: -32 }
  };
  var SIZE = 0.80;                 // 大きさ100%のとき、画像の √(幅×高さ) の何倍を1単位にするか
  var BLUR = [0.004, 0.075];       // ぼかしの幅の下限と上限（√(幅×高さ) に対する割合）
  var GAIN_EV = 2.2;               // 光の中を何段明るくするか（強さ100%）
  var SHADE = 0.45;                // 光の外をどれだけ暗くするか
  var TINT = [1.0, 0.82, 0.58];    // 光の色（リニア）
  var FLOOR = 0.018;               // 真っ黒に近い壁にも、わずかに光が乗るように足す量
  var KNEE = 0.55, CEIL = 0.90;    // 白とびを防ぐ丸め（リニア）
  var WARM_MIX = 0.60;             // 光の中は、青みを抜いてから暖かい色をのせる
  var STEPS = 128, RANGE = 2048, SPAN = 4;  // 計算を速くするための表の細かさと範囲

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function smoothstep(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function toLinear(v) { return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function toSrgb(v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; }

  /* 区間の中なら1、縁は ±b の幅でなめらかに0へ。座標 -SPAN..SPAN を表にする */
  function profile(intervals, b) {
    var t = new Float32Array(RANGE);
    for (var i = 0; i < RANGE; i++) {
      var p = i / (RANGE - 1) * 2 * SPAN - SPAN, sum = 0;
      for (var k = 0; k < intervals.length; k++) {
        sum += smoothstep(intervals[k][0] - b, intervals[k][0] + b, p) *
          (1 - smoothstep(intervals[k][1] - b, intervals[k][1] + b, p));
      }
      t[i] = Math.min(1, sum);
    }
    return t;
  }

  /* 光の入り方(0..STEPS)と元の値(0..255)から、出力を引く表 */
  function tones(strength) {
    var gain = Math.pow(2, GAIN_EV * strength), shade = 1 - SHADE * strength;
    return [0, 1, 2].map(function (ch) {
      var t = new Uint8ClampedArray((STEPS + 1) * 256);
      var tint = 1 + (TINT[ch] - 1) * strength;
      for (var m = 0; m <= STEPS; m++) {
        var a = m / STEPS;
        for (var v = 0; v < 256; v++) {
          var lin = toLinear(v / 255);
          var lit = lin * gain * tint + FLOOR * strength * TINT[ch];
          var out = lin * shade + (lit - lin * shade) * a;
          if (out > KNEE) out = KNEE + (CEIL - KNEE) * (1 - Math.exp(-(out - KNEE) / (CEIL - KNEE)));
          t[m * 256 + v] = toSrgb(out) * 255;
        }
      }
      return t;
    });
  }

  var cacheKey = '', cache = null;
  function tables(light, shape) {
    var key = [light.shape, light.strength, light.size, light.blur].join();
    if (key !== cacheKey) {
      // ぼかしは画面上の幅で決める（大きさを変えても縁の柔らかさは変わらない）
      var b = (BLUR[0] + (BLUR[1] - BLUR[0]) * light.blur) / (SIZE * light.size);
      cache = { x: profile(shape.xs, b), y: profile(shape.ys, b), tone: tones(light.strength) };
      cacheKey = key;
    }
    return cache;
  }

  /* ---- ここから「壁だけ」に当てる方式 ----
     1) 無地の壁を探して範囲を作る（findWall） 2) 壁の明るさと色を測る（wallTone） 3) その壁にだけ光を入れる */
  var SMALL = 256;                    // 壁を探す時の長辺
  var LEVELS = 48, LEVEL_MIN = 0.03, LEVEL_MAX = 0.6;
  var T_LIT = 0.50;                   // 光が当たった壁の明るさ（リニア）
  var RATIO = 12;                     // 光と影の明るさの比
  var DETAIL = 0.6;                   // 壁の細かい濃淡を残す量（暗い壁のざらつきを抑える）
  var FG_SHADE = 0.6;                 // 手前の物を、壁の影よりどれだけ弱く暗くするか
  var NEUTRAL = 0.85;                 // 光の中で青みを抜く量
  var WALL_KNEE = 0.55, WALL_CEIL = 0.92;
  var MIN_WALL = 0.004;               // これより暗い壁には入れない
  var GATE = { start: 0.12, steps: 15, sigma: 4, area: 0.05, tapArea: 0.03 };

  function lum(r, g, b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
  var LIN = new Float32Array(256);
  for (var li = 0; li < 256; li++) LIN[li] = toLinear(li / 255);

  function shrink(data, w, h) {
    var k = Math.min(1, SMALL / Math.max(w, h));
    var sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
    var out = new Float32Array(sw * sh * 3), count = new Float32Array(sw * sh);
    for (var y = 0; y < h; y++) {
      var sy = Math.min(sh - 1, (y + 0.5) * sh / h | 0);
      for (var x = 0; x < w; x++) {
        var j = sy * sw + Math.min(sw - 1, (x + 0.5) * sw / w | 0), p = (y * w + x) * 4;
        out[j * 3] += data[p]; out[j * 3 + 1] += data[p + 1]; out[j * 3 + 2] += data[p + 2];
        count[j]++;
      }
    }
    for (var i = 0; i < sw * sh; i++) for (var c = 0; c < 3; c++) out[i * 3 + c] /= count[i] || 1;
    return { a: out, w: sw, h: sh };
  }

  function gauss(src, w, h, sigma) {
    var r = Math.ceil(sigma * 3), kernel = [], sum = 0, i;
    for (i = -r; i <= r; i++) { var v = Math.exp(-i * i / (2 * sigma * sigma)); kernel.push(v); sum += v; }
    var tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    function pass(from, to, dx, dy) {
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
        var t = 0;
        for (var k = -r; k <= r; k++) t += kernel[k + r] * from[clamp(y + k * dy, 0, h - 1) * w + clamp(x + k * dx, 0, w - 1)];
        to[y * w + x] = t / sum;
      }
    }
    pass(src, tmp, 1, 0);
    pass(tmp, out, 0, 1);
    return out;
  }

  function channel(a, c, n) { var o = new Float32Array(n); for (var i = 0; i < n; i++) o[i] = a[i * 3 + c]; return o; }
  function median(list) { list.sort(function (p, q) { return p - q; }); return list.length ? list[list.length >> 1] : 0; }

  function smallBlurred(data, w, h) {
    var s = shrink(data, w, h), n = s.w * s.h;
    for (var c = 0; c < 3; c++) {
      var g = gauss(channel(s.a, c, n), s.w, s.h, 1);
      for (var i = 0; i < n; i++) s.a[i * 3 + c] = g[i];
    }
    return s;
  }

  /* 明るさに応じて差を割るための分母（暗い写真でも明るい写真でも同じ物差しになる） */
  function denominators(s) {
    var d = new Float32Array(s.w * s.h);
    for (var i = 0; i < d.length; i++) d[i] = 0.12 * (s.a[i * 3] + s.a[i * 3 + 1] + s.a[i * 3 + 2]) / 3 + 5;
    return d;
  }
  function step(a, i, j) {
    return Math.max(Math.abs(a[i * 3] - a[j * 3]), Math.abs(a[i * 3 + 1] - a[j * 3 + 1]), Math.abs(a[i * 3 + 2] - a[j * 3 + 2]));
  }

  /* 指定がない時：いちばんなめらかで広い所（机より壁を選ぶよう、上を少し優先） */
  function autoSeed(s, den) {
    var w = s.w, h = s.h, R = 10, x, y;
    var sum = new Float64Array((w + 1) * (h + 1));
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var i = y * w + x;
      var g = (step(s.a, i, y < h - 1 ? i + w : i) + step(s.a, i, x < w - 1 ? i + 1 : i)) / den[i];
      sum[(y + 1) * (w + 1) + x + 1] = g + sum[y * (w + 1) + x + 1] + sum[(y + 1) * (w + 1) + x] - sum[y * (w + 1) + x];
    }
    var best = Infinity, bx = 0.5, by = 0.4;
    for (y = R; y < h - R; y++) for (x = R; x < w - R; x++) {
      var t = sum[(y + R) * (w + 1) + x + R] - sum[(y - R) * (w + 1) + x + R] - sum[(y + R) * (w + 1) + x - R] + sum[(y - R) * (w + 1) + x - R];
      var score = t * (1 + 0.6 * y / (h - 1));
      if (score < best) { best = score; bx = (x + 0.5) / w; by = (y + 0.5) / h; }
    }
    return { x: bx, y: by };
  }

  /* 起点から各画素へ行く道のうち「いちばん大きい段差」が最小になる道の、その段差 */
  function bottleneck(s, den, start) {
    var w = s.w, h = s.h, n = w * h;
    var best = new Float64Array(n).fill(Infinity), keys = [0], ids = [start];
    best[start] = 0;
    function push(k, id) {
      var i = keys.length;
      while (i > 0) {
        var up = (i - 1) >> 1;
        if (keys[up] <= k) break;
        keys[i] = keys[up]; ids[i] = ids[up]; i = up;
      }
      keys[i] = k; ids[i] = id;
    }
    function pop() {
      var top = [keys[0], ids[0]], k = keys.pop(), id = ids.pop(), len = keys.length, i = 0;
      if (len) {
        for (;;) {
          var c = i * 2 + 1;
          if (c >= len) break;
          if (c + 1 < len && keys[c + 1] < keys[c]) c++;
          if (keys[c] >= k) break;
          keys[i] = keys[c]; ids[i] = ids[c]; i = c;
        }
        keys[i] = k; ids[i] = id;
      }
      return top;
    }
    function visit(d, i, j) {
      var v = Math.max(d, step(s.a, i, j) * 2 / (den[i] + den[j]));
      if (v < best[j]) { best[j] = v; push(v, j); }
    }
    while (keys.length) {
      var item = pop(), d = item[0], i = item[1];
      if (d > best[i]) continue;
      var x = i % w;
      if (x > 0) visit(d, i, i - 1);
      if (x < w - 1) visit(d, i, i + 1);
      if (i >= w) visit(d, i, i - w);
      if (i < n - w) visit(d, i, i + w);
    }
    return best;
  }

  /* 起点の色から離れすぎた所は入れない（色みは厳しく、明るさはゆるく） */
  function colorLimit(s, sx, sy) {
    var c = [0, 0, 0], count = 0, x, y, k;
    for (y = Math.max(0, sy - 2); y <= Math.min(s.h - 1, sy + 2); y++) {
      for (x = Math.max(0, sx - 2); x <= Math.min(s.w - 1, sx + 2); x++) {
        for (k = 0; k < 3; k++) c[k] += s.a[(y * s.w + x) * 3 + k];
        count++;
      }
    }
    for (k = 0; k < 3; k++) c[k] /= count;
    var Y0 = (c[0] + c[1] + c[2]) / 3, lim = new Float32Array(s.w * s.h);
    for (var i = 0; i < lim.length; i++) {
      var Y = (s.a[i * 3] + s.a[i * 3 + 1] + s.a[i * 3 + 2]) / 3, hue = 0;
      for (k = 0; k < 3; k++) hue = Math.max(hue, Math.abs(s.a[i * 3 + k] / (Y + 4) - c[k] / (Y0 + 4)));
      var stops = Math.abs(Math.log2((Y + 4) / (Y0 + 4)));
      lim[i] = (1 - smoothstep(0.10, 0.22, hue)) * (1 - smoothstep(1.2, 2.0, stops));
    }
    return lim;
  }

  /* しきい値を上げていき、広さが長く止まる所（＝壁の端で止まっている所）を選ぶ */
  function plateau(B, lim) {
    var levels = [], area = [], i, j, k;
    for (i = 0; i < LEVELS; i++) {
      levels.push(LEVEL_MIN * Math.pow(LEVEL_MAX / LEVEL_MIN, i / (LEVELS - 1)));
      var count = 0;
      for (k = 0; k < B.length; k++) if (B[k] <= levels[i] && lim[k] > 0.5) count++;
      area.push(count / B.length);
    }
    var best = null;
    i = 0;
    while (i < LEVELS) {
      if (area[i] < 0.03) { i++; continue; }
      j = i;
      while (j + 1 < LEVELS && area[j + 1] <= area[i] * 1.12 + 0.002) j++;
      var score = (j - i) * Math.sqrt(area[i]);
      if (!best || score > best.score) best = { score: score, start: levels[i], steps: j - i, t: levels[i + ((j - i) / 3 | 0)] };
      i = j > i ? j + 1 : i + 1;
    }
    return best;
  }

  /* 小さい画像上の値を、割合の位置(u,v)でなめらかに読む */
  function sample(map, w, h, u, v, c, n) {
    var x = clamp(u * w - 0.5, 0, w - 1), y = clamp(v * h - 0.5, 0, h - 1);
    var x0 = x | 0, y0 = y | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    var tx = x - x0, ty = y - y0;
    var a = map[(y0 * w + x0) * n + c], b = map[(y0 * w + x1) * n + c];
    var d = map[(y1 * w + x0) * n + c], e = map[(y1 * w + x1) * n + c];
    return a + (b - a) * tx + (d + (e - d) * tx - a - (b - a) * tx) * ty;
  }

  /* 範囲の中だけで平均した「その場所の壁の色」。範囲の外へは近くの壁の色を延ばす */
  function wallColors(s, m) {
    var n = s.w * s.h, weight = gauss(m, s.w, s.h, 5), out = new Float32Array(n * 3), total = 0, i, c;
    for (i = 0; i < n; i++) total += m[i];
    for (c = 0; c < 3; c++) {
      var part = new Float32Array(n), mean = 0;
      for (i = 0; i < n; i++) { part[i] = s.a[i * 3 + c] * m[i]; mean += part[i]; }
      mean /= total + 1e-6;
      var blurred = gauss(part, s.w, s.h, 5);
      for (i = 0; i < n; i++) {
        var t = Math.min(1, (weight[i] + 1e-4) / 0.05);
        out[i * 3 + c] = blurred[i] / (weight[i] + 1e-4) * t + mean * (1 - t);
      }
    }
    return out;
  }

  function box3(src, w, h, n, c) {
    var tmp = new Float32Array(w * h), out = new Float32Array(w * h), x, y;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var row = y * w;
      tmp[row + x] = (src[(row + Math.max(0, x - 1)) * n + c] + src[(row + x) * n + c] + src[(row + Math.min(w - 1, x + 1)) * n + c]) / 3;
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      out[y * w + x] = (tmp[Math.max(0, y - 1) * w + x] + tmp[y * w + x] + tmp[Math.min(h - 1, y + 1) * w + x]) / 3;
    }
    return out;
  }

  /* 小さい画像で作った範囲を、元の大きさで画素ごとに仕上げる（物の輪郭を抜く） */
  function refine(data, w, h, s, m) {
    var n = s.w * s.h, colors = wallColors(s, m), grown = new Float32Array(n), x, y, i;
    for (y = 0; y < s.h; y++) for (x = 0; x < s.w; x++) {
      var top = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        top = Math.max(top, m[clamp(y + dy, 0, s.h - 1) * s.w + clamp(x + dx, 0, s.w - 1)]);
      }
      grown[y * s.w + x] = top;
    }
    grown = gauss(grown, s.w, s.h, 0.7);

    var total = w * h, diff = new Float32Array(total), core = [];
    for (var c = 0; c < 3; c++) {
      var smooth3 = box3(data, w, h, 4, c);
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        i = y * w + x;
        var d = Math.abs(smooth3[i] - sample(colors, s.w, s.h, (x + 0.5) / w, (y + 0.5) / h, c, 3));
        if (d > diff[i]) diff[i] = d;
      }
    }
    for (i = 0; i < total; i += 7) {
      if (sample(m, s.w, s.h, (i % w + 0.5) / w, ((i / w | 0) + 0.5) / h, 0, 1) > 0.8) core.push(diff[i]);
    }
    var sigma = core.length > 20 ? 1.48 * median(core) : 3;
    var t0 = Math.max(3.5 * sigma, 5), raw = new Float32Array(total);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      var inside = sample(grown, s.w, s.h, (x + 0.5) / w, (y + 0.5) / h, 0, 1);
      raw[i] = Math.min(1, inside * 1.15) * (1 - smoothstep(t0, 2 * t0, diff[i]));
    }
    var soft = box3(raw, w, h, 1, 0), alpha = new Uint8Array(total);
    for (i = 0; i < total; i++) alpha[i] = soft[i] * 255 + 0.5;
    return { alpha: alpha, colors: colors, sigma: sigma };
  }

  /* 壁を探す。data は初期設定で色を加工した画像。seed は指で押した位置（なければ自動）。
     spread は広がり(-1..1)。
     返り値 { status: 'ok' | 'weak'(押して指定した時だけ使う) | 'dark' | 'none', wall } */
  function findWall(data, w, h, seed, spread) {
    var s = smallBlurred(data, w, h), den = denominators(s);
    var at = seed || autoSeed(s, den);
    var sx = clamp(at.x * s.w | 0, 0, s.w - 1), sy = clamp(at.y * s.h | 0, 0, s.h - 1);
    var B = bottleneck(s, den, sy * s.w + sx), lim = colorLimit(s, sx, sy);
    var flat = plateau(B, lim);
    if (!flat) return { status: 'none', wall: null };
    var t = flat.t * Math.pow(2, 1.2 * (spread || 0));
    var m = new Float32Array(s.w * s.h), area = 0, i;
    for (i = 0; i < m.length; i++) {
      m[i] = (1 - smoothstep(t * 0.9, t * 1.15, B[i])) * lim[i];
      if (m[i] > 0.5) area++;
    }
    area /= m.length;
    var fine = refine(data, w, h, s, m);
    var wall = { alpha: fine.alpha, aw: w, ah: h, colors: fine.colors, sw: s.w, sh: s.h };
    var bright = [];
    for (i = 0; i < m.length; i++) {
      if (sample(fine.alpha, w, h, (i % s.w + 0.5) / s.w, ((i / s.w | 0) + 0.5) / s.h, 0, 1) > 178) {
        bright.push(lum(toLinear(fine.colors[i * 3] / 255), toLinear(fine.colors[i * 3 + 1] / 255), toLinear(fine.colors[i * 3 + 2] / 255)));
      }
    }
    if (area < GATE.tapArea || bright.length <= 50) return { status: 'none', wall: null };
    if (median(bright) < MIN_WALL) return { status: 'dark', wall: null };
    var good = flat.start <= GATE.start && flat.steps >= GATE.steps && fine.sigma <= GATE.sigma && area >= GATE.area;
    return { status: good ? 'ok' : 'weak', wall: wall };
  }

  /* いまの色で加工した画像から、壁の明るさと色を測る（色の設定を変えるたびに作り直す） */
  function wallTone(wall, data, w, h) {
    var s = smallBlurred(data, w, h), n = s.w * s.h, i, c;
    var m = new Float32Array(n);
    for (i = 0; i < n; i++) {
      m[i] = sample(wall.alpha, wall.aw, wall.ah, (i % s.w + 0.5) / s.w, ((i / s.w | 0) + 0.5) / s.h, 0, 1) / 255;
    }
    var colors = wallColors(s, m), map = new Float32Array(n * 4), bright = [], mean = [0, 0, 0], core = 0, all = [];
    for (i = 0; i < n; i++) {
      var lin = [toLinear(colors[i * 3] / 255), toLinear(colors[i * 3 + 1] / 255), toLinear(colors[i * 3 + 2] / 255)];
      var Y = lum(lin[0], lin[1], lin[2]) + 1e-5;
      for (c = 0; c < 3; c++) map[i * 4 + c] = lin[c] / Y;
      map[i * 4 + 3] = Y;
      if (m[i] > 0.7) { bright.push(Y); core++; for (c = 0; c < 3; c++) mean[c] += lin[c]; }
      all.push(lum(LIN[s.a[i * 3] + 0.5 | 0], LIN[s.a[i * 3 + 1] + 0.5 | 0], LIN[s.a[i * 3 + 2] + 0.5 | 0]));
    }
    all.sort(function (p, q) { return p - q; });
    var p90 = all[all.length * 0.9 | 0];
    for (c = 0; c < 3; c++) mean[c] = core ? mean[c] / core : 1;
    var top = Math.max(mean[0], mean[1], mean[2]), chroma = (top - Math.min(mean[0], mean[1], mean[2])) / (top + 1e-4);
    return {
      map: map, w: s.w, h: s.h,
      level: Math.max(1e-4, bright.length ? median(bright) : median(all)),
      maxGain: clamp(0.8 / Math.max(p90, 1e-3), 6, 32),
      // 暖色の壁は色を残し、青みや灰色の壁は抜いてから光の色をのせる
      neutral: mean[0] > mean[2] ? NEUTRAL * (1 - smoothstep(0.25, 0.6, chroma)) : NEUTRAL
    };
  }

  var OUT = new Uint8ClampedArray(4097), RATIOS = new Float32Array(1025);
  for (var oi = 0; oi <= 4096; oi++) {
    var o = oi / 4096;
    if (o > WALL_KNEE) o = WALL_KNEE + (WALL_CEIL - WALL_KNEE) * (1 - Math.exp(-(o - WALL_KNEE) / (WALL_CEIL - WALL_KNEE)));
    OUT[oi] = toSrgb(o) * 255;
  }
  for (var ri = 0; ri <= 1024; ri++) RATIOS[ri] = Math.pow(0.25 + 3.75 * ri / 1024, DETAIL);
  function encode(v) { return OUT[v >= 1 ? 4096 : v * 4096 + 0.5 | 0]; }

  function applyWall(data, width, height, y0, light, shape) {
    var wall = light.wall.mask, tone = light.wall.tone, s = light.strength;
    var t = tables(light, shape);
    var gain = 1 + (clamp(T_LIT / tone.level, 1, tone.maxGain) - 1) * s;
    var shadeWall = 1 + (Math.min(1, gain / RATIO) - 1) * s;
    var shadeFront = Math.pow(shadeWall, FG_SHADE);
    var tintY = lum(TINT[0], TINT[1], TINT[2]);
    var tint = [0, 1, 2].map(function (c) { return 1 + (TINT[c] / tintY - 1) * s; });
    var unit = Math.sqrt(width * height) * SIZE * light.size;
    var rad = (light.angle + shape.turn) * Math.PI / 180;
    var cos = Math.cos(rad) / unit, sin = Math.sin(rad) / unit;
    var cx = light.x * width, cy = light.y * height;
    var k = (RANGE - 1) / (2 * SPAN), mid = SPAN * k + 0.5, last = RANGE - 1;
    var rows = data.length / 4 / width, map = tone.map, mw = tone.w, mh = tone.h;
    var neutral = tone.neutral, keep = 1 - neutral;

    for (var row = 0; row < rows; row++) {
      var dy = y0 + row + 0.5 - cy, fy = (y0 + row + 0.5) / height;
      var my = clamp(fy * mh - 0.5, 0, mh - 1), my0 = my | 0, my1 = Math.min(mh - 1, my0 + 1), ty = my - my0;
      for (var x = 0; x < width; x++) {
        var dx = x + 0.5 - cx;
        var u = dx * cos + dy * sin;
        var v = dy * cos - dx * sin + u * shape.slant;
        var iu = u * k + mid | 0, iv = v * k + mid | 0;
        iu = iu < 0 ? 0 : iu > last ? last : iu;
        iv = iv < 0 ? 0 : iv > last ? last : iv;
        var fx = (x + 0.5) / width;
        var onWall = (width === wall.aw && height === wall.ah ? wall.alpha[(y0 + row) * width + x]
          : sample(wall.alpha, wall.aw, wall.ah, fx, fy, 0, 1)) / 255;
        var a = t.x[iu] * t.y[iv] * onWall;
        var shade = shadeFront + (shadeWall - shadeFront) * onWall;
        var p = (row * width + x) * 4;
        var r = LIN[data[p]], g = LIN[data[p + 1]], b = LIN[data[p + 2]];
        var rest = shade * (1 - a);
        var R = r * rest, G = g * rest, B = b * rest;
        if (a > 0) {
          var mx = fx * mw - 0.5;
          mx = mx < 0 ? 0 : mx > mw - 1 ? mw - 1 : mx;
          var mx0 = mx | 0, mx1 = mx0 < mw - 1 ? mx0 + 1 : mx0, tx = mx - mx0;
          var i00 = (my0 * mw + mx0) * 4, i10 = (my0 * mw + mx1) * 4, i01 = (my1 * mw + mx0) * 4, i11 = (my1 * mw + mx1) * 4;
          var w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
          var wr = map[i00] * w00 + map[i10] * w10 + map[i01] * w01 + map[i11] * w11;
          var wg = map[i00 + 1] * w00 + map[i10 + 1] * w10 + map[i01 + 1] * w01 + map[i11 + 1] * w11;
          var wb = map[i00 + 2] * w00 + map[i10 + 2] * w10 + map[i01 + 2] * w01 + map[i11 + 2] * w11;
          var wy = map[i00 + 3] * w00 + map[i10 + 3] * w10 + map[i01 + 3] * w01 + map[i11 + 3] * w11;
          var q = clamp((lum(r, g, b) + 1e-4) / (wy + 1e-4), 0.25, 4);
          var lit = wy * gain * RATIOS[(q - 0.25) / 3.75 * 1024 + 0.5 | 0] * a;
          R += lit * (wr * keep + neutral) * tint[0];
          G += lit * (wg * keep + neutral) * tint[1];
          B += lit * (wb * keep + neutral) * tint[2];
        }
        data[p] = encode(R); data[p + 1] = encode(G); data[p + 2] = encode(B);
      }
    }
  }

  /* data は画像の横一帯（上端が y0）。その場で書き換える。
     light = { shape: 'window'|'grid'|'bands', x, y: 中心(0..1), size, angle(度), blur(0..1), strength(0..1),
               wall: { mask: findWall の wall, tone: wallTone の結果 } なければ写真全体 } */
  function applyStrip(data, width, height, y0, light) {
    var shape = light && SHAPES[light.shape];
    if (!shape || !(light.strength > 0)) return;
    if (light.wall) { applyWall(data, width, height, y0, light, shape); return; }
    var t = tables(light, shape);
    var unit = Math.sqrt(width * height) * SIZE * light.size;
    var rad = (light.angle + shape.turn) * Math.PI / 180;
    var cos = Math.cos(rad) / unit, sin = Math.sin(rad) / unit;
    var cx = light.x * width, cy = light.y * height;
    var k = (RANGE - 1) / (2 * SPAN), mid = SPAN * k + 0.5, last = RANGE - 1;
    var red = t.tone[0], green = t.tone[1], blue = t.tone[2];
    var rows = data.length / 4 / width;

    for (var row = 0; row < rows; row++) {
      var dy = y0 + row + 0.5 - cy;
      for (var x = 0; x < width; x++) {
        var dx = x + 0.5 - cx;
        var u = dx * cos + dy * sin;
        var v = dy * cos - dx * sin + u * shape.slant;
        var iu = u * k + mid | 0, iv = v * k + mid | 0;
        iu = iu < 0 ? 0 : iu > last ? last : iu;
        iv = iv < 0 ? 0 : iv > last ? last : iv;
        var a = t.x[iu] * t.y[iv];
        var p = (row * width + x) * 4;
        var r = data[p], g = data[p + 1], b = data[p + 2];
        if (a > 0) {
          var Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, w = WARM_MIX * a;
          r = r + (Y - r) * w + 0.5 | 0;
          g = g + (Y - g) * w + 0.5 | 0;
          b = b + (Y - b) * w + 0.5 | 0;
        }
        var row256 = (a * STEPS + 0.5 | 0) * 256;
        data[p] = red[row256 + r];
        data[p + 1] = green[row256 + g];
        data[p + 2] = blue[row256 + b];
      }
    }
  }

  var api = { SHAPES: SHAPES, findWall: findWall, wallTone: wallTone, applyStrip: applyStrip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CafeLight = api;
})(this);
