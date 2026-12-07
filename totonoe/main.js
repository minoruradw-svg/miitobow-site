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

// 「写真を選んで試す」は、このページで写真の選択を開き、選んだら加工画面へ進む。
// 写真は端末の中（IndexedDB）で一時的に受け渡すだけで、どこにも送らない。
(function () {
  var input = document.getElementById('lpFile');
  if (!input || !window.indexedDB || !window.Promise || !Blob.prototype.arrayBuffer) return;   // 使えない時はリンクのまま

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="app/index.html"]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    input.value = '';
    input.click();
  });

  function keep(record) {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open('totonoe', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('pending'); };
      req.onerror = function () { reject(req.error); };
      req.onsuccess = function () {
        var db = req.result;
        var tx = db.transaction('pending', 'readwrite');
        tx.objectStore('pending').put(record, 'photo');
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
      };
    });
  }

  input.addEventListener('change', function () {
    var file = input.files[0];
    if (!file) return;
    file.arrayBuffer()
      .then(function (buf) { return keep({ buf: buf, type: file.type, name: file.name, at: Date.now() }); })
      .then(function () { location.href = 'app/index.html#photo'; })
      .catch(function () { location.href = 'app/index.html'; });   // 渡せない時は、加工画面でもう一度選んでもらう
  });
})();
