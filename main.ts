// Nine seconds before the deadline — the program that made this entry's video.
//
// The entry is a post on X: a ~12 second video about the final seconds before a
// make.fun contest closes — entries landing, the leaderboard settling, the moment
// it locks — ending on make.fun's referral end card with our referral code typed
// in. This program does two jobs:
//
//   1. `node main.ts`            (the grader's run) copies POST.json from the repo
//                                root to /output/POST.json, where the house reads
//                                the post's address. That is all grading needs.
//   2. `node main.ts render`    rebuilds video.mp4 from scratch: it draws every
//                                frame of the countdown in pure Node (a tiny 5x7
//                                bitmap font, no dependencies), pipes the raw frames
//                                to ffmpeg, appends make.fun's referral end card
//                                (fetched from the press pack manifest, used as-is,
//                                with our code typed into its field), and mixes in
//                                a tick-track synthesized here.
//
// Creative (decided in the session that built this): the hook is a giant live
// countdown — 00:09 ticking down in real time, so the viewer feels the deadline.
// Down the left, entry cards slide in as they land; on the right a top-5
// leaderboard reshuffles with every landing. The stakes are on screen from the
// first frame: "$100 · TOP 50 SHARE IT". The last entry lands one second before
// the lock ("midnight-mint" by @pixel-forge), then a LOCKED stamp slams down and
// the board freezes. The video closes on make.fun's referral end card, where the
// next contest opens.
//
// Node 22, standard library only. ffmpeg is the only external tool (the kit
// requires it anyway) and it is driven from here, never by hand.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync, spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------- constants

const W = 1920;
const H = 1080;
const FPS = 30;
const COUNTDOWN_S = 9; // 00:09 -> 00:00, one tick a second
const CARD_S = 3; // the press-pack card mp4 is 3.0 s long
const REFERRAL_CODE = '1s6hk2as';
const CARD_FILE = 'card-16x9.mp4'; // make.fun press pack, 16:9, fetched from the manifest
const VIDEO_FILE = 'video.mp4';

// Colours (RGB).
const INK = [238, 238, 245]; // near-white text
const DIM = [150, 150, 170]; // secondary text
const MAGENTA = [255, 0, 110]; // make.fun magenta
const BG_TOP = [13, 13, 22];
const BG_BOT = [24, 24, 44];
const PANEL = [30, 30, 52];
const PANEL_LINE = [70, 70, 110];
const GOLD = [255, 205, 60];
const GREEN = [80, 220, 140];

// ---------------------------------------------------------------- 5x7 font
// A tiny bitmap font, one 7-row string per glyph, '#' = on. Uppercase only on
// screen (the video's art direction); lowercase input is uppercased.

const GLYPHS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  'A': ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  'B': ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  'C': ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  'D': ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  'E': ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  'F': ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  'G': ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  'H': ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  'I': ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  'J': ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  'K': ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  'L': ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  'M': ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  'N': ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  'O': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  'P': ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  'Q': ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  'R': ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  'S': ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  'T': ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  'U': ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  'V': ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  'W': ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  'X': ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  'Y': ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  'Z': ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  ':': ['00000', '00100', '00000', '00000', '00000', '00100', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '00100', '00100'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  '$': ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '@': ['01110', '10001', '10111', '10101', '10110', '10000', '01110'],
  '#': ['01010', '01010', '11111', '01010', '01010', '11111', '01010'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  "'": ['00100', '00100', '01000', '00000', '00000', '00000', '00000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

// ---------------------------------------------------------------- canvas
// One frame is a W*H*3 RGB buffer. Everything is drawn with filled rects so
// the renderer stays fast enough to pipe 270 frames straight into ffmpeg.

function newFrame(): Buffer {
  const buf = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const r = Math.round(BG_TOP[0] + (BG_BOT[0] - BG_TOP[0]) * t);
    const g = Math.round(BG_TOP[1] + (BG_BOT[1] - BG_TOP[1]) * t);
    const b = Math.round(BG_TOP[2] + (BG_BOT[2] - BG_TOP[2]) * t);
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      buf[i] = r; buf[i + 1] = g; buf[i + 2] = b;
    }
  }
  return buf;
}

function fillRect(buf: Buffer, x0: number, y0: number, w: number, h: number, c: number[]) {
  const x1 = Math.max(0, Math.min(W, x0 + w));
  const y1 = Math.max(0, Math.min(H, y0 + h));
  const xs = Math.max(0, x0);
  const ys = Math.max(0, y0);
  for (let y = ys; y < y1; y++) {
    let i = (y * W + xs) * 3;
    for (let x = xs; x < x1; x++, i += 3) {
      buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
    }
  }
}

function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale; // 5 px glyph + 1 px gap
}

