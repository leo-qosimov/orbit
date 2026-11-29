// Voice input. Two engines:
//  - whisper: records, then transcribes on your device with open-source Whisper
//  - browser: the browser's built-in speech recognition, with live words
// Both feed a live mic level to the orb so it moves with your voice.

let worker = null;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./whisper-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => { for (const fn of pending.values()) fn(data); };
  worker.onerror = (e) => { for (const fn of pending.values()) fn({ type: 'error', message: e.message || 'Voice model failed to load.' }); };
  return worker;
}

export const browserSpeechAvailable = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export function preloadWhisper(model, onProgress) {
  const w = getWorker();
  return new Promise((resolve, reject) => {
    const key = Symbol();
    pending.set(key, (d) => {
      if (d.type === 'progress') onProgress?.(d.progress, d.file);
      if (d.type === 'ready') { pending.delete(key); resolve(); }
      if (d.type === 'error') { pending.delete(key); reject(new Error(d.message)); }
    });
    w.postMessage({ type: 'load', model });
  });
}

export class Voice {
  constructor({ engine = 'whisper', model, onPartial, onFinal, onState, onProgress, onError }) {
    this.engine = engine === 'browser' && browserSpeechAvailable() ? 'browser' : 'whisper';
    this.model = model;
    this.cb = { onPartial, onFinal, onState, onProgress, onError };
    this.state = 'idle';
    this.levelValue = 0;
    this.level = () => this.levelValue;
  }
  set(state) { this.state = state; this.cb.onState?.(state); }

  async start() {
    if (this.state !== 'idle') return;
    this.set('starting');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      this.set('idle');
      this.cb.onError?.('Orbit needs microphone access to listen. Allow it in the browser and try again.');
      return;
    }
    this.meter();
    if (this.engine === 'browser') this.startBrowser();
    else this.startWhisper();
  }

  meter() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ac = new AC();
    const src = this.ac.createMediaStreamSource(this.stream);
    const an = this.ac.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    const tick = () => {
      if (!this.ac) return;
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
      this.levelValue = Math.min(1, Math.sqrt(sum / buf.length) * 4.2);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  startWhisper() {
    this.chunks = [];
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
    this.rec = new MediaRecorder(this.stream, type ? { mimeType: type } : undefined);
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.onstop = () => this.transcribe();
    this.rec.start(250);
    this.set('listening');
    // Warm the model while you talk.
    preloadWhisper(this.model, (p, f) => this.cb.onProgress?.(p, f)).catch(() => {});
  }

  startBrowser() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const r = new SR();
    r.continuous = true; r.interimResults = true; r.lang = navigator.language || 'en-US';
    let finalText = '';
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript + ' ';
        else interim += res[0].transcript;
      }
      this.cb.onPartial?.(interim);
      this.finalText = finalText;
    };
    r.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') this.cb.onError?.(`Browser speech stopped: ${e.error}.`); };
    r.onend = () => { if (this.state === 'listening') this.stop(); };
    this.sr = r;
    this.finalText = '';
    r.start();
    this.set('listening');
  }

  async stop() {
    if (this.state !== 'listening') return;
    if (this.engine === 'browser') {
      this.set('finishing');
      try { this.sr.stop(); } catch {}
      this.release();
      const text = (this.finalText || '').trim();
      this.cb.onPartial?.('');
      this.set('idle');
      if (text) this.cb.onFinal?.(text);
      return;
    }
    this.set('finishing');
    this.rec.stop();
    this.release();
  }

  cancel() {
    if (this.rec && this.rec.state !== 'inactive') { this.rec.onstop = null; this.rec.stop(); }
    try { this.sr?.abort(); } catch {}
    this.release();
    this.cb.onPartial?.('');
    this.set('idle');
  }

  release() {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ac?.close().catch(() => {});
    this.ac = null;
    this.levelValue = 0;
  }

  async transcribe() {
    try {
      const blob = new Blob(this.chunks, { type: this.chunks[0]?.type || 'audio/webm' });
      if (blob.size < 2000) { this.set('idle'); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC({ sampleRate: 16000 });
      const audioBuf = await ctx.decodeAudioData(await blob.arrayBuffer());
      let audio = audioBuf.getChannelData(0);
      if (audioBuf.numberOfChannels > 1) {
        const b = audioBuf.getChannelData(1);
        const m = new Float32Array(audio.length);
        for (let i = 0; i < audio.length; i++) m[i] = (audio[i] + b[i]) / 2;
        audio = m;
      }
      ctx.close().catch(() => {});
      this.set('thinking');
      const text = await new Promise((resolve, reject) => {
        const key = Symbol();
        pending.set(key, (d) => {
          if (d.type === 'progress') this.cb.onProgress?.(d.progress, d.file);
          if (d.type === 'result') { pending.delete(key); resolve(d.text); }
          if (d.type === 'error') { pending.delete(key); reject(new Error(d.message)); }
        });
        const copy = new Float32Array(audio);
        getWorker().postMessage({ type: 'transcribe', audio: copy, model: this.model }, [copy.buffer]);
      });
      this.set('idle');
      if (text) this.cb.onFinal?.(text);
    } catch (e) {
      this.set('idle');
      this.cb.onError?.(`Couldn't transcribe that: ${e.message}. You can switch to browser speech in Settings.`);
    }
  }
}
