(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const canvas = byId('film');
  const audio = byId('audio');
  const play = byId('play');
  const hud = byId('hud');
  const seek = byId('seek');
  const expand = byId('expand');
  const fps = 60;
  const frames = 3663;
  const length = frames / fps;
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('manhattan-dime-playback') : null;
  let assets;
  let loaded = false;
  let failed = false;
  let alt = false;
  let frame = -1;
  let request = 0;
  let queuedSeek = null;
  let scrubbing = false;

  function loading(value) {
    const percent = Math.min(100, Math.max(0, Math.round(value)));
    byId('meter').setAttribute('aria-valuenow', String(percent));
    byId('fill').style.width = percent + '%';
    if (!failed) byId('message').textContent = 'Loading film · ' + percent + '%';
  }

  function unavailable(message) {
    failed = true;
    stopDrawing();
    audio.pause();
    hud.hidden = true;
    byId('loader').hidden = false;
    byId('meter').style.visibility = 'hidden';
    byId('message').textContent = message;
    byId('recovery').hidden = false;
  }

  function format(seconds) {
    return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  }

  function draw(seconds) {
    const next = Math.max(0, Math.min(frames - 1, Math.floor(seconds * fps)));
    if (next === frame || !loaded || failed) return;
    try {
      window.CityFilm.draw(canvas, assets, next, alt);
      frame = next;
    } catch {
      unavailable('The film could not be displayed.');
    }
  }

  function syncControls(seconds) {
    const ended = audio.ended && !scrubbing;
    const stamp = format(ended ? Math.round(length) : seconds);
    const action = ended ? 'Replay' : seconds > 0 ? 'Resume' : 'Play film';
    byId('elapsed').textContent = stamp;
    byId('label').textContent = action;
    byId('triangle').toggleAttribute('hidden', ended);
    byId('again').toggleAttribute('hidden', !ended);
    play.setAttribute('aria-label', action);
    canvas.setAttribute('aria-label', action);
    if (!scrubbing) seek.value = String(seconds);
    seek.setAttribute('aria-valuetext', stamp + ' of 1:01');
    seek.style.setProperty('--played', Math.min(100, seconds / length * 100) + '%');
  }

  function stopDrawing() {
    cancelAnimationFrame(request);
    request = 0;
  }

  // The audio element is the only playback clock, including after buffering.
  function update() {
    request = 0;
    if (!loaded || failed || scrubbing) return;
    const time = queuedSeek ?? audio.currentTime;
    draw(time);
    if (failed) return;
    if (audio.paused || audio.ended) {
      syncControls(time);
      hud.hidden = false;
    } else {
      request = requestAnimationFrame(update);
    }
  }

  function refresh() {
    stopDrawing();
    update();
  }

  function toggle() {
    if (!loaded || failed) return;
    if (!audio.paused && !audio.ended) {
      audio.pause();
      return;
    }
    scrubbing = false;
    // Safari requires this call inside the original tap handler.
    audio.play().catch(error => {
      if (error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') {
        refresh();
        byId('label').textContent = 'Tap to play';
      } else unavailable('The sound could not be played.');
    });
  }

  function jump(seconds) {
    // A phone may defer metadata until the first tap. Preserve that one requested seek.
    if (audio.readyState < 1) {
      queuedSeek = seconds;
    } else {
      queuedSeek = null;
      audio.currentTime = seconds;
    }
    refresh();
  }

  function chooseOpening(useAlt) {
    if (!audio.paused || alt === useAlt) return;
    alt = useAlt;
    frame = -1;
    byId('opening-a').setAttribute('aria-pressed', String(!alt));
    byId('opening-b').setAttribute('aria-pressed', String(alt));
    jump(0);
  }

  byId('opening-a').onclick = () => chooseOpening(false);
  byId('opening-b').onclick = () => chooseOpening(true);
  byId('retry').onclick = () => location.reload();
  play.onclick = toggle;
  canvas.onclick = toggle;
  seek.addEventListener('input', () => {
    scrubbing = true;
    play.hidden = true;
    const seconds = Number(seek.value);
    draw(seconds);
    syncControls(seconds);
  });
  // Preview the selected frame while dragging. Commit to the audio only on release.
  function commitScrub() {
    if (!scrubbing) return;
    scrubbing = false;
    play.hidden = false;
    jump(Number(seek.value));
  }
  seek.addEventListener('change', commitScrub);
  seek.addEventListener('blur', commitScrub);
  seek.addEventListener('pointercancel', commitScrub);

  audio.addEventListener('loadedmetadata', () => {
    if (queuedSeek !== null) jump(queuedSeek);
  });
  audio.addEventListener('play', () => {
    if (document.hidden || failed) {
      audio.pause();
      return;
    }
    channel?.postMessage('play');
    hud.hidden = true;
    canvas.setAttribute('aria-label', 'Pause film');
    refresh();
  });
  for (const name of ['pause', 'ended', 'seeked']) audio.addEventListener(name, refresh);
  audio.addEventListener('error', () => unavailable('The sound could not be loaded.'));
  if (channel) channel.onmessage = event => {
    if (event.data === 'play') audio.pause();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.pause();
  });
  window.addEventListener('pagehide', () => audio.pause());
  document.addEventListener('keydown', event => {
    if (event.repeat || event.target.closest('button,input,a')) return;
    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault();
      toggle();
    }
  });

  const screen = byId('screen');
  if (document.fullscreenEnabled && screen.requestFullscreen) {
    expand.hidden = false;
    expand.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await screen.requestFullscreen();
      } catch {
        expand.hidden = true;
      }
    };
    document.addEventListener('fullscreenchange', () => {
      const full = Boolean(document.fullscreenElement);
      expand.setAttribute('aria-label', full ? 'Exit full screen' : 'Full screen');
      byId('corners').setAttribute('d', full
        ? 'M3 9h6V3m6 0v6h6m0 6h-6v6M9 21v-6H3'
        : 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6');
    });
  }

  async function load() {
    if (audio.error) return unavailable('The sound could not be loaded.');
    try {
      assets = await window.CityFilm.load('assets/', loading);
      if (failed) return;
      loaded = true;
      canvas.tabIndex = 0;
      refresh();
      if (!failed) byId('loader').hidden = true;
    } catch {
      unavailable('The film could not be loaded.');
    }
  }
  load();
})();
