import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';

const candidates = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'];
export function findFfmpeg() { return candidates.find(file => { try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; } }); }

export async function assembleMp3({ ffmpeg, chunks, gapMs, destination, job }) {
  if (!ffmpeg || !Array.isArray(chunks) || !chunks.length || chunks.length > 500 || !Number.isInteger(gapMs) || gapMs < 0 || gapMs > 4000 || typeof destination !== 'string') throw new Error('invalid-export');
  let total = 0;
  for (const part of chunks) {
    if (!(part instanceof Uint8Array) || !part.length || part.length > 2_000_000) throw new Error('invalid-audio');
    total += part.length;
  }
  if (total > 100_000_000) throw new Error('audio-too-large');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tingdong-mp3-'));
  let targetTemp;
  const check = () => { if (job.cancelled) throw new Error('cancelled'); };
  const run = (args) => new Promise((resolve, reject) => {
    check();
    const child = spawn(ffmpeg, args, { cwd: temp, stdio: 'ignore', shell: false });
    job.child = child;
    child.once('error', reject);
    child.once('close', code => { job.child = null; if (job.cancelled) reject(new Error('cancelled')); else if (code === 0) resolve(); else reject(new Error('conversion-failed')); });
  });
  try {
    const list = [];
    if (gapMs && chunks.length > 1) await run(['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', (gapMs / 1000).toFixed(3), '-c:a', 'libmp3lame', '-b:a', '48k', 'silence.mp3']);
    for (let i = 0; i < chunks.length; i++) {
      check();
      const name = `part-${String(i).padStart(5, '0')}.mp3`;
      fs.writeFileSync(path.join(temp, name), chunks[i], { mode: 0o600 });
      if (i && gapMs) list.push("file 'silence.mp3'");
      list.push(`file '${name}'`);
    }
    fs.writeFileSync(path.join(temp, 'parts.txt'), list.join('\n'), { mode: 0o600 });
    targetTemp = fs.mkdtempSync(path.join(path.dirname(destination), '.tingdong-export-'));
    const output = path.join(targetTemp, 'output.mp3');
    await run(['-v', 'error', '-f', 'concat', '-safe', '1', '-i', 'parts.txt', '-c:a', 'libmp3lame', '-b:a', '48k', '-ar', '24000', '-ac', '1', output]);
    await run(['-v', 'error', '-i', output, '-f', 'null', '-']);
    check();
    fs.renameSync(output, destination);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
    if (targetTemp) fs.rmSync(targetTemp, { recursive: true, force: true });
  }
}
