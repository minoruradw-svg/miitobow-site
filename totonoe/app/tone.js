/* ととのえ喫茶の色の計算（DOMに依存しない）。
   原型 = CafeToneApp/Imaging/CafeToneLUT.swift と CafeToneProcessor.swift。 */
(function (root) {
  'use strict';

  var DEFAULTS = Object.freeze({ strength: 0.85, exposure: 0, auto: true });
  var N = 33;
  var TARGET_LUMA = 0.32;
  var EV_MIN = -1.20, EV_MAX = 0.35;
  var VIGNETTE = 0.40;

  // OKLab の色相(度)と彩度で色を見分ける
  var WARM_HUE = [18, 112], WARM_FEATHER = 14, WARM_CHROMA = [0.018, 0.070];
  // 赤紫寄りの色（爪・唇のふち・指の関節の影）は、薄くても暖色に残す。青い斑点を防ぐ
  var RED_REACH = 40, RED_FEATHER = 36, RED_CHROMA = [0.020, 0.040];
  var COOL_HUE = [118, 285], COOL_FEATHER = 18, COOL_CHROMA = [0.035, 0.100];
  var BLACK = 0.045, GAMMA = 1.08, CURVE = 0.70;
  // 暖色は締めすぎると赤黒くなるので、締め方をゆるめる量
  var WARM_EASE = { black: 0.025, gamma: 0.08, curve: 0.40 };
  // 写真の明るさの中央値がこの範囲より暗いと、締めと周辺減光を弱める（夜の写真をつぶさない）
  var DARK_RANGE = [0.06, 0.30];
  /* 逆光・白い皿・明るい窓がある写真の救済。明部が少ない写真（暖かく暗い店内など）には何もしない */
  var BRIGHT_LUMA = 0.70;
  var RESCUE_SHARE = [0.06, 0.18];   // 明部の割合がこの範囲で、救済が 0→1
  var RESCUE_EV_MIN = -1.05;         // 暗くしすぎない下限
  var RESCUE_VIGNETTE = 0.28;        // 周辺減光
  var RESCUE_KEEP = 0.25;            // 明るい部分に元の写真を戻す量
  var RESCUE_KEEP_RANGE = [0.55, 0.80];
  var RESCUE_EASE = 0.55;            // 中間が暗い写真で、締めをゆるめる量
  var RESCUE_LIFT = 0.20;            // 中間が暗い写真で、足す明るさ(EV)
  var DIM_MEDIAN = [0.50, 0.62];     // 中央値がこれより低いと「中間が暗い」

  /* 「濃いめ」（初期はオフ）：写真の明るさの分布に合わせて、影を沈めて白は残す */
  var DEEP_MID = 0.37;      // 中央の明るさの行き先
  var DEEP_WHITE = 0.92;    // 一番明るい所の行き先
  var DEEP_GAMMA = 1.8;     // 沈め方の上限
  var DEEP_VIGNETTE = 0.28; // 周りをさらに暗くする量
  var DEEP_TOE = 0.45;      // 暗部は、これ以上は沈めない（鉄瓶や葉の模様を残す）
  var DEEP_WARM = 0.80;     // 食べ物・肌などの暖色は、沈め方をこれだけ弱める

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function toLinear(v) { return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function toSrgb(v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; }
  function luma(r, g, b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
  function smoothstep(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  function saturate(c, s) {
    var y = luma(c[0], c[1], c[2]);
    return [y + (c[0] - y) * s, y + (c[1] - y) * s, y + (c[2] - y) * s];
  }

  /* sRGB(0..1) → OKLab の [色相(度), 彩度] */
  function hueChroma(r, g, b) {
    var R = toLinear(r), G = toLinear(g), B = toLinear(b);
    var l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    var m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    var s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    var A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    var Bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    var h = Math.atan2(Bb, A) * 180 / Math.PI;
    return [h < 0 ? h + 360 : h, Math.sqrt(A * A + Bb * Bb)];
  }

  /* 色相が範囲内なら1。両端は feather 度の幅でなめらかに0へ */
  function hueBand(h, range, feather) {
    var half = feather / 2;
    return smoothstep(range[0] - half, range[0] + half, h) * (1 - smoothstep(range[1] - half, range[1] + half, h));
  }

  /* 1色を喫茶店の色に変える（入出力 0..1）。
     茶・橙・黄・肌は暖かいまま濃く、白や灰やピンクは青灰色へ、緑や青は色を少し残す。
     depth は締めの強さ(0..1)。暗い写真ほど小さくする。 */
  function grade(r, g, b, depth) {
    if (depth === undefined) depth = 1;
    var hc = hueChroma(r, g, b), h = hc[0], chroma = hc[1];
    // 赤み（唇・いちご・えんじ・肌の影）は暖色に残す。赤紫側は負の角度にして境目をつなぐ
    var hs = h > 200 ? h - 360 : h;
    var low = WARM_HUE[0] - RED_REACH * smoothstep(RED_CHROMA[0], RED_CHROMA[1], chroma);
    var redSide = 1 - smoothstep(30, 55, hs);
    var warm = smoothstep(low - RED_FEATHER / 2, low + RED_FEATHER / 2, hs) *
      (1 - smoothstep(WARM_HUE[1] - WARM_FEATHER / 2, WARM_HUE[1] + WARM_FEATHER / 2, hs)) *
      smoothstep(WARM_CHROMA[0], WARM_CHROMA[1] - (WARM_CHROMA[1] - RED_CHROMA[1]) * redSide, chroma);
    var coloredCool = hueBand(h, COOL_HUE, COOL_FEATHER) * smoothstep(COOL_CHROMA[0], COOL_CHROMA[1], chroma);
    var y = luma(r, g, b);
    var shadow = 1 - smoothstep(0.10, 0.70, y);
    var high = smoothstep(0.72, 1.0, y);

    var base = saturate([r, g, b], 0.30 + 0.30 * coloredCool);
    var cool = [
      base[0] * (0.82 + 0.16 * high) - 0.025 * shadow,
      base[1] * 1.005 + 0.004 * shadow,
      base[2] * (1.12 - 0.08 * high - 0.025 * coloredCool) + 0.028 * shadow
    ];

    // 暗い茶色は少し濃く、もともと鮮やかな色と赤い指先は抑える
    var vivid = smoothstep(0.045, 0.11, chroma);
    var reddish = 1 - smoothstep(35, 55, hs);
    var deep = 1 - smoothstep(0.28, 0.46, y);
    var rich = saturate([r, g, b], 0.95 + 0.30 * deep * (1 - vivid) - 0.22 * vivid - 0.10 * reddish - 0.03 * high);
    var lift = 1 + 0.10 * smoothstep(0.05, 0.25, y) * (1 - smoothstep(0.55, 0.85, y));
    rich = [rich[0] * lift, rich[1] * lift, rich[2] * lift];
    var mid = smoothstep(0.08, 0.32, y) * (1 - smoothstep(0.72, 0.96, y));
    var heat = [
      rich[0] + 0.010 * mid,
      rich[1] + 0.006 * mid,
      rich[2] * 0.94 + 0.002 * mid
    ];

    return [0, 1, 2].map(function (i) {
      var v = clamp(cool[i] + (heat[i] - cool[i]) * warm, 0, 1);
      // 黒を沈め、中間を少し暗くして、S字で締める
      var black = (BLACK - WARM_EASE.black * warm) * depth;
      v = clamp((v - black) / (1 - black), 0, 1);
      v = Math.pow(v, 1 + (GAMMA - 1 - WARM_EASE.gamma * warm) * depth);
      return clamp(v + (CURVE - WARM_EASE.curve * warm) * depth * (v * v * (3 - 2 * v) - v), 0, 1);
    });
  }

  var cubeCache = null, cubeDepth = -1;
  function cube(depth) {
    if (cubeCache && cubeDepth === depth) return cubeCache;
    var out = new Float32Array(N * N * N * 3), i = 0;
    for (var b = 0; b < N; b++) {
      for (var g = 0; g < N; g++) {
        for (var r = 0; r < N; r++) {
          var c = grade(r / (N - 1), g / (N - 1), b / (N - 1), depth);
          out[i++] = c[0] * 255; out[i++] = c[1] * 255; out[i++] = c[2] * 255;
        }
      }
    }
    cubeCache = out;
    cubeDepth = depth;
    return out;
  }

  /* 写真を調べて、明るさの補正と締め方を決める。
     返り値 { ev: 露出, depth: 締めの強さ0..1, rescue: 救済0..1, ease: 締めをゆるめる量0..1 } */
  function analyze(data) {
    var lin = new Float64Array(256), hist = new Float64Array(256), i, k;
    for (i = 0; i < 256; i++) lin[i] = toLinear(i / 255);
    var n = 0, bright = 0;
    for (i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      var y = luma(data[i], data[i + 1], data[i + 2]);
      hist[y + 0.5 | 0]++; n++;
      if (y >= BRIGHT_LUMA * 255) bright++;
    }
    if (!n) return { ev: 0, depth: 1, rescue: 0, ease: 0 };

    function percentile(q) {
      var seen = 0;
      for (var v = 0; v < 255; v++) { seen += hist[v]; if (seen >= n * q) return v; }
      return 255;
    }
    var median = percentile(0.5) / 255;
    var lo = percentile(0.05), hi = percentile(0.90);
    var all = [0, 0, 0], mid = [0, 0, 0], midN = 0;
    for (i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      var bin = luma(data[i], data[i + 1], data[i + 2]) + 0.5 | 0;
      var inside = bin >= lo && bin <= hi;
      if (inside) midN++;
      for (k = 0; k < 3; k++) {
        all[k] += lin[data[i + k]];
        if (inside) mid[k] += lin[data[i + k]];
      }
    }
    function evFor(sum, count) {
      var l = Math.max(0.02, luma(toSrgb(sum[0] / count), toSrgb(sum[1] / count), toSrgb(sum[2] / count)));
      return Math.log2(TARGET_LUMA / l);
    }

    var rescue = smoothstep(RESCUE_SHARE[0], RESCUE_SHARE[1], bright / n);
    var dim = 1 - smoothstep(DIM_MEDIAN[0], DIM_MEDIAN[1], median);
    var plain = clamp(evFor(all, n), EV_MIN, EV_MAX);
    // 明るい窓や白い皿に引っぱられないよう、最暗部と最明部を除いた平均を使う
    var saved = clamp(evFor(mid, midN || n) + RESCUE_LIFT * dim, RESCUE_EV_MIN, EV_MAX);
    return {
      ev: plain + (saved - plain) * rescue,
      depth: smoothstep(DARK_RANGE[0], DARK_RANGE[1], median),
      rescue: rescue,
      ease: RESCUE_EASE * dim * rescue
    };
  }

  /* data は「ふつう」で加工したあとの画像。そこから濃いめの明るさの対応表(256)を作る */
  function deepCurve(data) {
    var hist = new Float64Array(256), n = 0, i;
    for (i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;   // 透明な部分は数えない（analyze と同じ）
      hist[luma(data[i], data[i + 1], data[i + 2]) + 0.5 | 0]++; n++;
    }
    if (!n) return null;
    function percentile(q) {
      var seen = 0;
      for (var v = 0; v < 255; v++) { seen += hist[v]; if (seen >= n * q) return v / 255; }
      return 1;
    }
    var black = Math.min(0.12, percentile(0.05) * 0.6);
    var white = clamp(percentile(0.98), 0.75, 1);
    var mid = clamp((percentile(0.5) - black) / (white - black), 0.02, 0.98);
    var gamma = clamp(Math.log(DEEP_MID) / Math.log(mid), 1, DEEP_GAMMA);
    var table = new Float32Array(256);
    for (i = 0; i < 256; i++) {
      table[i] = Math.max(Math.pow(clamp((i / 255 - black) / (white - black), 0, 1), gamma) * DEEP_WHITE, i / 255 * DEEP_TOE) * 255;
    }
    return table;
  }

  function exposureTable(ev) {
    var t = new Uint8ClampedArray(256), k = Math.pow(2, ev);
    for (var i = 0; i < 256; i++) t[i] = toSrgb(clamp(toLinear(i / 255) * k, 0, 1)) * 255;
    return t;
  }

  /* data は画像の横一帯（上端が y0）。その場で書き換える。
     周辺の暗さは画像全体(width x height)に対する位置で決めるので、分割しても同じ結果になる。 */
  function applyStrip(data, width, height, y0, opts) {
    var strength = clamp(opts.strength, 0, 1);
    if (strength === 0) return;
    var table = exposureTable(opts.ev);
    var depth = opts.depth === undefined ? 1 : clamp(opts.depth, 0, 1);
    var rescue = clamp(opts.rescue || 0, 0, 1);
    var lut = cube(depth * (1 - clamp(opts.ease || 0, 0, 1)));
    var vignette = (VIGNETTE + (RESCUE_VIGNETTE - VIGNETTE) * rescue) * (0.4 + 0.6 * depth);
    var scale = (N - 1) / 255;
    var cx = width / 2, cy = height / 2;
    var inv = 1 / Math.sqrt(cx * cx + cy * cy);
    var rows = data.length / 4 / width;
    var deep = opts.deep || null;
    // 暗い写真(depthが小さい)と、弱い強さでは、濃いめも弱くする
    var deepAmount = deep ? Math.min(1, strength / DEFAULTS.strength) * depth : 0;
    var px = [0, 0, 0];
    var G = N * 3, B = N * N * 3;

    for (var row = 0; row < rows; row++) {
      var dy = (y0 + row + 0.5 - cy) * inv;
      for (var x = 0; x < width; x++) {
        var p = (row * width + x) * 4;
        var fr = table[data[p]] * scale, fg = table[data[p + 1]] * scale, fb = table[data[p + 2]] * scale;
        var r0 = fr | 0, g0 = fg | 0, b0 = fb | 0;
        if (r0 > N - 2) r0 = N - 2;
        if (g0 > N - 2) g0 = N - 2;
        if (b0 > N - 2) b0 = N - 2;
        var tr = fr - r0, tg = fg - g0, tb = fb - b0;
        var i000 = r0 * 3 + g0 * G + b0 * B;

        var dx = (x + 0.5 - cx) * inv;
        var d = Math.sqrt(dx * dx + dy * dy);
        var v = (d - 0.25) / 0.75;
        v = v < 0 ? 0 : v > 1 ? 1 : v;
        var shade = 1 - vignette * v * v * (3 - 2 * v);

        // 元が明るい所（皿・窓）は、元の写真を少し戻して灰色に沈ませない
        var keep = rescue === 0 ? 0 : RESCUE_KEEP * rescue *
          smoothstep(RESCUE_KEEP_RANGE[0], RESCUE_KEEP_RANGE[1], luma(data[p], data[p + 1], data[p + 2]) / 255);

        for (var ch = 0; ch < 3; ch++) {
          var i = i000 + ch;
          var a = lut[i] + (lut[i + 3] - lut[i]) * tr;
          var b = lut[i + G] + (lut[i + G + 3] - lut[i + G]) * tr;
          var c = lut[i + B] + (lut[i + B + 3] - lut[i + B]) * tr;
          var e = lut[i + B + G] + (lut[i + B + G + 3] - lut[i + B + G]) * tr;
          var lo = a + (b - a) * tg, hi = c + (e - c) * tg;
          var out = (lo + (hi - lo) * tb) * shade;
          var src = data[p + ch];
          out += (src - out) * keep;
          px[ch] = src + (out - src) * strength;
        }
        var gain = 1;
        if (deepAmount > 0) {
          var Y = clamp(luma(px[0], px[1], px[2]), 0, 255);
          var k = Y > 0.5 ? deep[Y + 0.5 | 0] / Y : 1;
          // 暖色かどうかは元の写真で決める。加工後の色で決めると、肌の影がまだらになる
          var warmth = data[p] > 1 ? smoothstep(0.04, 0.18, (data[p] - data[p + 2]) / data[p]) : 0;
          if (k < 1) k += (1 - k) * DEEP_WARM * warmth;
          gain = (1 + (k - 1) * deepAmount) * (1 - DEEP_VIGNETTE * v * v * (3 - 2 * v) * deepAmount);
        }
        data[p] = px[0] * gain; data[p + 1] = px[1] * gain; data[p + 2] = px[2] * gain;
      }
    }
  }

  var api = { DEFAULTS: DEFAULTS, grade: grade, hueChroma: hueChroma, analyze: analyze, deepCurve: deepCurve, applyStrip: applyStrip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CafeTone = api;
})(this);
