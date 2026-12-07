// 画面下のボタンは、画像内のボタンがある最初と最後の画面では隠す
(function () {
  var bar = document.querySelector('.sticky');
  var ends = [document.getElementById('fv'), document.getElementById('last')];
  if (!('IntersectionObserver' in window)) return;
  var seen = new Map();
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { seen.set(e.target, e.isIntersecting); });
    bar.hidden = ends.some(function (el) { return seen.get(el); });
  }, { threshold: 0.12 });
  ends.forEach(function (el) { io.observe(el); });
})();
