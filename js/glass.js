// 聞き流し画面の見た目のための印を付ける（中身の動きは変えない）
(function () {
  var main = document.getElementById('view-vocab');
  // 聞き流し：丸いアイコンを足し、再生中かどうかをボタンに持たせる（中の文字はアプリ本体が書き換える）
  function listen() {
    var ly = main.querySelector('#laLines');
    document.body.classList.toggle('gl-listen', !!ly);
    if (!ly) return;
    if (!main.querySelector('.gl-art')) {
      var art = document.createElement('div');
      art.className = 'gl-art';
      art.setAttribute('aria-hidden', 'true');
      ly.parentNode.insertBefore(art, ly);
    }
    var play = main.querySelector('#laPlay');
    if (!play) return;
    var on = play.textContent.indexOf('一時停止') >= 0;
    play.toggleAttribute('data-on', on);
    play.setAttribute('aria-label', on ? '一時停止' : '再生');
    main.querySelector('#laPrev').setAttribute('aria-label', '前へ');
    main.querySelector('#laNext').setAttribute('aria-label', '次へ');
  }
  new MutationObserver(listen).observe(main, { childList: true, subtree: true });
})();
