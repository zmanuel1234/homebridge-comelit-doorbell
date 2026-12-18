import test from 'node:test';
import assert from 'node:assert';
import { EventEmitter } from 'events';
import { DoorbellCamera } from '../src/camera.js';
import { fake, internals, quietLog, settingsFrom as resolveSettings } from './helpers.js';
import type { API, Logging } from 'homebridge';
import type { CallHandler } from '../src/call.js';
import type { Settings } from '../src/config.js';
import mod_fs from 'fs';
import mod_os from 'os';
import mod_path from 'path';
import * as mod_camera from '../src/camera.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const hap = require('@homebridge/hap-nodejs') as API['hap'];

/** An ffmpeg process, faked: what was written to it, and whether it was killed. */
type FakeProcess = EventEmitter & {
  exitCode: number | null;
  stdin: EventEmitter & { written: Buffer[]; write(b: Buffer): boolean; end(): void; destroy(): void };
  stdout: EventEmitter;
  kill(signal?: string): void;
};

/** The intercom's media for a call, faked. */
type FakeMedia = EventEmitter & {
  ended: number;
  end(): Promise<void>;
  describe(): string;
  sendAudio(): Promise<undefined>;
  openSound?: () => Promise<void>;
};

/** A camera's private parts, as the tests set them up, replace or read them. */
interface CameraInternals {
  spawned: Array<[string, FakeProcess]>;
  spawnProcess: (what: string, args?: string[], isExpected?: (text: string) => boolean) => FakeProcess;
  keyframes: { leftoverGapMs: number; push(unit: Buffer): void; visitor(maxAgeMs?: number): Buffer | undefined };
  pending: Map<string, object>;
  active: Map<string, object>;
  lastVisitor: () => Promise<Buffer | undefined>;
  placeholderPath: () => Promise<string>;
  placeholderImage: () => Promise<Buffer>;
  startCapture: () => Promise<unknown>;
  saveRingPicture: () => Promise<void>;
  getCall: () => unknown;
  log: Logging & { lines: string[] };
  pictureWait?: { resolve(): void };
  startStream(id: string, request: object): Promise<void>;
  stopStream(id: string, reason: string): Promise<void>;
  startTalkBack(active: object, prepared: object, media: FakeMedia): void;
  handleStreamRequest(request: object, callback: (error?: Error) => void): void;
  previewVideo(call: object, unit: Buffer): void;
  previewDone(): void;
  ring(): void;
  snapshot(request: { width: number; height: number }): Promise<Buffer>;
  previewStarted(): void;
  previewEmptyKeyframe(): void;
  workFile(name: string): Promise<string>;
}

type TestCamera = Omit<DoorbellCamera, keyof CameraInternals> & CameraInternals;

/** A camera on a fake API, with its private parts reachable. */
function newCamera(api: object, log: Logging, settings: Settings, getCall: () => unknown, onEvent?: (kind: 'view', text: string, t: number) => void): TestCamera {
  return internals<TestCamera>(new DoorbellCamera(fake<API>(api), log, settings, getCall as () => CallHandler | undefined, onEvent));
}

function fakeProcess(): FakeProcess {
  const p = new EventEmitter() as FakeProcess;
  p.exitCode = null;
  p.stdin = Object.assign(new EventEmitter(), { written: [] as Buffer[], write(b: Buffer) { p.stdin.written.push(b); return true; }, end() {}, destroy() {} });
  p.stdout = new EventEmitter();
  p.kill = () => { p.exitCode = 0; };
  return p;
}

function fakeMedia(): FakeMedia {
  const m = new EventEmitter() as FakeMedia;
  m.ended = 0;
  m.end = async () => { m.ended++; };
  m.describe = () => 'fake';
  m.sendAudio = async () => undefined;
  return m;
}

function camera(config: Record<string, unknown> = {}, media?: FakeMedia) {
  const settings = resolveSettings({ camera: true, answerMode: 'answer-on-view', host: 'h', token: 't', ...config });
  const call = media ? { startMedia: async () => media } : undefined;
  const cam = newCamera({ hap }, quietLog(), settings, () => call);
  cam.keyframes.leftoverGapMs = 0; // the old-picture check has its own tests
  cam.spawned = [];
  cam.spawnProcess = (what) => { const p = fakeProcess(); cam.spawned.push([what, p]); return p; };
  return cam;
}

function pending(cam: TestCamera, id: string) {
  cam.pending.set(id, {
    address: '127.0.0.1', ipv6: false, videoPort: 9, videoReturnPort: 0, videoSrtp: Buffer.alloc(30), videoSsrc: 1,
    audioPort: 9, audioReturnPort: 0, audioSrtp: Buffer.alloc(30), audioSsrc: 2,
  });
}

const request = (id: string) => ({
  type: 'start', sessionID: id,
  video: { width: 640, height: 480, fps: 15, max_bit_rate: 300, pt: 99, mtu: 1378, rtcp_interval: 0.5 },
  audio: { sample_rate: 16, max_bit_rate: 24, pt: 110 },
});

test('a viewer that leaves while the still picture is prepared starts no ffmpeg (beta.26)', async () => {
  const cam = camera();
  const gate: { release?: (value: unknown) => void } = {};
  cam.lastVisitor = () => new Promise((r) => (gate.release = (picture) => r(picture as Buffer)));
  cam.placeholderPath = async () => '/nonexistent.jpg';
  pending(cam, 'aaaaaaaa-1');
  const starting = cam.startStream('aaaaaaaa-1', request('aaaaaaaa-1'));
  await new Promise((r) => setImmediate(r));
  await cam.stopStream('aaaaaaaa-1', 'viewer closed');
  assert.ok(gate.release);
  gate.release(Buffer.from('jpeg'));
  await starting;
  assert.deepStrictEqual(cam.spawned, []);
  assert.strictEqual(cam.active.size, 0);
});

