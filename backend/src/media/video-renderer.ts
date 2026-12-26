import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

function timecode(seconds: number) {
  const ms = Math.round(seconds * 1000);
  return new Date(ms).toISOString().slice(11, 23).replace('.', ',');
}

function duration(wav: Buffer) {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE' || wav.length < 44) {
    throw new Error('TTS did not produce WAV audio');
  }
  const byteRate = wav.readUInt32LE(28);
  for (let offset = 12; offset + 8 <= wav.length;) {
    const length = wav.readUInt32LE(offset + 4);
    if (wav.toString('ascii', offset, offset + 4) === 'data' && byteRate > 0 && length > 0 && offset + 8 + length <= wav.length) {
      return length / byteRate;
    }
    offset += 8 + length + length % 2;
  }
  throw new Error('TTS did not produce playable samples');
}

@Injectable()
export class VideoRenderer {
  constructor(private readonly config: ConfigService) {}

  async script(title: string, body: string) {
    const url = this.config.get<string>('MEDIA_OLLAMA_URL');
    if (!url) {
      const excerpt = body.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]?/g) ?? [body];
      return { scriptSource: 'EXCERPT', lines: [title, ...excerpt.slice(0, 3)].map(line => line.trim().slice(0, 140)).filter(Boolean) };
    }
    const response = await fetch(`${url.replace(/\/$/, '')}/api/chat`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config.get<string>('MEDIA_OLLAMA_MODEL') || 'qwen2.5:3b', stream: false, format: 'json',
        messages: [{ role: 'system', content: 'Tóm tắt bài viết tiếng Việt thành tối đa bốn câu ngắn, chỉ dựa trên nguyên văn. Trả JSON {"lines":["..."]}. Không bổ sung dữ kiện, chẩn đoán hoặc chỉ dẫn điều trị.' },
          { role: 'user', content: JSON.stringify({ title, body: body.slice(0, 7000) }) }],
        options: { num_predict: 250, temperature: 0.2 },
      }),
    });
    if (!response.ok) throw new Error('Ollama could not generate a script');
    const payload = await response.json() as { message: { content: string } };
    const lines = (JSON.parse(payload.message.content) as { lines?: unknown }).lines;
    if (!Array.isArray(lines) || !lines.length || lines.length > 4 ||
        lines.some(line => typeof line !== 'string' || !line.trim() || line.length > 200)) throw new Error('Invalid Ollama script');
    return { scriptSource: 'OLLAMA', lines: (lines as string[]).map(line => line.replace(/\s+/g, ' ').trim()) };
  }

  async render(folder: string, lines: string[], contentRevision: string) {
    const captions = [];
    const playlist = [];
    let elapsed = 0;
    const tts = this.config.get<string>('MEDIA_TTS_BIN') || 'espeak-ng';
    const ffmpeg = this.config.get<string>('MEDIA_FFMPEG_BIN') || 'ffmpeg';
    for (const [index, line] of lines.entries()) {
      const text = `phrase-${index}.txt`;
      const audio = `phrase-${index}.wav`;
      await writeFile(join(folder, text), line, { mode: 0o600 });
      await execute(tts, ['-v', 'vi', '-s', '150', '-f', text, '-w', audio], { cwd: folder, timeout: 15000 });
      const end = elapsed + duration(await readFile(join(folder, audio)));
      captions.push(`${index + 1}\n${timecode(elapsed)} --> ${timecode(end)}\n${line.replace(/[<>]/g, '')}\n`);
      playlist.push(`file '${audio}'`);
      elapsed = end;
    }
    await writeFile(join(folder, 'captions.srt'), captions.join('\n'), { mode: 0o600 });
    await writeFile(join(folder, 'audio.txt'), playlist.join('\n') + '\n', { mode: 0o600 });
    await execute(ffmpeg, [
      '-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x12253c:s=540x960:r=25',
      '-f', 'concat', '-safe', '1', '-i', 'audio.txt',
      '-vf', 'drawbox=x=36:y=285:w=468:h=390:color=0x254c64:t=fill,drawbox=x=36:y=285:w=468:h=6:color=0x68d8bd:t=fill,subtitles=captions.srt:force_style=\'Fontname=DejaVu Sans,Fontsize=15,Alignment=5,MarginL=45,MarginR=45\'',
      '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      '-movflags', '+faststart', '-shortest', 'preview.mp4',
    ], { cwd: folder, timeout: 90000 });
    const preview = await readFile(join(folder, 'preview.mp4'));
    const revision = createHash('sha256').update(JSON.stringify([contentRevision, lines, captions])).update(preview).digest('hex');
    return { revision, durationSeconds: elapsed };
  }
}
