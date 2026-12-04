// A player-side lease restores audio even when the side panel disappears.
(() => {
  if (globalThis.lectureTeacherPlayerInstalled) return;
  globalThis.lectureTeacherPlayerInstalled = true;
  let disconnectOwner;

  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'lecture-hinglish-teacher' || port.sender?.id !== chrome.runtime.id) return;
    disconnectOwner?.();
    const player = document.querySelector('#movie_player');
    const video = player?.querySelector('video.html5-main-video');
    const id = new URL(location.href).searchParams.get('v');
    if (!video || !id) {
      port.disconnect();
      return;
    }

    const isAd = () => player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
    const validPlayer = () => new URL(location.href).searchParams.get('v') === id &&
      player.isConnected && player.querySelector('video.html5-main-video') === video;
    let ownsMute = false;
    let expectedMuted = video.muted;
    let heldUntil = 0;
    let lastPing = Date.now();
    let closed = false;
    const events = ['playing', 'play', 'pause', 'seeking', 'seeked', 'ratechange', 'ended', 'volumechange', 'emptied'];
    const observer = new MutationObserver(() => sample('player'));
    const interval = setInterval(() => sample('tick'), 200);

    function restoreAudio() {
      if (!ownsMute) return;
      ownsMute = false;
      if (video.muted !== expectedMuted) return;
      expectedMuted = false;
      video.muted = false;
    }

    function releaseHold(resume = true) {
      if (!heldUntil) return;
      heldUntil = 0;
      if (resume && video.paused && !video.ended && validPlayer()) void video.play().catch(() => {});
    }

    function emit(reason) {
      try {
        port.postMessage({type: 'state', id, reason, time: video.currentTime, paused: video.paused,
          held: Boolean(heldUntil), seeking: video.seeking, ad: isAd(), ended: video.ended, rate: video.playbackRate});
      } catch {
        close();
      }
    }

    function sample(reason) {
      if (closed) return;
      if (!validPlayer() || document.visibilityState === 'hidden' || Date.now() - lastPing > 1800) {
        close();
        return;
      }
      if (reason === 'volumechange' && video.muted !== expectedMuted) {
        ownsMute = false;
        expectedMuted = video.muted;
        emit('user-mute');
        return;
      }
      if (heldUntil && Date.now() >= heldUntil) {
        restoreAudio();
        releaseHold();
        emit('hold-expired');
        return;
      }
      if (heldUntil && !video.paused) releaseHold(false);
      if (isAd() || video.seeking || video.ended || reason === 'seeked' || reason === 'ratechange' ||
          reason === 'emptied' || (video.paused && !heldUntil)) restoreAudio();
      if (isAd() || video.seeking || reason === 'ratechange' || reason === 'emptied') releaseHold();
      emit(reason);
    }

    function onMedia(event) {
      sample(event.type);
    }

    function userControl(event) {
      if (!heldUntil || !event.isTrusted) return;
      const target = event.target;
      const pointer = event.type === 'pointerdown' && target instanceof Element &&
        (target === video || Boolean(target.closest('.ytp-play-button')));
      const keyboard = event.type === 'keydown' && [' ', 'k', 'K', 'MediaPlayPause'].includes(event.key) &&
        !(target instanceof Element && target.closest('input, textarea, button, [contenteditable], a'));
      if (!pointer && !keyboard) return;
      restoreAudio();
      releaseHold(false);
      emit('user-control');
    }

    function onMessage(message) {
      if (message?.id !== id || !validPlayer()) {
        close();
        return;
      }
      lastPing = Date.now();
      if (message.type === 'speech-start' && !isAd() && !video.ended && !video.seeking &&
          (!video.paused || heldUntil) && !video.muted) {
        ownsMute = true;
        expectedMuted = true;
        video.muted = true;
      } else if (message.type === 'speech-end') {
        restoreAudio();
      } else if (message.type === 'hold' && !heldUntil && !video.paused && !video.ended && !isAd() && !video.seeking) {
        heldUntil = Date.now() + 4200;
        video.pause();
        emit('held');
      } else if (message.type === 'release') {
        releaseHold();
      } else if (message.type === 'stop') {
        close();
      }
    }

    function close() {
      if (closed) return;
      closed = true;
      restoreAudio();
      releaseHold();
      clearInterval(interval);
      observer.disconnect();
      for (const event of events) video.removeEventListener(event, onMedia);
      document.removeEventListener('yt-navigate-start', close);
      document.removeEventListener('visibilitychange', onMedia);
      document.removeEventListener('pointerdown', userControl, true);
      document.removeEventListener('keydown', userControl, true);
      window.removeEventListener('pagehide', close);
      port.onMessage.removeListener(onMessage);
      if (disconnectOwner === close) disconnectOwner = undefined;
      try { port.disconnect(); } catch {}
    }

    disconnectOwner = close;
    for (const event of events) video.addEventListener(event, onMedia);
    observer.observe(player, {attributes: true, attributeFilter: ['class']});
    document.addEventListener('yt-navigate-start', close);
    document.addEventListener('visibilitychange', onMedia);
    document.addEventListener('pointerdown', userControl, true);
    document.addEventListener('keydown', userControl, true);
    window.addEventListener('pagehide', close);
    port.onDisconnect.addListener(close);
    port.onMessage.addListener(onMessage);
    sample('connected');
  });
})();
