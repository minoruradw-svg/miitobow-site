(() => {
  'use strict';
  // カレンダーの章：実際のアプリの画面（assets/app/）を順に見せる。作り物の画面は置かない。
  const root = document.getElementById('calendar');
  if (!root) return;
  const $ = id => document.getElementById(id);
  const heads = [...root.querySelectorAll('.cs-h')], dots = [...root.querySelectorAll('.cs-dots li')];
  const next = $('calNext'), actor = $('calMito'), rp = $('rp'), tap = $('rpTap'), again = $('calAgain'), cap = $('rpCap');
  const imgs = [...rp.querySelectorAll('.rp-i')];
  // 画面の出る順（レイヤーの level）。v=見せている段階：0=月カレンダー 1=日付のシート 2=予定を直す 3=確認 4/5/6=作成後の3画面
  const LV = { f0: 0, f1d: 1, f1s: 1, f2d: 2, f2s: 2, f3d: 3, f3p: 3, f4a: 4, f4b: 5, f4c: 6 };
  const labels = ['22日を押してみる', '「誕生日」の予定を押す', '「この予定からクエストを作る」を押す', '「クエストにする」を押す', ''];
  const poses = ['assets/life/life_s3.webp', 'assets/life/life_s3.webp', 'assets/life/life_s3.webp', 'assets/life/life_s5.webp', 'assets/life/life_s6.webp'];
  poses.forEach(src => { new Image().src = src; });
  // 押す場所（画面に対する割合：左・上・幅・高さ）。実画像から測った位置
  const TAP = [[.145, .566, .14, .17], [.03, .292, .94, .056], [.05, .862, .9, .054], [.46, .598, .38, .05]];
  const CAPS = { 4: '「クエストを作りました」と出ます。予定はそのまま残ります。', 5: '日付の画面の「実施中のクエスト」に、同じ名前が増えます。', 6: 'カレンダーにも、クエストの札が出ます。' };
  let i = 0, v = 0, top = 0, height = 1, seen = false, done = false, timers = [];
  function setV(n) {
    v = n; rp.dataset.v = n;
    imgs.forEach(im => { const k = [...im.classList].find(c => c in LV); im.classList.toggle('on', LV[k] <= n); });
    cap.textContent = CAPS[n] || '';
    cap.style.opacity = CAPS[n] ? 1 : 0;
    if (n === 6) timers.push(setTimeout(() => { done = true; $('calGo').hidden = false; }, 1400));
  }
  function measure() { top = root.getBoundingClientRect().top + window.scrollY; height = root.offsetHeight; }
  function show(n) {
    timers.forEach(clearTimeout); timers = [];
    i = n;
    heads.forEach((h, k) => { h.classList.toggle('cur', k === n); h.classList.toggle('past', k < n); });
    dots.forEach((d, k) => d.classList.toggle('on', k === n));
    next.textContent = labels[n]; next.hidden = n === 4; $('calGo').hidden = true; again.hidden = n !== 4; actor.src = poses[n];
    $('calStatus').textContent = heads[n].textContent;
    if (n < 4) {
      const t = TAP[n]; tap.hidden = false; tap.style.cssText = `left:${t[0] * 100}%;top:${t[1] * 100}%;width:${t[2] * 100}%;height:${t[3] * 100}%`;
      tap.classList.remove('rp-pop'); void tap.offsetWidth; tap.classList.add('rp-pop');
      setV(n);
    } else {
      tap.hidden = true; setV(4);
      timers.push(setTimeout(() => setV(5), 2200), setTimeout(() => setV(6), 4400));
    }
  }
  const advance = () => show(Math.min(i + 1, 4));
  next.addEventListener('click', advance);
  tap.addEventListener('click', advance);
  again.addEventListener('click', () => { done = false; show(0); });
  window.addEventListener('resize', measure);
  show(0);
  // 画面がぴったり来たら true（app.js がここでスクロールを止める）
  function render(y) { seen = y >= top - 8 && y < top + height; }
  window.papakueCalendar = { measure, render, done: () => done, playing: () => seen && !done };
  measure();
})();
