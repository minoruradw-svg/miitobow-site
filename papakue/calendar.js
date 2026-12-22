(() => {
  'use strict';
  const root = document.getElementById('calendar');
  if (!root) return;
  const $ = id => document.getElementById(id);
  const slides = [...root.querySelectorAll('.cs-slide')], dots = [...root.querySelectorAll('.cs-dots li')];
  const next = $('calNext'), actor = $('calMito');
  const labels = ['24日を押してみる', 'パーティの予定も見る', 'ケーキをクエストにする', ''];
  const poses = ['assets/life/life_s3.webp', 'assets/life/life_s3.webp', 'assets/life/life_s5.webp', 'assets/life/life_s6.webp'];
  poses.forEach(src => { new Image().src = src; });
  let i = 0, top = 0, height = 1, seen = false, done = false;
  function measure() { top = root.getBoundingClientRect().top + window.scrollY; height = root.offsetHeight; }
  function show(n) {
    i = n;
    slides.forEach((s, k) => { s.classList.toggle('cur', k === n); s.classList.toggle('past', k < n); s.inert = k !== n; });
    dots.forEach((d, k) => d.classList.toggle('on', k === n));
    next.textContent = labels[n]; next.hidden = n === 3; $('calGo').hidden = n !== 3; actor.src = poses[n];
    $('calStatus').textContent = slides[n].querySelector('h2').textContent;
    if (n === 3) done = true;
  }
  const advance = () => show(Math.min(i + 1, 3));
  next.addEventListener('click', advance);
  $('calAgain').addEventListener('click', () => show(0));
  root.querySelector('.cs-24').addEventListener('click', advance);
  slides.forEach((s, k) => { s.inert = k !== 0; });
  // 画面がぴったり来たら true（app.js がここでスクロールを止める）
  function render(y) { seen = y >= top - 8 && y < top + height; }
  window.papakueCalendar = { measure, render, done: () => done, playing: () => seen && !done };
  measure();
})();
