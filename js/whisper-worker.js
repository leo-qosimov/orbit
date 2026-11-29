// Runs OpenAI's open-source Whisper model in your browser with transformers.js.
// Audio never leaves your device. The model downloads once, then it is cached.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

env.allowLocalModels = false;

let asr = null;
let loadedModel = null;

async function load(model) {
  if (asr && loadedModel === model) return asr;
  const progress = (p) => {
    if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', file: p.file, progress: p.loaded / p.total });
  };
  const gpu = 'gpu' in self.navigator && (await self.navigator.gpu.requestAdapter().catch(() => null));
  try {
    asr = await pipeline('automatic-speech-recognition', model, gpu
      ? { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, progress_callback: progress }
      : { device: 'wasm', dtype: 'q8', progress_callback: progress });
  } catch (e) {
    asr = await pipeline('automatic-speech-recognition', model, { device: 'wasm', dtype: 'q8', progress_callback: progress });
  }
  loadedModel = model;
  return asr;
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      await load(data.model);
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'transcribe') {
      const run = await load(data.model);
      self.postMessage({ type: 'ready' });
      const out = await run(data.audio, { chunk_length_s: 30, stride_length_s: 5, language: data.language || 'english', task: 'transcribe' });
      self.postMessage({ type: 'result', text: (out.text || '').trim() });
    }
  } catch (e) {
    self.postMessage({ type: 'error', message: e?.message || String(e) });
  }
};
