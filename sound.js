'use strict';

/**
 * SoundEngine: DMG-01 (Game Boy) style 4-channel Web Audio API synthesizer
 * CH1: Pulse 1 (Melody, selectable duty 0.125 / 0.25 / 0.50)
 * CH2: Pulse 2 (Harmony / Arpeggio, selectable duty)
 * CH3: Wave (32-step rounded crunchy bass via PeriodicWave)
 * CH4: Noise / Drums (Kick triangle sweep + LFSR-style noise snare / hi-hat)
 */
const SoundEngine = (() => {
  const MUTE_STORAGE_KEY = 'factor_x_sound_muted_v1';
  const NOTE_INDEX = {
    C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4,
    F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9,
    'A#': 10, Bb: 10, B: 11
  };

  function parseSeq(str) {
    return str.replace(/\//g, ' ').trim().split(/\s+/).filter(Boolean);
  }

  function noteToFreq(note) {
    if (!note || note === '.') return 0;
    const m = note.match(/^([A-G][#b]?)(-?\d)$/);
    if (!m) return 0;
    const semitone = NOTE_INDEX[m[1]];
    if (semitone === undefined) return 0;
    const midi = (Number(m[2]) + 1) * 12 + semitone;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  const TRACKS = {
    easy: {
      name: 'EASY',
      bpm: 118,
      leadDuty: 0.50,
      harmDuty: 0.25,
      ch1: parseSeq('C5 . . . D5 . F5 . A5 . . . G5 . F5 . / D5 . . . F5 . A5 . G5 . . . F5 . D5 . / Bb4 . . . D5 . G5 . F5 . . . D5 . Bb4 . / C5 . E5 . G5 . . . E5 . D5 . C5 . . .'),
      ch2: parseSeq('A4 . . . F4 . . . C5 . . . A4 . . . / F4 . . . D4 . . . A4 . . . F4 . . . / D4 . . . G4 . . . Bb4 . . . G4 . . . / E4 . . . G4 . . . Bb4 . . . G4 . E4 .'),
      ch3: parseSeq('F3 . . . C3 . . . F3 . A3 . G3 . . . / D3 . . . A2 . . . D3 . F3 . E3 . . . / G2 . . . D3 . . . G2 . Bb2 . D3 . . . / C3 . . . G2 . . . C3 . E3 . G3 . . .'),
      ch4: parseSeq('K . H . . . H . S . H . . . H . / K . H . . . H . S . H . . . H . / K . H . . . H . S . H . . . H . / K . H . . . H . S . H . S . H .')
    },
    normal: {
      name: 'NORMAL',
      bpm: 138,
      leadDuty: 0.25,
      harmDuty: 0.50,
      ch1: parseSeq('D5 . F5 . A5 . G5 . F5 . E5 . D5 . A4 . / Bb4 . D5 . F5 . G5 . A5 . F5 . D5 . Bb4 . / C5 . E5 . G5 . F5 . E5 . D5 . C5 . G4 . / A4 . C#5 . E5 . A5 . G5 . E5 . C#5 . E5 .'),
      ch2: parseSeq('A4 . D5 . F4 . D5 . A4 . D5 . F4 . D5 . / F4 . Bb4 . D4 . Bb4 . F4 . Bb4 . D4 . Bb4 . / G4 . C5 . E4 . C5 . G4 . C5 . E4 . C5 . / E4 . A4 . C#4 . A4 . E4 . A4 . G4 . E4 .'),
      ch3: parseSeq('D3 . D2 . D3 . D2 . D3 . D2 . F3 . E3 . / Bb2 . Bb1 . Bb2 . Bb1 . Bb2 . Bb1 . D3 . C3 . / C3 . C2 . C3 . C2 . C3 . C2 . E3 . D3 . / A2 . A1 . A2 . A1 . C#3 . E3 . G3 . E3 .'),
      ch4: parseSeq('K . H . S . H . K . H . S . H . / K . H . S . H . K . K . S . H . / K . H . S . H . K . H . S . H . / K . H . S . H . K . S . S . O .')
    },
    hard: {
      name: 'HARD',
      bpm: 160,
      leadDuty: 0.125,
      harmDuty: 0.25,
      ch1: parseSeq('E5 . G5 B5 . B5 A5 G5 F#5 . G5 E5 . B4 E5 . / G5 . C6 B5 . A5 G5 E5 G5 . E5 C5 . E5 G5 . / F#5 . A5 D6 . C6 B5 A5 G5 . F#5 D5 . F#5 A5 . / B5 . D#6 F#6 . E6 D#6 B5 A5 . F#5 D#5 B4 . F#5 .'),
      ch2: parseSeq('E4 G4 B4 E5 E4 G4 B4 E5 E4 G4 B4 E5 E4 G4 B4 E5 / C4 E4 G4 C5 C4 E4 G4 C5 C4 E4 G4 C5 C4 E4 G4 C5 / D4 F#4 A4 D5 D4 F#4 A4 D5 D4 F#4 A4 D5 D4 F#4 A4 D5 / B3 D#4 F#4 B4 B3 D#4 F#4 B4 B3 D#4 F#4 A4 B3 D#4 F#4 B4'),
      ch3: parseSeq('E3 E2 E3 E2 E3 E2 G3 F#3 E3 E2 E3 E2 B2 D3 E3 G3 / C3 C2 C3 C2 C3 C2 E3 D3 C3 C2 C3 C2 G2 B2 C3 E3 / D3 D2 D3 D2 D3 D2 F#3 E3 D3 D2 D3 D2 A2 C3 D3 F#3 / B2 B1 B2 B1 B2 B1 D#3 F#3 B2 B1 D#3 F#3 A3 F#3 D#3 B2'),
      ch4: parseSeq('K H H H S H K H K H H H S H O H / K H K H S H H H K H H H S H O H / K H H H S H K H K H K H S H H H / K H K H S H S H K S S H S S O O')
    },
    extreme: {
      name: 'EXTREME',
      bpm: 184,
      leadDuty: 0.125,
      harmDuty: 0.125,
      ch1: parseSeq('C#6 . G#5 E5 C#5 . G#5 C#6 B5 . G#5 E5 C#5 E5 G#5 . / D6 . A5 F#5 D5 . A5 D6 C#6 . A5 F#5 D5 F#5 A5 . / E6 . C#6 A5 E5 . A5 C#6 B5 . A5 E5 C#5 E5 A5 . / G#5 C6 D#6 G#6 . F#6 D#6 C6 G#5 . C6 D#6 F#6 D#6 C6 G#5'),
      ch2: parseSeq('C#4 E4 G#4 C#5 C#4 E4 G#4 C#5 C#4 E4 G#4 C#5 C#4 E4 G#4 C#5 / D4 F#4 A4 D5 D4 F#4 A4 D5 D4 F#4 A4 D5 D4 F#4 A4 D5 / A3 C#4 E4 A4 A3 C#4 E4 A4 A3 C#4 E4 A4 A3 C#4 E4 A4 / G#3 C4 D#4 F#4 G#3 C4 D#4 F#4 G#4 F#4 D#4 C4 G#3 C4 D#4 F#4'),
      ch3: parseSeq('C#3 C#2 C#3 C#2 C#3 C#2 G#2 B2 C#3 C#2 E3 C#3 G#2 B2 C#3 E3 / D3 D2 D3 D2 D3 D2 A2 C3 D3 D2 F#3 D3 A2 C3 D3 F#3 / A2 A1 A2 A1 A2 A1 E2 G#2 A2 A1 C#3 A2 E2 G#2 A2 C#3 / G#2 G#1 G#2 G#1 G#2 C3 D#3 F#3 G#2 C3 D#3 F#3 G#3 F#3 D#3 C3'),
      ch4: parseSeq('K H K H S H K H K K H H S H O H / K H K H S H K H K H K H S H S H / K K H H S H K H K H K H S H O H / K S K H S S K H K S S S S S O O')
    }
  };

  let ctx = null;
  let masterGain = null;
  let pulseWaves = {};
  let waveBass = null;
  let noiseBuffer = null;

  let muted = false;
  try {
    muted = localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch (e) {}

  let isPlaying = false;
  let currentTrackKey = 'easy';
  let currentStep = 0;
  let nextNoteTime = 0;
  let schedulerTimer = null;
  let resumeOnVisible = false;

  const LOOKAHEAD = 0.12;      // seconds
  const SCHEDULE_INTERVAL = 25; // ms

  function buildPulseWave(context, duty) {
    const harmonics = 32;
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    for (let n = 1; n <= harmonics; n++) {
      real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
    }
    return context.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function buildWaveBass(context) {
    // 32-step rounded crunchy DMG-01 CH3 waveform (quantized 4-bit feel)
    const N = 32;
    const samples = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const phase = (i / N) * Math.PI * 2;
      const raw = 0.72 * Math.sin(phase) + 0.34 * Math.sin(phase * 2) + 0.16 * Math.sin(phase * 3);
      const clamped = Math.max(-1, Math.min(1, raw));
      // 4-bit (16-level) quantization
      samples[i] = Math.round(((clamped + 1) * 0.5) * 15) / 7.5 - 1;
    }
    const H = 16;
    const real = new Float32Array(H + 1);
    const imag = new Float32Array(H + 1);
    for (let k = 1; k <= H; k++) {
      let re = 0;
      let im = 0;
      for (let n = 0; n < N; n++) {
        const angle = (2 * Math.PI * k * n) / N;
        re += samples[n] * Math.cos(angle);
        im -= samples[n] * Math.sin(angle);
      }
      real[k] = (2 * re) / N;
      imag[k] = (2 * im) / N;
    }
    return context.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function buildLfsrNoiseBuffer(context) {
    const length = context.sampleRate * 1.0;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    // 15-bit LFSR mimicking DMG-01 CH4
    let lfsr = 0x7fff;
    const stepSamples = 2; // slight crunch
    let val = 1;
    for (let i = 0; i < length; i++) {
      if (i % stepSamples === 0) {
        const bit = ((lfsr >> 0) ^ (lfsr >> 1)) & 1;
        lfsr = (lfsr >> 1) | (bit << 14);
        val = (lfsr & 1) ? 1.0 : -1.0;
      }
      data[i] = val * 0.5;
    }
    return buffer;
  }

  function ensureContext() {
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.value = muted ? 0 : 0.45;
        masterGain.connect(ctx.destination);

        pulseWaves[0.125] = buildPulseWave(ctx, 0.125);
        pulseWaves[0.25] = buildPulseWave(ctx, 0.25);
        pulseWaves[0.50] = buildPulseWave(ctx, 0.50);
        waveBass = buildWaveBass(ctx);
        noiseBuffer = buildLfsrNoiseBuffer(ctx);
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch (e) {
      return null;
    }
  }

  function playPulseNote(freq, duty, time, duration, volume, slideToFreq = 0) {
    if (!ctx || freq <= 0) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.setPeriodicWave(pulseWaves[duty] || pulseWaves[0.25]);
    osc.frequency.setValueAtTime(freq, time);
    if (slideToFreq > 0) {
      osc.frequency.exponentialRampToValueAtTime(slideToFreq, time + duration);
    }
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(time);
    osc.stop(time + duration + 0.01);
  }

  function playWaveBassNote(freq, time, duration, volume) {
    if (!ctx || freq <= 0 || !waveBass) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.setPeriodicWave(waveBass);
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.008);
    gain.gain.setValueAtTime(volume * 0.85, time + duration * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(time);
    osc.stop(time + duration + 0.01);
  }

  function playKick(time) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.09);
    gain.gain.setValueAtTime(0.32, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(time);
    osc.stop(time + 0.12);
  }

  function playNoiseHit(time, duration, filterFreq, q, volume, filterType = 'highpass') {
    if (!ctx || !noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, time);
    filter.Q.setValueAtTime(q, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    src.start(time);
    src.stop(time + duration + 0.01);
  }

  function scheduleStep(stepIndex, time) {
    const track = TRACKS[currentTrackKey] || TRACKS.easy;
    const stepSec = 60 / track.bpm / 4; // 16th note

    const n1 = track.ch1[stepIndex];
    if (n1 && n1 !== '.') playPulseNote(noteToFreq(n1), track.leadDuty, time, stepSec * 1.4, 0.12);

    const n2 = track.ch2[stepIndex];
    if (n2 && n2 !== '.') playPulseNote(noteToFreq(n2), track.harmDuty, time, stepSec * 1.2, 0.075);

    const n3 = track.ch3[stepIndex];
    if (n3 && n3 !== '.') playWaveBassNote(noteToFreq(n3), time, stepSec * 1.45, 0.16);

    const d4 = track.ch4[stepIndex];
    if (d4 === 'K') playKick(time);
    else if (d4 === 'S') playNoiseHit(time, 0.11, 1400, 1.2, 0.18, 'bandpass');
    else if (d4 === 'H') playNoiseHit(time, 0.035, 6500, 0.7, 0.08, 'highpass');
    else if (d4 === 'O') playNoiseHit(time, 0.13, 5200, 0.6, 0.09, 'highpass');
  }

  function scheduler() {
    if (!isPlaying || !ctx) return;
    const track = TRACKS[currentTrackKey] || TRACKS.easy;
    const stepSec = 60 / track.bpm / 4;
    while (nextNoteTime < ctx.currentTime + LOOKAHEAD) {
      scheduleStep(currentStep, nextNoteTime);
      nextNoteTime += stepSec;
      currentStep = (currentStep + 1) % 64;
    }
  }

  function start(trackKey, fromStart = false) {
    const context = ensureContext();
    if (trackKey && TRACKS[trackKey]) currentTrackKey = trackKey;
    if (fromStart) currentStep = 0;
    if (!context) return;
    if (masterGain) masterGain.gain.setValueAtTime(muted ? 0 : 0.45, context.currentTime);
    if (!isPlaying) {
      isPlaying = true;
      nextNoteTime = context.currentTime + 0.03;
      if (schedulerTimer) clearInterval(schedulerTimer);
      schedulerTimer = setInterval(scheduler, SCHEDULE_INTERVAL);
    }
  }

  function pause() {
    isPlaying = false;
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
  }

  function stop() {
    pause();
    currentStep = 0;
  }

  function setTrack(trackKey) {
    if (!TRACKS[trackKey] || trackKey === currentTrackKey) return;
    currentTrackKey = trackKey;
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    try { localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0'); } catch (e) {}
    if (ctx && masterGain) {
      masterGain.gain.setValueAtTime(muted ? 0 : 0.45, ctx.currentTime);
    }
    return muted;
  }

  function toggleMute() {
    ensureContext();
    return setMuted(!muted);
  }

  function isMuted() {
    return muted;
  }

  // SFX
  function playSfx(type) {
    if (muted) return;
    const context = ensureContext();
    if (!context) return;
    const now = context.currentTime;

    if (type === 'buy') {
      playPulseNote(noteToFreq('C5'), 0.25, now, 0.06, 0.16);
      playPulseNote(noteToFreq('G5'), 0.25, now + 0.055, 0.09, 0.16);
    } else if (type === 'sell') {
      playPulseNote(noteToFreq('G5'), 0.25, now, 0.06, 0.16);
      playPulseNote(noteToFreq('D5'), 0.25, now + 0.055, 0.09, 0.16);
    } else if (type === 'profit') {
      ['C5', 'E5', 'G5', 'C6'].forEach((n, idx) => {
        playPulseNote(noteToFreq(n), 0.25, now + idx * 0.055, 0.11, 0.15);
      });
    } else if (type === 'crash') {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.setPeriodicWave(pulseWaves[0.125]);
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.28);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.31);
      playNoiseHit(now, 0.22, 1100, 0.9, 0.22, 'bandpass');
    }
  }

  // Unlock AudioContext on first user gesture
  function unlockOnGesture() {
    ensureContext();
    window.removeEventListener('pointerdown', unlockOnGesture);
    window.removeEventListener('keydown', unlockOnGesture);
  }
  window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
  window.addEventListener('keydown', unlockOnGesture, { passive: true });

  // Pause BGM when tab is hidden, resume when visible
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (isPlaying) {
        resumeOnVisible = true;
        pause();
      }
    } else if (resumeOnVisible) {
      resumeOnVisible = false;
      if (!muted) start(currentTrackKey, false);
    }
  });

  // Result Jingle ①: Even (P&L === 0)
  function playResultEven() {
    if (muted) return;
    const context = ensureContext();
    if (!context) return;
    const t = context.currentTime + 0.02;

    // CH1 (duty: 0.5)
    playPulseNote(noteToFreq('G4'), 0.5, t + 0.00, 0.14, 0.28);
    playPulseNote(noteToFreq('G4'), 0.5, t + 0.15, 0.12, 0.22);
    playPulseNote(noteToFreq('A4'), 0.5, t + 0.30, 0.14, 0.24);
    playPulseNote(noteToFreq('G4'), 0.5, t + 0.46, 0.46, 0.26);

    // CH3 (Wave Bass)
    playWaveBassNote(noteToFreq('C3'), t + 0.00, 0.28, 0.24);
    playWaveBassNote(noteToFreq('D3'), t + 0.30, 0.14, 0.22);
    playWaveBassNote(noteToFreq('C3'), t + 0.46, 0.44, 0.24);
  }

  // Result Jingle ②: Loss (P&L < 0)
  function playResultLoss() {
    if (muted) return;
    const context = ensureContext();
    if (!context) return;
    const t = context.currentTime + 0.02;

    // CH1
    playPulseNote(noteToFreq('Eb5'), 0.25, t + 0.00, 0.19, 0.28);
    playPulseNote(noteToFreq('D5'),  0.25, t + 0.20, 0.19, 0.28);
    playPulseNote(noteToFreq('C#5'), 0.25, t + 0.40, 0.19, 0.27);
    playPulseNote(noteToFreq('C5'),  0.125, t + 0.60, 0.72, 0.30, noteToFreq('A4'));

    // CH2 (duty: 0.5)
    playPulseNote(noteToFreq('C5'),  0.5, t + 0.00, 0.19, 0.14);
    playPulseNote(noteToFreq('B4'),  0.5, t + 0.20, 0.19, 0.14);
    playPulseNote(noteToFreq('Bb4'), 0.5, t + 0.40, 0.19, 0.14);
    playPulseNote(noteToFreq('G4'),  0.5, t + 0.60, 0.68, 0.14, noteToFreq('E4'));

    // CH3 (Wave Bass)
    playWaveBassNote(noteToFreq('C3'), t + 0.00, 0.38, 0.32);
    playWaveBassNote(noteToFreq('G2'), t + 0.40, 0.20, 0.30);
    playWaveBassNote(noteToFreq('C2'), t + 0.60, 0.66, 0.36);

    // CH4 (Noise / highpass 1200Hz)
    playNoiseHit(t + 0.60, 0.16, 1200, 0.7, 0.20, 'highpass');
  }

  // Result Jingle ③: Profit (P&L > 0)
  function playResultProfit() {
    if (muted) return;
    const context = ensureContext();
    if (!context) return;
    const t = context.currentTime + 0.02;

    // CH1 (duty: 0.25, vol 0.28)
    playPulseNote(noteToFreq('C5'), 0.25, t + 0.00, 0.09, 0.28);
    playPulseNote(noteToFreq('E5'), 0.25, t + 0.09, 0.09, 0.28);
    playPulseNote(noteToFreq('G5'), 0.25, t + 0.18, 0.09, 0.28);
    playPulseNote(noteToFreq('C6'), 0.25, t + 0.27, 0.18, 0.28);
    playPulseNote(noteToFreq('G5'), 0.25, t + 0.46, 0.10, 0.28);
    playPulseNote(noteToFreq('C6'), 0.25, t + 0.57, 0.64, 0.28);

    // CH2 (duty: 0.5, vol 0.18)
    playPulseNote(noteToFreq('E5'), 0.5, t + 0.27, 0.18, 0.18);
    playPulseNote(noteToFreq('D5'), 0.5, t + 0.46, 0.10, 0.18);
    playPulseNote(noteToFreq('E5'), 0.5, t + 0.57, 0.62, 0.18);

    // CH3 (Wave Bass)
    playWaveBassNote(noteToFreq('C3'), t + 0.00, 0.26, 0.28);
    playWaveBassNote(noteToFreq('G2'), t + 0.27, 0.18, 0.28);
    playWaveBassNote(noteToFreq('G3'), t + 0.46, 0.10, 0.28);
    playWaveBassNote(noteToFreq('C3'), t + 0.57, 0.60, 0.34);

    // CH4 (Noise / highpass)
    playNoiseHit(t + 0.27, 0.06, 4800, 0.7, 0.12, 'highpass');
    playNoiseHit(t + 0.57, 0.14, 3600, 0.7, 0.16, 'highpass');
  }

  // Dedicated Forced Liquidation (Loss-Cut) SFX (~1.84s, melancholic retro game-over melody)
  function playLossCut() {
    if (muted) return;
    const context = ensureContext();
    if (!context) return;
    const t = context.currentTime + 0.02;

    // CH1 (Lead Pulse: descending deflated arcade phrase)
    playPulseNote(noteToFreq('G5'),  0.25,  t + 0.00, 0.20, 0.28);
    playPulseNote(noteToFreq('F#5'), 0.25,  t + 0.22, 0.20, 0.26);
    playPulseNote(noteToFreq('F5'),  0.25,  t + 0.44, 0.20, 0.25);
    playPulseNote(noteToFreq('E5'),  0.25,  t + 0.66, 0.24, 0.24);
    playPulseNote(noteToFreq('C5'),  0.125, t + 0.92, 0.26, 0.24, noteToFreq('Bb4'));
    playPulseNote(noteToFreq('A4'),  0.125, t + 1.22, 0.62, 0.26, noteToFreq('F4'));

    // CH2 (Harmony Pulse: drooping minor/diminished pad)
    playPulseNote(noteToFreq('C5'),  0.5, t + 0.00, 0.20, 0.13);
    playPulseNote(noteToFreq('B4'),  0.5, t + 0.22, 0.20, 0.12);
    playPulseNote(noteToFreq('Bb4'), 0.5, t + 0.44, 0.20, 0.12);
    playPulseNote(noteToFreq('A4'),  0.5, t + 0.66, 0.24, 0.11);
    playPulseNote(noteToFreq('G4'),  0.5, t + 0.92, 0.26, 0.11, noteToFreq('F4'));
    playPulseNote(noteToFreq('F4'),  0.5, t + 1.22, 0.60, 0.12, noteToFreq('C4'));

    // CH3 (Wave Bass: heavy sinking cadence)
    playWaveBassNote(noteToFreq('F3'), t + 0.00, 0.42, 0.26);
    playWaveBassNote(noteToFreq('D3'), t + 0.44, 0.46, 0.26);
    playWaveBassNote(noteToFreq('C3'), t + 0.92, 0.28, 0.28);
    playWaveBassNote(noteToFreq('F2'), t + 1.22, 0.62, 0.32);

    // CH4 (Noise: brief alert crackle + defeated exhale)
    playNoiseHit(t + 0.00, 0.09, 2400, 0.8, 0.14, 'highpass');
    playNoiseHit(t + 1.22, 0.22,  900, 0.7, 0.14, 'highpass');
  }

  return Object.freeze({
    TRACKS,
    ensureContext,
    start,
    pause,
    stop,
    setTrack,
    setMuted,
    toggleMute,
    isMuted,
    playSfx,
    playLossCut,
    playResultEven,
    playResultLoss,
    playResultProfit
  });
})();