test('a viewer that leaves while the recording starts starts no ffmpeg and closes the recording (beta.26)', async () => {
  const media = fakeMedia();
  const cam = camera({ mediaCaptureDir: '/tmp/x', talkBack: false }, media);
  const gate: { release?: (value: unknown) => void } = {};
  let closed = 0;
  cam.startCapture = () => new Promise((r) => (gate.release = r));
  pending(cam, 'bbbbbbbb-1');
  const starting = cam.startStream('bbbbbbbb-1', request('bbbbbbbb-1'));
  while (!gate.release) await new Promise((r) => setImmediate(r));
  await cam.stopStream('bbbbbbbb-1', 'viewer closed');
  assert.ok(gate.release);
  gate.release({ close: () => closed++, video: { write() {} }, audio: { write() {} }, talk: { write() {} } });
  await starting;
  assert.deepStrictEqual(cam.spawned, []);
  assert.strictEqual(closed, 1);
  assert.strictEqual(media.ended, 1, 'ended once, by the viewer leaving');
  assert.strictEqual(media.listenerCount('video'), 0);
});

test('two viewers of one call feed the keyframe cache once (beta.26)', async () => {
  const media = fakeMedia();
  const cam = camera({ talkBack: false }, media);
  let pushes = 0;
  const push = cam.keyframes.push.bind(cam.keyframes);
  cam.keyframes.push = (u) => { pushes++; push(u); };
  for (const id of ['cccccccc-1', 'cccccccc-2']) {
    pending(cam, id);
    await cam.startStream(id, request(id));
  }
  media.emit('video', Buffer.from([0, 0, 0, 1, 0x67, 1]));
  assert.strictEqual(pushes, 1);
  // both views got it
  const videos = cam.spawned.filter(([w]) => w === 'video').map(([, p]) => p.stdin.written.length);
  assert.deepStrictEqual(videos, [1, 1]);
  await cam.stopStream('cccccccc-1', 'test');
  await cam.stopStream('cccccccc-2', 'test');
  assert.strictEqual(media.ended, 1);
});

test('a call that ends while the recording starts ends the view instead of starting ffmpeg (beta.26)', async () => {
  const media = fakeMedia();
  const cam = camera({ mediaCaptureDir: '/tmp/x', talkBack: false }, media);
  const gate: { release?: (value: unknown) => void } = {};
  let closed = 0;
  let forced = 0;
  cam.controller.forceStopStreamingSession = () => forced++;
  cam.startCapture = () => new Promise((r) => (gate.release = r));
  pending(cam, 'dddddddd-1');
  const starting = cam.startStream('dddddddd-1', request('dddddddd-1'));
  while (!gate.release) await new Promise((r) => setImmediate(r));
  Object.defineProperty(media, 'isEnded', { value: true });
  media.emit('end', 'the intercom ended the call');
  assert.ok(gate.release);
  gate.release({ close: () => closed++, video: { write() {} }, audio: { write() {} }, talk: { write() {} } });
  await starting;
  assert.deepStrictEqual(cam.spawned, []);
  assert.strictEqual(closed, 1);
  assert.strictEqual(forced, 1);
  assert.strictEqual(cam.active.size, 0);
});

test('media that already ended when the view starts gives the still picture (beta.26)', async () => {
  const media = fakeMedia();
  Object.defineProperty(media, 'isEnded', { value: true });
  const cam = camera({ talkBack: false }, media);
  cam.lastVisitor = async () => undefined;
  cam.placeholderPath = async () => '/nonexistent.jpg';
  pending(cam, 'eeeeeeee-1');
  await cam.startStream('eeeeeeee-1', request('eeeeeeee-1'));
  assert.deepStrictEqual(cam.spawned.map(([w]) => w), ['video']);
  assert.strictEqual(media.listenerCount('video'), 0);
  await cam.stopStream('eeeeeeee-1', 'test');
});

test("ring preview video becomes the visitor's picture (test build)", () => {
  const cam = camera({ ringPreview: true });
  const callObj = {};
  for (const u of [[0x67, 1], [0x68, 2], [0x65, ...Array<number>(2100).fill(3)], [0x41, 4]]) cam.previewVideo(callObj, Buffer.from([0, 0, 0, 1, ...u]));
  const v = cam.keyframes.visitor(60_000);
  assert.ok(v && v.includes(0x65));
});

test("the last visitor's picture survives a restart, and expires with lastVisitorMinutes (beta.27)", async () => {
  const fs = mod_fs;
  const os = mod_os;
  const path = mod_path;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'comelit-visitor-'));
  const make = (config: Record<string, unknown> = {}) => {
    const settings = resolveSettings({ camera: true, answerMode: 'answer-on-view', host: 'h', token: 't', ...config });
    const c = newCamera({ hap, user: { storagePath: () => dir } }, quietLog(), settings, () => undefined);
    c.keyframes.leftoverGapMs = 0;
    return c;
  };
  const file = path.join(dir, 'comelit-last-visitor.h264');
  const first = make();
  const callObj = {};
  for (const u of [[0x67, 1], [0x68, 2], [0x65, ...Array<number>(2100).fill(3)], [0x41, 4]]) first.previewVideo(callObj, Buffer.from([0, 0, 0, 1, ...u]));
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(fs.existsSync(file), 'saved');
  const restarted = make();
  for (let i = 0; i < 100 && !restarted.keyframes.visitor(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepStrictEqual(restarted.keyframes.visitor(), first.keyframes.visitor());
  // older than lastVisitorMinutes: not shown
  const old = (Date.now() - 2 * 60_000) / 1000;
  fs.utimesSync(file, old, old);
  const later = make({ lastVisitorMinutes: 1 });
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(later.keyframes.visitor(), undefined);
  fs.rmSync(dir, { recursive: true });
});

