import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createWebMp3, speechParts, webLimit } from '../webMp3';

const ffmpeg = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].find(existsSync);
const params = { text: '你好', voiceId: 'zh-CN-XiaoxiaoNeural', rate: '+0%', pitch: '+0%' };
let calls = 0;
class FakeAudioContext {
  sampleRate = 44100;
  async decodeAudioData() {
    const frequency = ++calls === 1 ? 440 : 880;
    const samples = new Float32Array(44100 / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(2 * Math.PI * frequency * i / this.sampleRate) * 0.5;
    return { duration: 0.5, sampleRate: this.sampleRate, numberOfChannels: 1, length: samples.length, getChannelData: () => samples };
  }
  async close() {}
}
afterEach(() => { vi.unstubAllGlobals(); calls = 0; });

describe('웹 MP3', () => {
  it('이전 상한을 넘는 문단을 손실 없이 나누고 새 상한은 전송 전 차단한다', async () => {
    const long = '好'.repeat(299) + '𠀀' + '你好。'.repeat(700);
    const parts = speechParts(long);
    expect(parts.join('')).toBe(long);
    expect(parts.every(p => p.length <= 60 && !/[\uD800-\uDBFF]$/.test(p))).toBe(true);
    expect(webLimit([long, ...Array(100).fill('你好'.repeat(110))])).toBeNull();
    expect(webLimit(Array(501).fill('你好'))).toBe('paragraphs');
    expect(webLimit(['中'.repeat(100001)])).toBe('characters');
    const many = ['好'.repeat(150).concat('。').repeat(650), ...Array(499).fill('你好')];
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    await expect(createWebMp3(many.map(text => ({ ...params, text })), 0, new AbortController().signal, vi.fn())).rejects.toThrow('requests');
    expect(request).not.toHaveBeenCalled();
  });
  it('긴 문단 내부에는 간격 없이 합성하고 문단 완료만 집계한다', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/mpeg' } }));
    vi.stubGlobal('fetch', fetchMock);
    const progress = vi.fn();
    const result = await createWebMp3([{ ...params, text: '好'.repeat(2101) }], 4000, new AbortController().signal, progress);
    expect(fetchMock).toHaveBeenCalledTimes(36);
    expect(progress).toHaveBeenCalledTimes(1);
    expect(result.size).toBeLessThan(150000);
  });
  it.skipIf(!ffmpeg)('두 음성과 간격을 순서대로 인코딩하고 디코딩할 수 있다', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'audio/mpeg' } })));
    const progress: number[] = [];
    const result = await createWebMp3([params, params], 500, new AbortController().signal, n => progress.push(n));
    const pcm = execFileSync(ffmpeg!, ['-v', 'error', '-i', 'pipe:0', '-f', 's16le', '-ac', '1', '-ar', '44100', 'pipe:1'], { input: Buffer.from(await result.arrayBuffer()) });
    const volume = (start: number, end: number) => {
      let sum = 0;
      for (let i = start * 44100; i < end * 44100; i++) sum += Math.abs(pcm.readInt16LE(Math.floor(i) * 2));
      return sum / ((end - start) * 44100);
    };
    expect(pcm.length / 2 / 44100).toBeGreaterThan(1.48);
    expect(volume(0.1, 0.4)).toBeGreaterThan(1000);
    expect(volume(0.65, 0.85)).toBeLessThan(100);
    expect(volume(1.1, 1.4)).toBeGreaterThan(1000);
    expect(progress).toEqual([1, 2]);
  });
  it('제한보다 큰 음성 응답은 디코딩하거나 다음 문장을 요청하지 않는다', async () => {
    const decode = vi.spyOn(FakeAudioContext.prototype, 'decodeAudioData');
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const fetchMock = vi.fn(async () => new Response(new Uint8Array(5 * 1024 * 1024 + 1), { headers: { 'content-type': 'audio/mpeg' } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(createWebMp3([params, params], 0, new AbortController().signal, () => {})).rejects.toThrow('audio-too-large');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(decode).not.toHaveBeenCalled();
    decode.mockRestore();
  });
  it('합성 중 취소하면 이후 요청을 하지 않는다', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const abort = new AbortController();
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/mpeg' } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(createWebMp3([params, params], 0, abort.signal, () => abort.abort())).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