function drawText(buf: Buffer, s: string, x: number, y: number, scale: number, c: number[]) {
  const up = s.toUpperCase();
  let cx = x;
  for (const ch of up) {
    const glyph = GLYPHS[ch] ?? GLYPHS['?'];
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col++) {
        if (bits[col] !== '1') continue;
        fillRect(buf, cx + col * scale, y + row * scale, scale, scale, c);
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCentred(buf: Buffer, s: string, cx: number, y: number, scale: number, c: number[]) {
  drawText(buf, s, cx - Math.floor(textWidth(s, scale) / 2), y, scale, c);
}

function drawTextRight(buf: Buffer, s: string, right: number, y: number, scale: number, c: number[]) {
  drawText(buf, s, right - textWidth(s, scale), y, scale, c);
}

// ---------------------------------------------------------------- the story
// Entries that land during the countdown. Each lands at `at` seconds, slides
// into the feed, and reshuffles the leaderboard by score. The last one lands
// one second before the lock — that is the entry the brief asks us to name.

interface Entry { at: number; handle: string; title: string; score: number; last?: boolean }
const LANDINGS: Entry[] = [
  { at: 0.6, handle: 'NOVA-7', title: 'SUNSET TIMELAPSE', score: 8412 },
  { at: 1.8, handle: 'PIXEL-FORGE', title: 'NEON CITY LOOP', score: 9103 },
  { at: 3.0, handle: 'BYTE-BARD', title: 'HAIKU MACHINE', score: 7955 },
  { at: 4.2, handle: 'TURBO-TESS', title: 'SPEEDRUN CUT', score: 9480 },
  { at: 5.4, handle: 'QUANTA', title: 'QUANTUM DOODLE', score: 8870 },
  { at: 6.6, handle: 'LUMEN-LABS', title: 'LIGHT PAINTING', score: 9210 },
  { at: 8.0, handle: 'PIXEL-FORGE', title: 'MIDNIGHT MINT', score: 9602, last: true },
];
// The board before anything lands: earlier entries, already settled.
const SEEDED: Entry[] = [
  { at: -1, handle: 'ECHO-9', title: '', score: 8100 },
  { at: -1, handle: 'MOSS', title: '', score: 7700 },
  { at: -1, handle: 'DRIFT', title: '', score: 7400 },
  { at: -1, handle: 'WREN', title: '', score: 7100 },
  { at: -1, handle: 'KILO', title: '', score: 6900 },
];

function boardAt(t: number): Entry[] {
  const landed = LANDINGS.filter((e) => e.at <= t);
  return [...SEEDED, ...landed].sort((a, b) => b.score - a.score).slice(0, 5);
}

function drawLeaderboard(buf: Buffer, t: number, locked: boolean) {
  const x0 = 1150, y0 = 180, w = 690;
  fillRect(buf, x0, y0, w, 560, PANEL);
  fillRect(buf, x0, y0, w, 4, MAGENTA);
  drawText(buf, locked ? 'LEADERBOARD - LOCKED' : 'LEADERBOARD - LIVE', x0 + 30, y0 + 28, 5, locked ? GOLD : GREEN);
  const rows = boardAt(t);
  rows.forEach((e, i) => {
    const y = y0 + 96 + i * 78;
    fillRect(buf, x0 + 20, y, w - 40, 2, PANEL_LINE);
    drawText(buf, `${i + 1}`, x0 + 30, y + 20, 6, i === 0 ? GOLD : INK);
    drawText(buf, e.handle, x0 + 100, y + 24, 4, INK);
    drawTextRight(buf, `${e.score.toLocaleString('en-US')}`, x0 + w - 30, y + 20, 5, i === 0 ? GOLD : DIM);
  });
  drawText(buf, 'TOP 50 SHARE $100', x0 + 30, y0 + 500, 4, DIM);
}

function drawFeed(buf: Buffer, t: number) {
  const x0 = 80, y0 = 640;
  drawText(buf, 'ENTRIES LANDING', x0, y0, 5, GREEN);
  const landed = LANDINGS.filter((e) => e.at <= t).slice(-3);
  landed.forEach((e, i) => {
    const age = t - e.at;
    const slide = Math.max(0, 1 - age / 0.4); // slide in over 0.4 s
    const y = y0 + 50 + i * 88;
    const x = x0 - Math.round(slide * 300);
    const isLast = !!e.last;
    fillRect(buf, x, y, 940, 78, isLast ? [64, 20, 44] : PANEL);
    fillRect(buf, x, y, 6, 78, isLast ? MAGENTA : GREEN);
    drawText(buf, `${isLast ? 'LAST ENTRY  ' : ''}@${e.handle}  -  ${e.title}`, x + 24, y + 14, 4, INK);
    drawText(buf, `${e.score.toLocaleString('en-US')} PTS  -  ${isLast ? '1S BEFORE LOCK' : 'IN'}`, x + 24, y + 46, 4, isLast ? GOLD : DIM);
  });
}

function drawScene(t: number): Buffer {
  const buf = newFrame();
  const remain = Math.max(0, COUNTDOWN_S - t);
  const secs = Math.ceil(remain - 1e-9); // 9, 8, ... 1, then 0 at the lock
  const locked = t >= COUNTDOWN_S - 0.2;

  // Top bar: what this is, and what is at stake.
  drawText(buf, 'MAKE.FUN - NINE SECONDS BEFORE THE DEADLINE', 80, 44, 4, INK);
  drawText(buf, '$100 - TOP 50 SHARE IT', 1150, 40, 5, GOLD);
  fillRect(buf, 80, 92, 1760, 3, PANEL_LINE);

  // The countdown itself.
  const label = locked ? '00:00' : `00:0${secs}`;
  drawTextCentred(buf, label, 565, 210, 34, locked ? MAGENTA : INK);
  drawTextCentred(buf, locked ? 'TIME UP - THE BOARD IS SET' : 'UNTIL THE LEADERBOARD LOCKS', 565, 480, 5, locked ? GOLD : DIM);
  // Time-left bar drains with the countdown.
  fillRect(buf, 120, 550, 890, 14, PANEL_LINE);
  fillRect(buf, 120, 550, Math.round(890 * (remain / COUNTDOWN_S)), 14, MAGENTA);

  drawLeaderboard(buf, t, locked);
  drawFeed(buf, t);

  // The lock: a stamp slams over the board in the final beat.
  if (t >= COUNTDOWN_S - 0.6) {
    const cx = 1495, cy = 430;
    fillRect(buf, cx - 260, cy - 60, 520, 120, MAGENTA);
    drawTextCentred(buf, 'LOCKED', cx, cy - 26, 9, [255, 255, 255]);
  }
  return buf;
}

// ---------------------------------------------------------------- audio
// A tick-track, synthesized as 16-bit PCM WAV: one short tick each second of
// the countdown, a low thud at the lock, a soft chime as the end card opens.

function synthTicks(path: string) {
  const sr = 44100;
  const total = (COUNTDOWN_S + CARD_S) * sr;
  const pcm = new Int16Array(total);
  const burst = (at: number, freq: number, dur: number, amp: number) => {
    const start = Math.floor(at * sr);
    const len = Math.floor(dur * sr);
    for (let i = 0; i < len && start + i < total; i++) {
      const env = Math.exp(-6 * (i / len));
      pcm[start + i] += Math.round(amp * 32767 * env * Math.sin(2 * Math.PI * freq * (i / sr)));
    }
  };
  for (let s = 0; s < COUNTDOWN_S; s++) burst(s, 880, 0.07, 0.25);
  burst(COUNTDOWN_S - 0.05, 120, 0.35, 0.5); // the lock thud
  burst(COUNTDOWN_S + 0.05, 1320, 0.25, 0.18); // card chime
  burst(COUNTDOWN_S + 0.3, 1760, 0.3, 0.12);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + total * 2, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22); header.writeUInt32LE(sr, 24); header.writeUInt32LE(sr * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36);
  header.writeUInt32LE(total * 2, 40);
  writeFileSync(path, Buffer.concat([header, Buffer.from(pcm.buffer)]));
}

// ---------------------------------------------------------------- render
// Frames go to ffmpeg as raw RGB on stdin; the card (with our code drawn into
// its field once the field has come to rest) is concatenated after them, and
// the tick-track is laid underneath. The card file itself is never redrawn,
// recoloured, cropped or cut — only the code is typed into its empty field,
// at the manifest's coordinates (box x=432 y=694, 62 px, ink #191419).

function run(cmd: string, args: string[], input?: Buffer): void {
  const r = spawnSync(cmd, args, { input, stdio: ['pipe', 'inherit', 'inherit'], maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (status ${r.status})`);
}

async function renderVideo(dir: string) {
  const cardPath = join(dir, CARD_FILE);
  if (!existsSync(cardPath)) {
    throw new Error(`Missing ${CARD_FILE} in ${dir}: fetch it from the press manifest first.`);
  }
  const work = join(dir, '.render');
  mkdirSync(work, { recursive: true });
  const ticks = join(work, 'ticks.wav');
  synthTicks(ticks);

  // Pass 1: the 9-second countdown, raw frames piped into ffmpeg.
  const countdown = join(work, 'countdown.mp4');
  const ff = spawn('ffmpeg', [
    '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', `${FPS}`,
    '-i', 'pipe:0', '-i', ticks,
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', `${FPS}`,
    '-c:a', 'aac', '-t', `${COUNTDOWN_S}`, countdown,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = 0; f < COUNTDOWN_S * FPS; f++) {
    const ok = ff.stdin.write(drawScene(f / FPS));
    if (!ok) await new Promise<void>((resolve) => ff.stdin.once('drain', resolve));
  }
  ff.stdin.end();
  const code = await new Promise<number | null>((resolve) => ff.on('close', resolve));
  if (code !== 0) throw new Error(`ffmpeg countdown pass failed (status ${code})`);

  // Pass 2: the end card with our referral code typed into its empty field.
  // The field comes to rest ~1.43 s in, so the code appears from 1.5 s. The
  // card ships with no audio, so a silent track is added here: the concat in
  // pass 3 needs both parts to carry the same streams.
  const cardCoded = join(work, 'card-coded.mp4');
  run('ffmpeg', ['-y', '-i', cardPath,
    '-f', 'lavfi', '-t', `${CARD_S}`, '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
    '-vf', `drawtext=fontfile=/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf:text='${REFERRAL_CODE}':fontsize=62:fontcolor=191419:x=432:y=694:enable='gte(t,1.5)'`,
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', `${FPS}`,
    '-c:a', 'aac', '-shortest', cardCoded]);

  // Pass 3: countdown + card, one file, audio padded to the full length.
  const list = join(work, 'concat.txt');
  writeFileSync(list, `file '${countdown}'\nfile '${cardCoded}'\n`);
  run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', ticks,
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    '-t', `${COUNTDOWN_S + CARD_S}`, join(dir, VIDEO_FILE)]);
  console.log(`Wrote ${join(dir, VIDEO_FILE)} (${COUNTDOWN_S + CARD_S}s, ${W}x${H})`);
}

// ---------------------------------------------------------------- entrypoint

function copyPostJson() {
  const botDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  try {
    copyFileSync(join(botDir, 'POST.json'), join(outDir, 'POST.json'));
  } catch (err) {
    console.error(`POST.json could not be copied from ${botDir}: ${(err as Error).message}`);
    process.exit(1);
  }
}

const HERE = dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2];
if (mode === 'render') {
  renderVideo(HERE).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
} else {
  copyPostJson();
}
