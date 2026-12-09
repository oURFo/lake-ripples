'use strict';

const lakeAudio = (() => {
  const button = document.querySelector('#sound');
  const forest = document.querySelector('#forest-sound');
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  const voices = new Set();
  const assets = ['audio/skip.wav', 'audio/pebble.wav', 'audio/stone.wav'];
  const encoded = AudioEngine ? assets.map(url => fetch(url).then(response => {
    if (!response.ok) throw new Error('Unable to load ' + url);
    return response.arrayBuffer();
  }).catch(() => null)) : [];

  let wanted = true;
  let activated = false;
  let currentAttempt = null;
  let context, master, decoded, resuming;
  let epoch = 0;

  // Keep the forest audible above device noise while leaving room for nearby splashes.
  forest.volume = .82;

  forest.addEventListener('playing', () => { if (wanted) updateButton('聲音開啟', true); });
  forest.addEventListener('error', () => {
    if (activated && wanted) updateButton('重試聲音', false);
  });

  function updateButton(text, playing) {
    button.textContent = text;
    button.setAttribute('aria-pressed', String(playing));
  }

  function unlockWater() {
    if (!AudioEngine) return;
    if (!context) {
      try {
        context = new AudioEngine();
        master = context.createGain();
        master.gain.value = .79;
        master.connect(context.destination);
        decoded = encoded.map(async request => {
          const data = await request;
          return data ? context.decodeAudioData(data).catch(() => null) : null;
        });
      } catch (error) {
        console.warn('Water audio failed to initialize', error);
        return;
      }
    }
    if (context.state !== 'running' && !resuming) {
      resuming = context.resume().catch(() => {}).finally(() => { resuming = null; });
    }
  }

  function enable() {
    if (!wanted) return;
    activated = true;
    unlockWater();
    if (!forest.paused || currentAttempt) return;
    updateButton('聲音載入中', false);
    const attempt = forest.play();
    currentAttempt = attempt;
    attempt.catch(() => {
      if (wanted && currentAttempt === attempt) updateButton('重試聲音', false);
    }).finally(() => {
      if (currentAttempt === attempt) currentAttempt = null;
    });
  }

  function disable() {
    wanted = false;
    epoch += 1;
    forest.pause();
    currentAttempt = null;
    for (const voice of voices) voice.stop();
    voices.clear();
    updateButton('已靜音', false);
  }

  document.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && !button.contains(event.target)) enable();
  }, { capture: true });
  for (const eventType of ['pointerup', 'click', 'keydown']) {
    document.addEventListener(eventType, event => {
      if (!button.contains(event.target) && !event.repeat) enable();
    }, { capture: true });
  }
  button.addEventListener('click', () => {
    if (wanted && (!forest.paused || currentAttempt)) {
      disable();
    } else {
      wanted = true;
      if (forest.error) forest.load();
      enable();
    }
  });

  function playSplash(buffer, x, z, proximity, strength, energy, skimming) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = skimming ? 1.04 + Math.random() * .09 : .97 + Math.random() * .06;
    const gain = context.createGain();
    gain.gain.value = (skimming ? .55 : strength > 1 ? 1 : .86) * proximity ** 1.45
      * Math.sqrt(Math.min(1.35, energy));
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 480 + 9000 * proximity ** .9;
    source.connect(filter);
    filter.connect(gain);
    if (context.createStereoPanner) {
      const panner = context.createStereoPanner();
      panner.pan.value = Math.max(-.88, Math.min(.88, x / (z * .85)));
      gain.connect(panner);
      panner.connect(master);
    } else {
      gain.connect(master);
    }
    voices.add(source);
    source.onended = () => { voices.delete(source); };
    source.start();
  }

  function splash(x, z, strength, energy, skimming) {
    if (!wanted || !decoded) return;
    const cutoff = 8.4;
    const distance = Math.hypot(x, z, 1.42);
    if (distance >= cutoff) return;
    const proximity = Math.min(1, (cutoff - distance) / 5.9);
    const clip = skimming || energy < .25 ? 0 : strength > 1 ? 2 : 1;
    const requestEpoch = epoch;
    const requestedAt = performance.now();
    Promise.all([decoded[clip], resuming]).then(([buffer]) => {
      if (buffer && wanted && requestEpoch === epoch && context.state === 'running'
          && voices.size < 12 && performance.now() - requestedAt < 700) {
        playSplash(buffer, x, z, proximity, strength, energy, skimming);
      }
    });
  }

  return { splash };
})();
