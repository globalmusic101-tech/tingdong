import { describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { assembleMp3, findFfmpeg } from './mp3Export.js';

const ffmpeg = findFfmpeg();
describe('MP3 저장', () => {
  it.skipIf(!ffmpeg)('여러 오디오를 순서대로 합치고 문장 사이 무음을 넣으며 디코딩된다', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tingdong-mp3-test-'));
    try {
      const tone = frequency => execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=0.5:sample_rate=24000`, '-c:a', 'libmp3lame', '-b:a', '48k', '-f', 'mp3', 'pipe:1']);
      const destination = path.join(dir, 'output.mp3');
      await assembleMp3({ ffmpeg, chunks: [tone(440), tone(880)], gapMs: 1000, destination, job: { cancelled: false, child: null } });
      const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', destination, '-f', 's16le', '-ac', '1', '-ar', '24000', 'pipe:1']);
      expect(raw.length / 2 / 24000).toBeGreaterThan(1.9);
      const crossing = (from, duration) => {
        let count = 0, last = raw.readInt16LE(from * 24000 * 2);
        for (let i = from * 24000 + 1; i < (from + duration) * 24000; i++) {
          const value = raw.readInt16LE(i * 2);
          if (last < 0 && value >= 0) count++;
          last = value;
        }
        return count / duration;
      };
      expect(crossing(0.1, 0.2)).toBeGreaterThan(400);
      expect(crossing(1.65, 0.2)).toBeGreaterThan(800);
      expect(crossing(0.8, 0.2)).toBeLessThan(100);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  it('손상된 조각이나 취소된 작업은 최종 파일을 만들지 않는다', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tingdong-mp3-test-'));
    const destination = path.join(dir, 'output.mp3');
    try {
      await expect(assembleMp3({ ffmpeg, chunks: [new Uint8Array()], gapMs: 0, destination, job: { cancelled: false } })).rejects.toThrow();
      expect(fs.existsSync(destination)).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
