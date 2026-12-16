import type { SynthParams } from './tts/types';

const MAX_RESPONSE = 5 * 1024 * 1024;
const MAX_OUTPUT = 64 * 1024 * 1024;
const MAX_SECONDS = 120 * 60;

// 화면과 진행률은 원문 문단을 유지하고 합성 요청만 짧게 나눈다.
export function speechParts(text: string): string[] {
  const parts: string[] = [];
  while (text.length > 60) {
    let end = 60;
    if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    const prefix = text.slice(0, end);
    const boundary = Math.max(...['。','？','！','，','；','.', '?','!',',',' '].map(c => prefix.lastIndexOf(c)));
    if (boundary >= 29) end = boundary + 1;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  if (text) parts.push(text);
  return parts;
}

export function webLimit(texts: string[]) {
  if (texts.length > 500) return 'paragraphs';
  if (texts.reduce((n, text) => n + text.length, 0) > 100000) return 'characters';
  if (texts.reduce((n, text) => n + speechParts(text).length, 0) > 900) return 'requests';
  return null;
}

async function readAudio(response: Response, signal: AbortSignal): Promise<ArrayBuffer> {
  if (!response.ok || !response.headers.get('content-type')?.includes('audio/mpeg') || !response.body) throw new Error('audio-unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE) throw new Error('audio-too-large');
      chunks.push(value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  if (!size) throw new Error('audio-empty');
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
  return joined.buffer;
}

export async function createWebMp3(params: SynthParams[], gapMs: number, signal: AbortSignal, onProgress: (n: number) => void): Promise<Blob> {
  const limit = webLimit(params.map(p => p.text));
  if (limit || !params.length) throw new Error(limit ?? 'empty');
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  signal.throwIfAborted();
  const context = new AudioContext({ sampleRate: 44100 });
  const outputs: Blob[] = [];
  let batch: Uint8Array[] = [];
  let outputSize = 0;
  let sampleCount = 0;
  try {
    const rate = context.sampleRate;
    if (![32000, 44100, 48000].includes(rate)) throw new Error('unsupported-sample-rate');
    const encoder = new Mp3Encoder(1, rate, 64);
    const add = (bytes: Uint8Array) => {
      if (!bytes.length) return;
      outputSize += bytes.length;
      if (outputSize > MAX_OUTPUT) throw new Error('output-too-large');
      batch.push(new Uint8Array(bytes));
      if (batch.length >= 1024) {
        outputs.push(new Blob(batch));
        batch = [];
      }
    };
    const encode = async (samples: Float32Array | null, length: number) => {
      sampleCount += length;
      if (sampleCount > MAX_SECONDS * rate) throw new Error('audio-too-long');
      for (let start = 0; start < length; start += 1152) {
        signal.throwIfAborted();
        const count = Math.min(1152, length - start);
        const pcm = new Int16Array(count);
        if (samples) for (let j = 0; j < count; j++) {
          const value = Math.max(-1, Math.min(1, samples[start + j]));
          pcm[j] = value < 0 ? value * 32768 : value * 32767;
        }
        add(encoder.encodeBuffer(pcm));
        if (start % (1152 * 64) === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    };
    const encodePart = async (part: SynthParams) => {
      signal.throwIfAborted();
      const request = new AbortController();
      const cancelRequest = () => request.abort();
      signal.addEventListener('abort', cancelRequest, { once: true });
      const timeout = setTimeout(cancelRequest, 30000);
      let data: ArrayBuffer;
      try {
        const response = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...part, mp3Export: true }), signal: request.signal });
        data = await readAudio(response, request.signal);
      } finally { clearTimeout(timeout); signal.removeEventListener('abort', cancelRequest); }
      signal.throwIfAborted();
      const audio = await context.decodeAudioData(data);
      signal.throwIfAborted();
      if (audio.duration > 300 || audio.sampleRate !== rate || !audio.numberOfChannels) throw new Error('audio-invalid');
      const mono = new Float32Array(audio.length);
      for (let c = 0; c < audio.numberOfChannels; c++) {
        const channel = audio.getChannelData(c);
        for (let j = 0; j < mono.length; j++) mono[j] += channel[j] / audio.numberOfChannels;
      }
      await encode(mono, mono.length);
    };
    for (let i = 0; i < params.length; i++) {
      for (const text of speechParts(params[i].text)) {
        if (text.trim()) await encodePart({ ...params[i], text });
      }
      if (i < params.length - 1 && gapMs) await encode(null, Math.round(rate * gapMs / 1000));
      onProgress(i + 1);
    }
    signal.throwIfAborted();
    add(encoder.flush());
    signal.throwIfAborted();
    if (!outputSize) throw new Error('audio-empty');
    if (batch.length) outputs.push(new Blob(batch));
    return new Blob(outputs, { type: 'audio/mpeg' });
  } finally { await context.close().catch(() => {}); }
}
