/* Original game © David Scott. Browser shell and Ruffle integration. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const original = { width: 650, height: 450 };
  let player, api, ready = false, paused = false, muted = false, fit = true;
  let toastTimeout, loadTimeout, dialogWasPaused = false;
  const saved = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Private browsing. */ } };
  muted = saved('etd.muted') === 'true';
  fit = saved('etd.fit') !== 'false';
  window.RufflePlayer = window.RufflePlayer || {};
  window.RufflePlayer.config = {
    publicPath: 'vendor/ruffle/',
    polyfills: false,
    autoplay: 'on',
    unmuteOverlay: 'hidden',
    splashScreen: false,
    backgroundColor: '#272727',
    letterbox: 'on',
    quality: 'high',
    preferredRenderer: 'webgl',
    openUrlMode: 'deny',
    allowNetworking: 'none',
    warnOnUnsupportedContent: false,
    logLevel: 'error',
    contextMenu: 'on',
    showSwfDownload: false,
  };

  function resize() {
    const rect = document.querySelector('.play-area').getBoundingClientRect();
    const padding = window.innerWidth <= 720 ? 26 : 64;
    const ratio = Math.min((rect.width - padding) / original.width, (rect.height - padding) / original.height);
    const scale = fit ? Math.max(.1, ratio) : Math.max(.1, Math.min(1, ratio));
    $('game-frame').style.width = `${Math.floor(original.width * scale)}px`;
    $('game-frame').style.height = `${Math.floor(original.height * scale)}px`;
    $('size').textContent = fit ? '自适应画面' : '原始尺寸';
    $('size').title = fit ? '切换到原始尺寸' : '切换到自适应画面';
  }

  function toast(message) {
    clearTimeout(toastTimeout);
    $('toast').textContent = message;
    $('toast').hidden = false;
    toastTimeout = setTimeout(() => { $('toast').hidden = true; }, 2200);
  }

  function setSound() {
    if (api) api.volume = muted ? 0 : 1;
    $('sound').setAttribute('aria-pressed', String(muted));
    $('sound').setAttribute('aria-label', muted ? '开启音效' : '关闭音效');
    $('sound').querySelector('span').textContent = muted ? '静音' : '音效';
    save('etd.muted', String(muted));
  }

  function setPause(value) {
    if (!ready) return;
    paused = value;
    if (paused) api.suspend(); else api.resume();
    $('pause-overlay').hidden = !paused;
    $('pause').querySelector('span').textContent = paused ? '继续' : '暂停';
    $('pause').setAttribute('aria-label', paused ? '继续游戏' : '暂停游戏');
    if (!paused) player.focus();
  }

  function fail(message) {
    clearTimeout(loadTimeout);
    $('loading').hidden = false;
    $('load-message').textContent = message;
    $('loading').querySelector('.load-track').hidden = true;
    $('retry').hidden = false;
  }

  async function load() {
    ready = false;
    paused = false;
    $('pause').disabled = $('sound').disabled = true;
    $('pause-overlay').hidden = true;
    $('loading').hidden = false;
    $('retry').hidden = true;
    $('loading').querySelector('.load-track').hidden = false;
    $('load-message').textContent = '正在载入经典原版…';
    clearTimeout(loadTimeout);
    loadTimeout = setTimeout(() => fail('载入时间较长，请检查网络后重试。'), 60000);
    try {
      if (!window.RufflePlayer.newest) throw new Error('runtime_missing');
      if (player) player.remove();
      player = window.RufflePlayer.newest().createPlayer();
      player.id = 'ruffle-game';
      player.setAttribute('aria-label', 'Flash Element TD 原版游戏');
      player.setAttribute('tabindex', '0');
      $('player').appendChild(player);
      api = player.ruffle();
      window.etd = { player, api };
      await api.load({ url: 'assets/flash-element-td.swf', ...window.RufflePlayer.config });
      clearTimeout(loadTimeout);
      ready = true;
      setSound();
      $('loading').hidden = true;
      $('pause').disabled = $('sound').disabled = false;
      $('pause').querySelector('span').textContent = '暂停';
      $('pause').setAttribute('aria-label', '暂停游戏');
      player.focus();
      if (document.visibilityState === 'hidden') setPause(true);
    } catch (error) {
      console.error('Game loading failed:', error);
      fail(location.protocol === 'file:' ? '请使用 npm start 启动本地服务器后打开游戏。' : '游戏载入失败，请点击重新载入。');
    }
  }

  function showDialog(id) {
    dialogWasPaused = paused;
    if (ready && !paused) setPause(true);
    $(id).showModal();
  }
  function closeDialog(id) { $(id).close(); }
  for (const id of ['guide', 'restart-dialog']) {
    $(id).addEventListener('close', () => { if (!dialogWasPaused) setPause(false); });
    $(id).addEventListener('click', event => { if (event.target === $(id)) { const r = $(id).getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeDialog(id); } });
  }

  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if ($('arcade').requestFullscreen) await $('arcade').requestFullscreen();
      else toast('此浏览器不支持全屏，请使用横屏游玩。');
    } catch { toast('无法进入全屏，请使用浏览器的全屏功能。'); }
  }

  $('pause').onclick = () => setPause(!paused);
  $('resume').onclick = () => setPause(false);
  $('sound').onclick = () => { muted = !muted; setSound(); };
  $('fullscreen').onclick = fullscreen;
  $('help').onclick = () => showDialog('guide');
  $('close-guide').onclick = () => closeDialog('guide');
  $('size').onclick = () => { fit = !fit; save('etd.fit', String(fit)); resize(); };
  $('restart').onclick = () => showDialog('restart-dialog');
  $('cancel-restart').onclick = $('keep-playing').onclick = () => closeDialog('restart-dialog');
  $('confirm-restart').onclick = () => { dialogWasPaused = true; closeDialog('restart-dialog'); load(); };
  $('retry').onclick = load;
  window.addEventListener('resize', resize);
  document.addEventListener('fullscreenchange', () => {
    $('fullscreen').setAttribute('aria-label', document.fullscreenElement ? '退出全屏' : '进入全屏');
    resize();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && ready && !paused) setPause(true); });
  window.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
    switch (event.key.toLowerCase()) {
      case 'p': event.preventDefault(); setPause(!paused); break;
      case 'm': event.preventDefault(); muted = !muted; setSound(); break;
      case 'f': event.preventDefault(); fullscreen(); break;
      case '?': event.preventDefault(); showDialog('guide'); break;
    }
  }, true);
  resize();
  load();
})();