function pictureCamera(config?: Record<string, unknown>) {
  const cam = camera({ ringPreview: true, ...config });
  cam.lastVisitor = async () => (cam.keyframes.visitor() ? Buffer.from('visitor') : undefined);
  cam.placeholderImage = async () => Buffer.from('idle');
  cam.controller.ringDoorbell = () => undefined;
  cam.getCall = () => ({ previewOn: true });
  return cam;
}
const feed = (cam: TestCamera, callObj: object) => { for (const u of [[0x67, 1], [0x68, 2], [0x65, ...Array<number>(2100).fill(3)], [0x41, 4]]) cam.previewVideo(callObj, Buffer.from([0, 0, 0, 1, ...u])); };

test("a picture asked for right after a ring waits for the ring preview's picture (beta.28)", async () => {
  const cam = pictureCamera();
  cam.ring();
  let got;
  const asking = cam.snapshot({ width: 640, height: 480 }).then((b) => (got = b.toString()));
  await new Promise((r) => setTimeout(r, 30));
  assert.strictEqual(got, undefined, 'still waiting');
  feed(cam, {});
  await asking;
  assert.strictEqual(got, 'visitor');
});

test('the wait ends when the preview stops without a picture (beta.28)', async () => {
  const cam = pictureCamera();
  cam.ring();
  const asking = cam.snapshot({ width: 640, height: 480 });
  cam.previewDone();
  assert.strictEqual((await asking).toString(), 'idle');
});

test('without the ring preview, a picture is never held (beta.28)', async () => {
  const cam = pictureCamera({ ringPreview: false });
  cam.ring();
  const t = Date.now();
  assert.strictEqual((await cam.snapshot({ width: 640, height: 480 })).toString(), 'idle');
  assert.ok(Date.now() - t < 100);
});

test('no wait when no ring preview can run (answering off, or no picture kept) (beta.29)', async () => {
  for (const [config, call] of [[{}, { previewOn: false }], [{ lastVisitorMinutes: 0 }, { previewOn: true }]] as const) {
    const cam = pictureCamera(config);
    cam.getCall = () => call;
    cam.ring();
    const t = Date.now();
    await cam.snapshot({ width: 640, height: 480 });
    assert.ok(Date.now() - t < 100, JSON.stringify(config));
  }
});

test('a second ring keeps a wait (beta.29)', async () => {
  const cam = pictureCamera();
  cam.ring();
  cam.ring();
  await new Promise((r) => setImmediate(r));
  assert.ok(cam.pictureWait, 'the second ring still waits');
  cam.previewStarted();
  let got;
  const asking = cam.snapshot({ width: 640, height: 480 }).then((b) => (got = b.toString()));
  await new Promise((r) => setTimeout(r, 30));
  assert.strictEqual(got, undefined);
  feed(cam, {});
  await asking;
  assert.strictEqual(got, 'visitor');
});

test('the wait ends 1.5 s after the ring if no preview starts (beta.29)', async () => {
  const cam = pictureCamera();
  cam.ring();
  const t = Date.now();
  assert.strictEqual((await cam.snapshot({ width: 640, height: 480 })).toString(), 'idle');
  const waited = Date.now() - t;
  assert.ok(waited >= 1400 && waited < 2500, `waited ${waited} ms`);
});

test("with mediaCaptureDir, each ring's notification picture is saved once, last 10 kept (beta.30)", async () => {
  const fs = mod_fs;
  const os = mod_os;
  const path = mod_path;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'comelit-rings-'));
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(dir, `ring-20250101-0000${String(i).padStart(2, '0')}.jpg`), 'old');
  fs.writeFileSync(path.join(dir, 'call-20250101-000000.h264'), 'call');
  const cam = pictureCamera({ mediaCaptureDir: dir, ringPreview: false });
  cam.ring();
  const first = await cam.snapshot({ width: 640, height: 480 });
  await cam.snapshot({ width: 640, height: 480 });
  let files: string[] = [];
  for (let i = 0; i < 100; i++) {
    files = fs.readdirSync(dir).filter((f) => f.startsWith('ring-')).sort();
    // wait until the new picture is written completely, not just created
    const fresh = files.find((f) => !f.startsWith('ring-2025'));
    if (fresh && fs.statSync(path.join(dir, fresh)).size === first.length) break;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.strictEqual(files.length, 10, files.join(' '));
  const saved = files.filter((f) => !f.startsWith('ring-2025'));
  assert.strictEqual(saved.length, 1, 'one picture per ring');
  assert.deepStrictEqual(fs.readFileSync(path.join(dir, saved[0])), first);
  assert.ok(fs.existsSync(path.join(dir, 'call-20250101-000000.h264')), 'call recordings untouched');
  fs.rmSync(dir, { recursive: true });
});

test('without mediaCaptureDir nothing is saved, and pictures outside a ring are not saved (beta.30)', async () => {
  const cam = pictureCamera({ ringPreview: false });
  let saved = 0;
  cam.saveRingPicture = async () => { saved++; };
  cam.ring();
  await cam.snapshot({ width: 640, height: 480 });
  const withDir = pictureCamera({ ringPreview: false, mediaCaptureDir: '/tmp/x' });
  withDir.saveRingPicture = async () => { saved++; };
  await withDir.snapshot({ width: 640, height: 480 });
  assert.strictEqual(saved, 0);
});

