// Whisper (transformers.js) 음성 인식 워커 — 처음 실행 시 모델을 내려받아 브라우저에 캐시합니다.
const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';

let lib = null;
let asr = null;
let loadedModel = '';

async function hasWebGPU() {
  try {
    return !!(self.navigator?.gpu && (await self.navigator.gpu.requestAdapter()));
  } catch {
    return false;
  }
}

async function load(model, id) {
  if (!lib) lib = await import(TRANSFORMERS_URL);
  if (asr && loadedModel === model) return;
  const progress_callback = (p) => {
    if (p.status === 'progress') self.postMessage({ id, type: 'progress', data: { file: p.file, progress: p.progress } });
  };
  self.postMessage({ id, type: 'status', data: '모델 불러오는 중… (처음 한 번만 다운로드)' });
  const gpu = await hasWebGPU();
  try {
    asr = await lib.pipeline('automatic-speech-recognition', model, gpu
      ? { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, progress_callback }
      : { device: 'wasm', dtype: 'q8', progress_callback });
  } catch (err) {
    if (!gpu) throw err;
    asr = await lib.pipeline('automatic-speech-recognition', model, { device: 'wasm', dtype: 'q8', progress_callback });
  }
  loadedModel = model;
}

self.onmessage = async (e) => {
  const { id, audio, model, language } = e.data;
  try {
    await load(model, id);
    self.postMessage({ id, type: 'status', data: '음성 인식 중…' });
    const out = await asr(audio, {
      language,
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
    });
    const chunks = out.chunks && out.chunks.length ? out.chunks : [{ text: out.text, timestamp: [0, audio.length / 16000] }];
    self.postMessage({ id, type: 'result', data: chunks });
  } catch (err) {
    self.postMessage({ id, type: 'error', data: String(err?.message || err) });
  }
};
