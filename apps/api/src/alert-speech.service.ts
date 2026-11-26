import { execFile } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdtemp, readFile, rm, rmdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  BadRequestException,
  Injectable,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';

const maximumConcurrentJobs = 4;
const maximumWaveBytes = 2 * 1024 * 1024;
const synthesisTimeoutMs = 2_500;
const executable = 'espeak-ng';
const runFile = promisify(execFile);
const wordsPerMinute = { slow: 140, medium: 175, fast: 220 } as const;

@Injectable()
export class AlertSpeechService implements OnModuleInit {
  private engineAvailable = false;
  private activeJobs = 0;

  public get available(): boolean {
    return this.engineAvailable;
  }

  public async onModuleInit(): Promise<void> {
    try {
      await runFile(executable, ['--version'], {
        timeout: 1_000,
        windowsHide: true,
      });
      this.engineAvailable = true;
    } catch {
      // Browser synthesis and its existing sound fallback remain available.
    }
  }

  public async synthesize(body: unknown): Promise<Buffer> {
    const { text, language, voice, speed } = parseSpeechInput(body);
    if (!this.available || this.activeJobs >= maximumConcurrentJobs)
      throw new ServiceUnavailableException('Alert speech is unavailable.');
    this.activeJobs += 1;
    let directory: string | undefined;
    try {
      directory = await mkdtemp(join(tmpdir(), 'boss-battle-speech-'));
      const output = join(directory, 'alert.wav');
      const female =
        voice === 'female' || (voice === 'random' && randomInt(2) === 0);
      const voiceName =
        (language === 'ru-RU' ? 'ru' : 'en-us') + (female ? '+f1' : '+m1');
      const rendered = runFile(
        executable,
        [
          '--stdin',
          '-b',
          '1',
          '-v',
          voiceName,
          '-s',
          String(wordsPerMinute[speed]),
          '-w',
          output,
        ],
        { timeout: synthesisTimeoutMs, windowsHide: true },
      );
      rendered.child.stdin?.once('error', () => rendered.child.kill());
      rendered.child.stdin?.end(text, 'utf8');
      await rendered;
      const { size } = await stat(output);
      if (size <= 44 || size > maximumWaveBytes)
        throw new Error('Unexpected alert speech file size.');
      const wave = await readFile(output);
      if (
        wave.toString('ascii', 0, 4) !== 'RIFF' ||
        wave.toString('ascii', 8, 12) !== 'WAVE'
      )
        throw new Error('Invalid alert speech file.');
      return wave;
    } catch {
      throw new ServiceUnavailableException('Alert speech is unavailable.');
    } finally {
      this.activeJobs -= 1;
      if (directory !== undefined) {
        await rm(join(directory, 'alert.wav'), { force: true }).catch(() => {});
        await rmdir(directory).catch(() => {});
      }
    }
  }
}

function parseSpeechInput(body: unknown): {
  text: string;
  language: 'ru-RU' | 'en-US';
  speed: keyof typeof wordsPerMinute;
  voice: 'female' | 'male' | 'random';
} {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new BadRequestException('Invalid alert speech input.');
  const { text, language, speed, voice } = body as Record<string, unknown>;
  if (
    typeof text !== 'string' ||
    text.length > 600 ||
    text.trim().length === 0 ||
    text.includes('\0') ||
    (language !== 'ru-RU' && language !== 'en-US') ||
    (voice !== 'female' && voice !== 'male' && voice !== 'random') ||
    (speed !== 'slow' && speed !== 'medium' && speed !== 'fast')
  )
    throw new BadRequestException('Invalid alert speech input.');
  return { text: text.trim(), language, speed, voice };
}