test('the debug log gives the size of each picture HomeKit asks for after a ring (beta.31)', async () => {
  const cam = pictureCamera({ ringPreview: false });
  const lines: string[] = [];
  cam.log = fake<Logging & { lines: string[] }>({ info() {}, warn() {}, error() {}, debug: (m: string) => lines.push(m) });
  await cam.snapshot({ width: 1280, height: 720 });
  assert.deepStrictEqual([...lines], [], 'nothing outside a ring'); // a copy: the assertion narrows its argument
  cam.ring();
  await cam.snapshot({ width: 640, height: 360 });
  assert.ok(lines.some((l) => /HomeKit asked for a 640x360 picture 0\.\d s after the ring; gave the idle picture/.test(l)), lines.join('\n'));
});

test('after an empty first keyframe, picture requests wait for the next real one, up to 7 s after the ring (2.1.1)', async () => {
  const cam = pictureCamera();
  cam.ring();
  cam.previewStarted();
  const callObj = {};
  for (const u of [[0x67, 1], [0x68, 2], [0x65, ...Array<number>(900).fill(0)], [0x41, 4]]) cam.previewVideo(callObj, Buffer.from([0, 0, 0, 1, ...u]));
  cam.previewEmptyKeyframe();
  let got;
  const t = Date.now();
  const asking = cam.snapshot({ width: 640, height: 480 }).then((b) => (got = b.toString()));
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(got, undefined, 'no black picture: still waiting');
  for (const u of [[0x65, ...Array<number>(2100).fill(5)], [0x41, 6]]) cam.previewVideo(callObj, Buffer.from([0, 0, 0, 1, ...u]));
  await asking;
  assert.strictEqual(got, 'visitor');
  assert.ok(Date.now() - t < 1000);
});

test('the extended wait still ends: no real keyframe gives the earlier picture, not a black one (2.1.1)', async () => {
  const cam = pictureCamera();
  cam.ring();
  cam.previewStarted();
  cam.previewEmptyKeyframe();
  const t = Date.now();
  assert.ok(cam.pictureWait);
  cam.pictureWait.resolve(); // as the 7 s timer would
  assert.strictEqual((await cam.snapshot({ width: 640, height: 480 })).toString(), 'idle');
  assert.ok(Date.now() - t < 500);
});

test('after an empty keyframe the wait really runs to 7 s after the ring, beyond the usual 4.5 s (2.1.1)', async () => {
  const cam = pictureCamera();
  cam.ring();
  cam.previewStarted();
  cam.previewEmptyKeyframe();
  let got;
  const asking = cam.snapshot({ width: 640, height: 480 }).then((b) => (got = b.toString()));
  await new Promise((r) => setTimeout(r, 5000)); // past the usual 4.5 s
  assert.strictEqual(got, undefined, 'still waiting 5 s after the ring');
  feed(cam, {});
  await asking;
  assert.strictEqual(got, 'visitor');
});

test('stopping a view kills its ffmpeg; shutdown stops every view (2.2.0 review)', async () => {
  const cam = camera();
  cam.lastVisitor = async () => undefined;
  cam.placeholderPath = async () => '/nonexistent.jpg';
  const killed: Array<[string, string | undefined]> = [];
  cam.spawnProcess = (what) => { const p = fakeProcess(); p.kill = (sig) => { killed.push([what, sig]); p.exitCode = 0; }; cam.spawned.push([what, p]); return p; };
  for (const id of ['ffffffff-1', 'ffffffff-2']) {
    pending(cam, id);
    await cam.startStream(id, request(id));
  }
  assert.strictEqual(cam.active.size, 2);
  await cam.shutdown();
  assert.strictEqual(cam.active.size, 0);
  assert.deepStrictEqual(killed, [['video', 'SIGKILL'], ['video', 'SIGKILL']]);
});

