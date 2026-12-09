'use strict';

const lakeAudio = (() => {
  const button = document.querySelector('#sound');
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  const voices = new Set();
  let enabled = true;
  let context, master, wind, samples, resuming;
  let splashEpoch = 0;
  let birdAt = 0;

  function makeWind() {
    const seconds = 9;
    const overlap = Math.round(context.sampleRate * .35);
    const length = context.sampleRate * seconds + overlap;
    const buffer = context.createBuffer(2, length, context.sampleRate);

    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let low = 0, leaf = 0;
      for (let i = 0; i < length; i++) {
        const noise = Math.random() * 2 - 1;
        low += (noise - low) * .019;
        leaf += (noise - leaf) * .095;
        const time = i / context.sampleRate;
        const gust = .63 + .13 * Math.sin(time * 1.35 + channel)
          + .11 * Math.sin(time * 2.41);
        data[i] = (.60 * low + .14 * leaf) * gust;
      }
      for (let i = 0; i < overlap; i++) {
        const mix = i / (overlap - 1);
        const j = length - overlap + i;
        data[j] = data[j] * (1 - mix) + data[i] * mix;
      }
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = overlap / context.sampleRate;
    const filter = context.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 115;
    const volume = context.createGain();
    volume.gain.value = .22;
    source.connect(filter);
    filter.connect(volume);
    volume.connect(master);
    source.start(0, source.loopStart);
    return source;
  }

  function makeSplash(weight, variation) {
    const seconds = .15 + .30 * weight;
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    const beads = Array.from({ length: 3 + Math.round(9 * weight) }, (_, index) => ({
      delay: index === 0 ? .003 : .013 + Math.random() * seconds * .58,
      frequency: (870 + Math.random() * 1550 - weight * 520) * (1 + variation * .035),
      decay: .012 + Math.random() * .018,
      volume: (.027 + Math.random() * .045) / (1 + index * .14),
    }));
    let soft = 0, slow = 0, previous = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / context.sampleRate;
      const noise = Math.random() * 2 - 1;
      soft += (noise - soft) * (.21 - .095 * weight);
      slow += (noise - slow) * .007;
      const burst = Math.min(1, t / .005) * Math.exp(-t / (.027 + .075 * weight));
      let value = ((soft - slow) * (.64 + .18 * weight) + (soft - previous) * .13) * burst;
      previous = soft;
      for (const bead of beads) {
        const age = t - bead.delay;
        if (age <= 0 || age > bead.decay * 5) continue;
        const envelope = Math.min(1, age / .002) * Math.exp(-age / bead.decay);
        const phase = Math.PI * 2 * bead.frequency * (age + age * age * 3);
        value += Math.sin(phase) * envelope * bead.volume;
      }
      data[i] = value * Math.min(1, (seconds - t) / .025);
    }
    return buffer;
  }

  function connectAt(node, pan) {
    if (context.createStereoPanner) {
      const panner = context.createStereoPanner();
      panner.pan.value = pan;
      node.connect(panner);
      panner.connect(master);
    } else {
      node.connect(master);
    }
  }

  function unlock() {
    if (!enabled || !AudioEngine) return;
    if (!context) {
      try {
        context = new AudioEngine();
        master = context.createGain();
        master.gain.value = .75;
        master.connect(context.destination);
      } catch {
        button.hidden = true;
        return;
      }
    }
    if (context.state !== 'running' && !resuming) {
      resuming = context.resume().catch(() => {}).finally(() => { resuming = null; });
    }
    if (!wind) {
      wind = makeWind();
      samples = [.05, .35, .92].map(weight => [0, 1, 2].map(i => makeSplash(weight, i)));
      birdAt = context.currentTime + 3.8;
    }
  }

  function tick() {
    if (!enabled || context?.state !== 'running' || context.currentTime < birdAt) return;
    const start = context.currentTime + .06;
    const pitch = 1650 + Math.random() * 1150;
    const pan = Math.random() * 1.45 - .725;
    const calls = Math.random() < .47 ? 2 : 3;
    for (let i = 0; i < calls; i++) {
      const time = start + i * .17;
      const length = .11 + Math.random() * .055;
      const oscillator = context.createOscillator();
      const note = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(pitch * (.79 + .085 * i), time);
      oscillator.frequency.exponentialRampToValueAtTime(pitch * (1.14 + .06 * i), time + length * .42);
      oscillator.frequency.exponentialRampToValueAtTime(pitch * .91, time + length);
      note.gain.setValueAtTime(0, time);
      note.gain.linearRampToValueAtTime(.012, time + .023);
      note.gain.exponentialRampToValueAtTime(.00015, time + length);
      oscillator.connect(note);
      connectAt(note, pan);
      oscillator.start(time);
      oscillator.stop(time + length + .012);
    }
    birdAt = start + 7 + Math.random() * 12;
  }

  function splash(x, z, strength, energy, skimming) {
    if (!enabled || !samples || voices.size >= 12) return;
    const distance = Math.hypot(x, z, 1.42);
    const cutoff = 8.4;
    if (distance >= cutoff) return;
    if (context.state !== 'running') {
      const epoch = splashEpoch;
      resuming?.then(() => {
        if (epoch === splashEpoch && context.state === 'running') splash(x, z, strength, energy, skimming);
      });
      return;
    }

    const proximity = Math.min(1, (cutoff - distance) / 5.9);
    const volume = .76 * proximity ** 1.65 * Math.sqrt(Math.min(1.4, energy));
    const type = skimming || energy < .28 ? 0 : strength > 1 ? 2 : 1;
    const group = samples[type];
    const source = context.createBufferSource();
    source.buffer = group[Math.floor(Math.random() * group.length)];
    source.playbackRate.value = .91 + Math.random() * .19;
    const gain = context.createGain();
    gain.gain.value = volume * (skimming ? .64 : 1);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 450 + 5000 * proximity ** 1.1;
    source.connect(filter);
    filter.connect(gain);
    connectAt(gain, Math.max(-.88, Math.min(.88, x / (z * .85))));
    voices.add(source);
    source.onended = () => { voices.delete(source); };
    source.start();
  }

  function clearSplashes() {
    splashEpoch += 1;
    for (const source of voices) source.stop();
    voices.clear();
  }

  if (AudioEngine) {
    // Touch unlocks audio on pointerup, while mouse and keyboard can do so on press.
    document.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && !button.contains(event.target)) unlock();
    });
    document.addEventListener('pointerup', event => {
      if (!button.contains(event.target)) unlock();
    }, { capture: true });
    document.addEventListener('keydown', event => {
      if (!button.contains(event.target) && !event.repeat) unlock();
    }, { capture: true });

    button.addEventListener('click', () => {
      enabled = !enabled;
      button.setAttribute('aria-pressed', String(enabled));
      button.textContent = enabled ? '聲音開啟' : '已靜音';
      if (enabled) unlock();
      else clearSplashes();
      if (master) master.gain.setTargetAtTime(enabled ? .75 : 0, context.currentTime, .035);
    });
  } else {
    button.hidden = true;
  }

  return { tick, splash, clearSplashes };
})();