test('short-lived live view files are kept in Homebridge\'s storage folder; a stopped process\'s leftovers are cleared at startup, another running one\'s kept (2.3.1)', async () => {
  const fs = mod_fs;
  const os = mod_os;
  const path = mod_path;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'comelit-storage-'));
  try {
    const work = path.join(dir, 'comelit-doorbell');
    fs.mkdirSync(work);
    const dead = path.join(work, 'view-999999999-abcd1234.jpg'); // no such process
    const ours = path.join(work, `still-${process.pid}.jpg`); // an earlier process with our id
    const other = path.join(work, `view-${process.ppid}-ef567890.jpg`); // another running bridge
    const unrelated = path.join(work, 'notes.txt');
    for (const f of [dead, ours, other, unrelated]) fs.writeFileSync(f, 'x');
    const settings = resolveSettings({ camera: true, answerMode: 'answer-on-view', host: 'h', token: 't' });
    const cam = newCamera({ hap, user: { storagePath: () => dir } }, quietLog(), settings, () => undefined);
    for (let i = 0; i < 100 && (fs.existsSync(dead) || fs.existsSync(ours)); i++) await new Promise((r) => setTimeout(r, 5));
    assert.ok(!fs.existsSync(dead), "a stopped process's picture is removed");
    assert.ok(!fs.existsSync(ours), 'a leftover with our own process id is removed');
    assert.ok(fs.existsSync(other), "a running process's picture is kept");
    assert.ok(fs.existsSync(unrelated), 'other files are left alone');
    const file = await cam.workFile('x.jpg');
    assert.strictEqual(path.dirname(file), work);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('talk-back: the first sound from the Home app microphone asks the view to open the sound, once', async () => {
  const media = fakeMedia();
  let asked = 0;
  media.openSound = async () => { asked++; };
  const cam = camera({ talkBack: true }, media);
  const active = { stats: { micFrames: 0 } };
  const p = { address: '127.0.0.1', ipv6: false, audioReturnPort: 50000, audioSrtp: Buffer.alloc(30) };
  cam.startTalkBack(active, p, media);
  const talk = cam.spawned.find(([what]) => what === 'talk-back')?.[1];
  assert.ok(talk, 'the talk-back ffmpeg was started');
  assert.strictEqual(asked, 0, 'not before the microphone sends sound');
  talk.stdout.emit('data', Buffer.alloc(160, 0xd5));
  talk.stdout.emit('data', Buffer.alloc(160, 0xd5));
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(asked, 1);
});

test('a live view is answered at once, before the intercom\'s video has started (2.6.1)', async () => {
  const media = fakeMedia();
  const gate: { release?: (value: unknown) => void } = {};
  const cam = camera({ talkBack: false }, media);
  cam.getCall = () => ({ startMedia: () => new Promise((r) => (gate.release = r)) });
  pending(cam, 'ffffffff-1');
  const answers: unknown[] = [];
  cam.handleStreamRequest(request('ffffffff-1'), (e) => answers.push(e));
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(answers, [undefined], 'HomeKit has its answer while the media is still starting');
  assert.deepStrictEqual([...cam.spawned], [], 'no ffmpeg before the media is there'); // a copy: the assertion narrows its argument
  assert.ok(gate.release);
  gate.release(media);
  while (!cam.spawned.length) await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(cam.spawned.map(([w]) => w), ['video', 'audio']);
  await cam.stopStream('ffffffff-1', 'test');
  assert.strictEqual(answers.length, 1, 'answered once');
});

test('a live view that fails to start after the answer is stopped in HomeKit (2.6.1)', async () => {
  const cam = camera({ talkBack: false });
  let forced = 0;
  cam.controller.forceStopStreamingSession = () => forced++;
  const answers: unknown[] = [];
  cam.handleStreamRequest(request('99999999-1'), (e) => answers.push(e)); // never prepared
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(answers, [undefined]);
  assert.strictEqual(forced, 1);
  assert.ok(cam.log.lines.some((l) => /^E Doorbell camera: stream failed: unknown stream session/.test(l)));
  assert.strictEqual(cam.active.size, 0);
});

test('talk-back: a timeout with no sound from the Home app microphone is logged as debug, other ffmpeg output as a warning (2.6.1)', async () => {
  const { isTalkBackTimeout } = mod_camera;
  const media = fakeMedia();
  const cam = camera({ talkBack: true }, media);
  let expected: unknown;
  cam.spawnProcess = (what, _args, isExpected) => { if (what === 'talk-back') expected = isExpected; return fakeProcess(); };
  cam.startTalkBack({ stats: { micFrames: 0 } }, { address: '127.0.0.1', ipv6: false, audioReturnPort: 50000, audioSrtp: Buffer.alloc(30) }, media);
  assert.strictEqual(expected, isTalkBackTimeout, 'the talk-back ffmpeg gets the check');
  assert.strictEqual(isTalkBackTimeout('Doorbell camera talk-back: [in#0/sdp @ 0xf7e43920] Error during demuxing: Operation timed out'), true);
  assert.strictEqual(isTalkBackTimeout('Doorbell camera talk-back: Unknown decoder libfdk_aac'), false);
});

test('ffmpeg output that a check expects is logged as debug, the rest as a warning (2.6.1)', async () => {
  const cam = camera();
  delete (cam as { spawnProcess?: unknown }).spawnProcess; // the real one, running node in place of ffmpeg
  Object.defineProperty(cam, 'ffmpeg', { value: process.execPath });
  const run = (text: string, isExpected: (t: string) => boolean) => new Promise((resolve) => {
    cam.spawnProcess('talk-back', ['-e', `process.stderr.write(${JSON.stringify(text)})`], isExpected).on('close', resolve);
  });
  await run('Error during demuxing: Operation timed out', (t) => /timed out/.test(t));
  await run('something else went wrong', (t) => /timed out/.test(t));
  const lines = cam.log.lines.filter((l) => /^[DW] Doorbell camera talk-back: (Error|something)/.test(l));
  assert.deepStrictEqual(lines, [
    'D Doorbell camera talk-back: Error during demuxing: Operation timed out',
    'W Doorbell camera talk-back: something else went wrong',
  ]);
});

test('Recent events: a live view is noted (with its length, or "no video"); still pictures are not', async () => {
  const settings = resolveSettings({ camera: true, answerMode: 'answer-on-view', host: 'h', token: 't' });
  const noted: Array<[string, string, number]> = [];
  const cam = newCamera({ hap }, quietLog(), settings, () => undefined, (kind, text, t) => noted.push([kind, text, t]));
  const session = (live: boolean, firstPictureAt: number) => ({
    stats: { startedAt: Date.now() - 14_000, live, request: '640x360 30 fps 132 kbps', firstPictureAt, unitsToFfmpeg: 0, framesOut: 0, homekitReports: 0, micFrames: 0 },
    media: { describe: () => 'fake', end: async () => undefined },
    cleanup: [],
    unbind: [],
  });
  cam.active.set('a', session(true, Date.now() - 12_000));
  await cam.stopStream('a', 'viewer closed');
  cam.active.set('b', session(true, 0));
  await cam.stopStream('b', 'the intercom ended the call');
  cam.active.set('c', session(false, 0));
  await cam.stopStream('c', 'viewer closed');
  assert.deepStrictEqual(noted.map(([k, text]) => [k, text]), [['view', 'Live view, 14 s'], ['view', 'Live view: no video (the intercom ended the call)']]);
  assert.ok(noted.every(([, , t]) => Date.now() - t >= 13_900), 'timed from when the view started');
});

// Reconnect after a ring (reconnectSeconds, 2.11.0)

function ringMedia(callObj: object = {}, isRing = true): FakeMedia {
  const m = fakeMedia();
  Object.defineProperty(m, 'isRing', { value: isRing });
  Object.defineProperty(m, 'callObject', { value: callObj });
  let ended = false;
  Object.defineProperty(m, 'isEnded', { get: () => ended });
  m.end = async () => { m.ended++; ended = true; };
  (m as FakeMedia & { markWatched(): void }).markWatched = () => undefined;
  /** The intercom ends the call: ended, then 'end' (as MediaSession.end does). */
  (m as FakeMedia & { finish(reason: string): void }).finish = (reason: string) => { ended = true; m.emit('end', reason); };
  return m;
}
const finish = (m: FakeMedia, reason = 'the intercom ended the call') => (m as FakeMedia & { finish(reason: string): void }).finish(reason);

const keyframeUnits = (): Buffer[] => [[0x67, 1], [0x68, 2], [0x65, ...Array<number>(2100).fill(3)], [0x41, 4]].map((u) => Buffer.from([0, 0, 0, 1, ...u]));

function reconnectCamera(medias: Array<FakeMedia | null>, config: Record<string, unknown> = {}) {
  const all = { camera: true, answerMode: 'answer-on-view', host: 'h', token: 't', talkBack: false, liveViewWithoutRing: true, reconnectSeconds: 1, ...config };
  // Short windows for the tests (the settings raise 1-24 s to 25 s): set directly.
  const settings = { ...resolveSettings(all), reconnectMs: Number(all.reconnectSeconds) * 1000 };
  const asked: number[] = [];
  // Like CallHandler.startMedia: every viewer of a call gets its media; once it ends, the next.
  const call = {
    canCallPanel: true,
    startMedia: async () => {
      asked.push(Date.now());
      while (medias.length > 1 && (medias[0] as { isEnded?: boolean } | null)?.isEnded !== false) medias.shift();
      return medias[0] ?? null;
    },
  };
  const cam = newCamera({ hap }, quietLog(), settings, () => call);
  cam.keyframes.leftoverGapMs = 0;
  cam.spawned = [];
  cam.spawnProcess = (what) => { const p = fakeProcess(); cam.spawned.push([what, p]); return p; };
  internals<{ reconnectTiming: object }>(cam).reconnectTiming = { firstMs: 30, retryMs: 20, videoWaitMs: 60, heldFrameMs: 10 };
  let forced = 0;
  cam.controller.forceStopStreamingSession = () => forced++;
  return { cam, asked, forced: () => forced };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const videoOf = (cam: TestCamera) => cam.spawned.filter(([w]) => w === 'video').map(([, p]) => p);

test('reconnect: when the intercom ends a ring\'s call, the views stay on the last picture and get the panel\'s new call (2.11.0)', async () => {
  const ring = ringMedia();
  const own = ringMedia({}, false);
  const { cam, asked, forced } = reconnectCamera([ring, own]);
  for (const id of ['ffffffff-1', 'ffffffff-2']) {
    pending(cam, id);
    await cam.startStream(id, request(id));
  }
  for (const u of keyframeUnits()) ring.emit('video', u);
  finish(ring);
  assert.strictEqual(forced(), 0, 'the views are not stopped');
  assert.strictEqual(cam.active.size, 2);
  assert.strictEqual(ring.listenerCount('video'), 1, 'only the keyframe cache still listens to the ended call');
  const before = videoOf(cam).map((p) => p.stdin.written.length);
  await sleep(25);
  const held = videoOf(cam).map((p, i) => p.stdin.written.length - before[i]);
  assert.ok(held.every((n) => n >= 1), `the last picture again while waiting: ${held.join(', ')}`);
  assert.strictEqual(asked.length, 2, 'one media request per view, for the ring');
  // the panel is called again after firstMs; its video comes
  while (asked.length < 3) await sleep(5);
  await sleep(5);
  own.emit('video', Buffer.from([0, 0, 0, 1, 0x67, 9]));
  await sleep(5);
  assert.strictEqual(own.listenerCount('video'), 1 + 2, 'the keyframe cache and both views');
  const n = videoOf(cam).map((p) => p.stdin.written.length);
  // the new call's first parameters (SPS), seen while waiting, were replayed to the views, so
  // they decode from there: every unit after it reaches them
  own.emit('video', Buffer.from([0, 0, 0, 1, 0x41, 9]));
  own.emit('video', Buffer.from([0, 0, 0, 1, 0x67, 9]));
  own.emit('video', Buffer.from([0, 0, 0, 1, 0x41, 9]));
  assert.deepStrictEqual(videoOf(cam).map((p) => p.stdin.written.length), n.map((x) => x + 3), 'both views get the new call, from its first keyframe');
  await sleep(30);
  const after = videoOf(cam).map((p) => p.stdin.written.length);
  assert.deepStrictEqual(after, n.map((x) => x + 3), 'no more held pictures once live');
  for (const id of ['ffffffff-1', 'ffffffff-2']) await cam.stopStream(id, 'test');
  assert.strictEqual(own.ended, 1, 'the new call ends with the last viewer');
});

test('reconnect: the views end if the panel takes no new call in time (2.11.0)', async () => {
  const ring = ringMedia();
  const { cam, asked, forced } = reconnectCamera([ring, null, null, null, null, null, null, null, null, null, null, null], { reconnectSeconds: 1 });
  internals<{ reconnectTiming: { firstMs: number } }>(cam).reconnectTiming.firstMs = 30;
  pending(cam, 'gggggggg-1');
  await cam.startStream('gggggggg-1', request('gggggggg-1'));
  for (const u of keyframeUnits()) ring.emit('video', u);
  finish(ring);
  while (cam.active.size > 0) await sleep(20);
  assert.strictEqual(forced(), 1);
  assert.ok(asked.length > 2, `tried again: ${asked.length - 1}`);
});

test('reconnect: not for a call we ended, an own call, or with reconnectSeconds 0 (2.11.0)', async () => {
  for (const [config, media, reason] of [
    [{}, ringMedia(), 'viewer left elsewhere'],
    [{}, ringMedia({}, false), 'the intercom ended the call'],
    [{ reconnectSeconds: 0 }, ringMedia(), 'the intercom ended the call'],
    [{ liveViewWithoutRing: false }, ringMedia(), 'the intercom ended the call'],
  ] as const) {
    const { cam, forced } = reconnectCamera([media], config);
    if ('liveViewWithoutRing' in config) internals<{ getCall: () => { canCallPanel: boolean } }>(cam).getCall().canCallPanel = false;
    pending(cam, 'hhhhhhhh-1');
    await cam.startStream('hhhhhhhh-1', request('hhhhhhhh-1'));
    finish(media, reason);
    await sleep(5);
    assert.strictEqual(forced(), 1, JSON.stringify(config) + reason);
    assert.strictEqual(cam.active.size, 0);
  }
});

test('reconnect: a view opened while waiting joins the wait instead of calling the busy panel; the last one leaving stops it (2.11.0)', async () => {
  const ring = ringMedia();
  const { cam, asked } = reconnectCamera([ring, ringMedia({}, false)]);
  internals<{ reconnectTiming: { firstMs: number } }>(cam).reconnectTiming.firstMs = 200;
  pending(cam, 'iiiiiiii-1');
  await cam.startStream('iiiiiiii-1', request('iiiiiiii-1'));
  for (const u of keyframeUnits()) ring.emit('video', u);
  finish(ring);
  pending(cam, 'iiiiiiii-2');
  await cam.startStream('iiiiiiii-2', request('iiiiiiii-2'));
  assert.strictEqual(asked.length, 1, 'no call to the busy panel (only the first view asked, for the ring)');
  assert.strictEqual(cam.active.size, 2);
  assert.ok(videoOf(cam)[1].stdin.written.length >= 1, 'the joining view gets the last picture');
  await cam.stopStream('iiiiiiii-1', 'viewer closed');
  await cam.stopStream('iiiiiiii-2', 'viewer closed');
  await sleep(250);
  assert.strictEqual(asked.length, 1, 'nobody waiting: the panel is not called');
});

test('recordReconnect: the recorder keeps the clip open while views will wait, and the reconnected call continues it (2.11.0)', async () => {
  const ringCall = {};
  const ring = ringMedia(ringCall);
  const ownCall = {};
  const own = ringMedia(ownCall, false);
  const { cam } = reconnectCamera([ring, own], { recordReconnect: true });
  const adopted: object[] = [];
  internals<{ recorder: object }>(cam).recorder = { adopt: (c: object) => (adopted.push(c), true), releaseHold: () => undefined, onCallVideo: () => undefined };
  const holdFor = (c: object) => internals<{ reconnectHoldFor(c: object): number }>(cam).reconnectHoldFor(c);
  assert.strictEqual(holdFor(ringCall), 0, 'nobody watching: no hold');
  pending(cam, 'jjjjjjjj-1');
  await cam.startStream('jjjjjjjj-1', request('jjjjjjjj-1'));
  assert.strictEqual(holdFor(ringCall), 1000 + 60, 'reconnectSeconds plus the wait for the video');
  assert.strictEqual(holdFor({}), 0, 'another call');
  for (const u of keyframeUnits()) ring.emit('video', u);
  finish(ring);
  while (own.listenerCount('video') === 0) await sleep(5);
  own.emit('video', Buffer.from([0, 0, 0, 1, 0x67, 9]));
  while (adopted.length === 0) await sleep(5);
  assert.deepStrictEqual(adopted, [ownCall]);
  await cam.stopStream('jjjjjjjj-1', 'test');
});

test('recordReconnect off: no hold, and the reconnected call is not recorded (2.11.0)', async () => {
  const ring = ringMedia();
  const { cam } = reconnectCamera([ring]);
  pending(cam, 'kkkkkkkk-1');
  await cam.startStream('kkkkkkkk-1', request('kkkkkkkk-1'));
  assert.strictEqual(internals<{ reconnectHoldFor(c: object): number }>(cam).reconnectHoldFor((ring as unknown as { callObject: object }).callObject), 0);
  await cam.stopStream('kkkkkkkk-1', 'test');
});

test('reconnect: a new ring while views wait is taken at once, not at the next try (2.11.0 review)', async () => {
  const ring = ringMedia();
  const second = ringMedia();
  const { cam, asked } = reconnectCamera([ring, second]);
  internals<{ reconnectTiming: object }>(cam).reconnectTiming = { firstMs: 60_000, retryMs: 60_000, videoWaitMs: 60, heldFrameMs: 10 };
  pending(cam, 'llllllll-1');
  await cam.startStream('llllllll-1', request('llllllll-1'));
  for (const u of keyframeUnits()) ring.emit('video', u);
  finish(ring);
  await sleep(10);
  assert.strictEqual(asked.length, 1, 'waiting (first try in a minute)');
  cam.ring();
  await sleep(10);
  assert.strictEqual(asked.length, 2, 'the new ring is asked for at once');
  second.emit('video', Buffer.from([0, 0, 0, 1, 0x67, 9]));
  await sleep(10);
  assert.ok(second.listenerCount('video') >= 2, 'the view follows the new ring');
  await cam.stopStream('llllllll-1', 'test');
});

test('reconnect: the last waiting view closing, or giving up, releases the clip held for the ring (2.11.0 review)', async () => {
  for (const how of ['close', 'give up'] as const) {
    const ringCall = {};
    const ring = ringMedia(ringCall);
    const { cam } = reconnectCamera(how === 'close' ? [ring] : [ring, null], { recordReconnect: true, reconnectSeconds: 1 });
    const released: object[] = [];
    internals<{ recorder: object }>(cam).recorder = { adopt: () => true, releaseHold: (c: object) => released.push(c), onCallVideo: () => undefined };
    pending(cam, 'mmmmmmmm-1');
    await cam.startStream('mmmmmmmm-1', request('mmmmmmmm-1'));
    for (const u of keyframeUnits()) ring.emit('video', u);
    finish(ring);
    await sleep(5);
    if (how === 'close') {
      await cam.stopStream('mmmmmmmm-1', 'test');
    } else {
      while (released.length === 0) await sleep(10);
    }
    assert.ok(released.includes(ringCall), `${how}: released`);
  }
});

test('reconnect: in other answer modes a new ring during the wait changes nothing (its call is not answered for a view) (2.11.0 review)', async () => {
  const ring = ringMedia();
  const { cam, asked } = reconnectCamera([ring, null], { answerMode: 'answer-on-open' });
  internals<{ reconnectTiming: object }>(cam).reconnectTiming = { firstMs: 60_000, retryMs: 60_000, videoWaitMs: 60, heldFrameMs: 10 };
  pending(cam, 'nnnnnnnn-1');
  await cam.startStream('nnnnnnnn-1', request('nnnnnnnn-1'));
  for (const u of keyframeUnits()) ring.emit('video', u);
  finish(ring);
  await sleep(10);
  const before = asked.length;
  cam.ring();
  await sleep(10);
  assert.strictEqual(asked.length, before, 'no early try');
  await cam.stopStream('nnnnnnnn-1', 'test');
});

test('reconnect: a ring while a try is running runs the next try at once, after it (2.11.0 review)', async () => {
  const ring = ringMedia();
  const second = ringMedia();
  let release: () => void = () => undefined;
  const { cam, asked } = reconnectCamera([ring, null, second]);
  internals<{ reconnectTiming: object }>(cam).reconnectTiming = { firstMs: 10, retryMs: 60_000, videoWaitMs: 60, heldFrameMs: 10 };
  const call = internals<{ getCall: () => { startMedia: () => Promise<unknown> } }>(cam).getCall();
  const start = call.startMedia;
  let slow = false;
  call.startMedia = async () => {
    if (slow) { slow = false; await new Promise<void>((r) => (release = r)); }
    return start();
  };
  pending(cam, 'oooooooo-1');
  await cam.startStream('oooooooo-1', request('oooooooo-1'));
  for (const u of keyframeUnits()) ring.emit('video', u);
  slow = true;
  finish(ring);
  await sleep(30); // the first try is running (held)
  const during = asked.length;
  cam.ring();
  await sleep(10);
  assert.strictEqual(asked.length, during, 'no second try alongside');
  release();
  await sleep(100);
  assert.strictEqual(asked.length, during + 2, 'the held try, then one more at once, not after a minute');
  await cam.stopStream('oooooooo-1', 'test');
});

test('reconnect: a live view that came back, or waited in vain, says so in Recent events (2.11.1)', async () => {
  for (const back of [true, false]) {
    const ring = ringMedia();
    const own = ringMedia({}, false);
    const { cam } = reconnectCamera(back ? [ring, own] : [ring, null], { reconnectSeconds: 1 });
    const events: string[] = [];
    internals<{ onEvent: (k: string, t: string) => void }>(cam).onEvent = (_k, t) => events.push(t);
    pending(cam, 'pppppppp-1');
    await cam.startStream('pppppppp-1', request('pppppppp-1'));
    for (const u of keyframeUnits()) ring.emit('video', u);
    finish(ring);
    if (back) {
      while (own.listenerCount('video') === 0) await sleep(5);
      own.emit('video', Buffer.from([0, 0, 0, 1, 0x67, 9]));
      await sleep(10);
      await cam.stopStream('pppppppp-1', 'test');
      assert.match(events.join('|'), /Live view, \d+ s \(call ended; back after \d+ s\)/);
    } else {
      while (events.length === 0) await sleep(20);
      assert.match(events.join('|'), /Live view, \d+ s \(call ended; the entrance didn't answer again\)/);
    }
  }
});

test('reconnect: a live view opened while the entrance is busy, that never got a picture back, says so in Recent events (2.11.1 review)', async () => {
  const ring = ringMedia();
  const { cam } = reconnectCamera([ring, null], { reconnectSeconds: 1 });
  internals<{ reconnectTiming: object }>(cam).reconnectTiming = { firstMs: 60_000, retryMs: 60_000, videoWaitMs: 60, heldFrameMs: 10 };
  const events: string[] = [];
  internals<{ onEvent: (k: string, t: string) => void }>(cam).onEvent = (_k, t) => events.push(t);
  pending(cam, 'qqqqqqqq-1');
  await cam.startStream('qqqqqqqq-1', request('qqqqqqqq-1'));
  for (const u of keyframeUnits()) ring.emit('video', u);
  finish(ring);
  await sleep(10);
  pending(cam, 'qqqqqqqq-2');
  await cam.startStream('qqqqqqqq-2', request('qqqqqqqq-2'));
  await sleep(30);
  await cam.stopStream('qqqqqqqq-2', 'test');
  assert.match(events.join('|'), /Live view, \d+ s \(opened while the entrance was busy; it did not answer again\)/);
  await cam.stopStream('qqqqqqqq-1', 'test');
});
