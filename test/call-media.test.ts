
// Fake connection: channels get handles 0x2001, 0x2002, ... in order of opening.
import test from 'node:test';
import assert from 'node:assert';
import { EventEmitter } from 'events';
import { CallHandler, videoSettings, type AnswerMode, type MediaTiming } from '../src/call.js';
import { parseFrame, type CtpFrame } from '../src/ctp.js';
import { buildRtp } from '../src/media.js';
import type { IconaBridgeClient } from '../src/client.js';
import type { Logging } from 'homebridge';
import { doorOf, fake, frameOf, frames, handlerOf, incoming, internals, quietLog, setLog, type FakeMediaClient, type Handler } from './helpers.js';

function fakeClient(): FakeMediaClient {
  const c = new EventEmitter() as FakeMediaClient;
  let next = 0x2001;
  c.opened = [];
  c.closed = [];
  c.handlers = new Map();
  c.media = [];
  c.openChannel = async (name: string, _type?: unknown, _extra?: unknown, _trailing?: unknown, wire = name) => { const h = next++; c.opened.push([name, wire, h]); return { serverChannelId: h }; };
  c.closeHandle = async (_name: string, h: number) => { c.closed.push(h); };
  c.binaryHandlerFor = (h: number) => c.handlers.get(h);
  c.setBinaryHandler = (h: number, fn?: Handler) => (fn ? c.handlers.set(h, fn) : c.handlers.delete(h));
  c.sendOnHandle = async (h: number, data: Buffer) => c.media.push([h, data]);
  return c;
}

function setup(mode: AnswerMode, timing?: Partial<MediaTiming>) {
  const sent: Buffer[] = [];
  const call: CallHandler = new CallHandler(mode, 'SB0000023', 'SB000002', async (f) => {
    sent.push(f);
    // Simulate the intercom: answer the audio request with its own, naming channel 0x3001.
    const fr = parseFrame(f);
    if (fr?.opcode === 0x0011 && fr.body[2] === 0x18) {
      setImmediate(() => void call.onFrame(incoming({ flags: 0x40, conn0: 0x36, conn1: 0x96, seq: 0xb6, ack: 0xd9, body: Buffer.from('00111802000000000130', 'hex'), opcode: 0x0011 }), ['SB000002']));
    }
  }, quietLog(), timing && fake<MediaTiming>(timing));
  const client = fakeClient();
  call.attach(fake<IconaBridgeClient>(client));
  return { call, client, sent };
}

async function ring(call: CallHandler) {
  await call.onFrame(frameOf(frames.invite), ['SB000002']);
  await call.onFrame(frameOf(frames.capabilities), ['SB000002']);
}

const ops = (sent: Buffer[]) => sent.map((f) => frameOf(f)).filter((f) => f.body.length).map((f) => f.opcode.toString(16));

test('video settings block matches the layout used by the Comelit app', () => {
  // <HIHHHHBB: max payload, bitrate, max 800x480, preferred, 16 fps, 0
  assert.strictEqual(videoSettings([320, 240], 0).toString('hex'), 'ffff00000000' + '2003' + 'e001' + '4001' + 'f000' + '1000');
});

test('answer-on-view: viewing answers the ring and requests audio and video', async () => {
  const { call, client, sent } = setup('answer-on-view');
  await ring(call);
  const session = await call.startMedia(false);
  assert.ok(session);
  assert.deepStrictEqual(client.opened.map((o) => o[1]), ['UDPM', 'RTPC', 'RTPC']);
  // echo, capabilities, answer, audio request, voice status 1, audio request again, video request
  assert.deepStrictEqual(ops(sent), ['1', '3', 'c', '11', '70', '11', '11']);
  const video = frameOf(sent.at(-1));
  assert.strictEqual(video.body.subarray(0, 8).toString('hex'), '0011143200000000');
  assert.strictEqual(video.body.readUInt16LE(8), 0x2003);
  const voice = frameOf(sent.at(-3));
  assert.strictEqual(voice.body.subarray(2, 10).toString('latin1'), 'SB100001');
  // the intercom's video arrives on the handle after the one offered, its audio as PT 8
  const got: { video: Buffer[]; audio: Buffer[] } = { video: [], audio: [] };
  session.on('video', (u: Buffer) => got.video.push(u));
  session.on('audio', (a: Buffer) => got.audio.push(a));
  handlerOf(client, 0x2004)(buildRtp({ marker: true, payloadType: 96, sequence: 1, timestamp: 0, ssrc: 2 }, Buffer.from([0x65, 9])));
  handlerOf(client, 0x2002)(buildRtp({ marker: false, payloadType: 8, sequence: 1, timestamp: 0, ssrc: 3 }, Buffer.alloc(160, 0xd5)));
  assert.deepStrictEqual(got.video, [Buffer.from([0, 0, 0, 1, 0x65, 9])]);
  assert.strictEqual(got.audio[0]?.length, 160);
  // talk-back goes to the channel the intercom named (0x3001)
  await session.sendAudio(Buffer.alloc(160));
  assert.strictEqual(client.media[0]?.[0], 0x3001);
  assert.strictEqual(client.media[0]?.[1][1], 0x88); // marker + PT 8
  // closing the view: voice status 0, audio stop, hang up, channels closed
  await session.end('viewer closed');
  assert.deepStrictEqual(ops(sent).slice(-3), ['70', '11', 'e']);
  assert.deepStrictEqual(client.closed.sort(), [0x2001, 0x2002, 0x2003]);
});

test('answer-on-view: unlocking during a ring without viewing answers, opens and hangs up (beta.28)', async () => {
  const { call, sent } = setup('answer-on-view');
  await ring(call);
  const result = await call.openInCall(doorOf({ aptAddress: 'SB100001', outputIndex: 1 }));
  assert.ok(result && result.confirmed);
  // echo, capabilities, answer, open, hang up; no media
  assert.deepStrictEqual(ops(sent), ['1', '3', 'c', '2d', 'e']);
});

test('answer-on-view: unlocking with no call opens the normal way', async () => {
  const { call } = setup('answer-on-view');
  assert.strictEqual(await call.openInCall(doorOf({ aptAddress: 'SB100001', outputIndex: 1 })), null);
});

test('other modes never start media', async () => {
  for (const mode of ['off', 'handshake', 'answer-on-open'] as const) {
    const { call } = setup(mode);
    await ring(call);
    assert.strictEqual(await call.startMedia(false), null, mode);
  }
});

test('media timing: no media within mediaStartTimeoutSeconds ends the call', async () => {
  const { call, sent } = setup('answer-on-view', { startTimeoutMs: 100, silenceMs: 100, videoRefreshMs: 60_000 });
  await ring(call);
  const session = await call.startMedia(false);
  assert.ok(session);
  const reason = await new Promise((r) => session.once('end', r));
  assert.strictEqual(reason, 'no media from the intercom');
  assert.strictEqual(ops(sent).at(-1), 'e'); // hung up
});

test('two viewers at once share one answer and one media setup', async () => {
  const { call, client, sent } = setup('answer-on-view');
  await ring(call);
  const [a, b] = await Promise.all([call.startMedia(false), call.startMedia(false)]);
  assert.strictEqual(a, b);
  assert.ok(a);
  assert.strictEqual(ops(sent).filter((o) => o === 'c').length, 1);
  assert.strictEqual(client.opened.length, 3);
  await a.end('test');
});

test('a failed media setup leaves nothing behind and keeps the call', async () => {
  const { call, client, sent } = setup('answer-on-view');
  await ring(call);
  const open = client.openChannel;
  client.openChannel = async (name: string, ...rest: unknown[]) => {
    if (name === 'RTPC-video') throw new Error('refused');
    return open(name, ...rest);
  };
  await assert.rejects(call.startMedia(false), /refused/);
  assert.ok(!ops(sent).includes('e'), 'not hung up');
  assert.deepStrictEqual(client.closed.sort(), [0x2001, 0x2002]);
  client.openChannel = open;
  const retry = await call.startMedia(false); // the next viewer tries again
  assert.ok(retry);
  await retry.end('test');
});

test('a new ring drops calls that have ended', async () => {
  const { call } = setup('handshake');
  await ring(call);
  const ended = call.activeCall();
  assert.ok(ended);
  ended.ended = true;
  const invite = frameOf(frames.invite);
  const next = { ...invite, conn0: invite.conn0 ^ 0x01 }; // another connection: a new call
  await call.onFrame(next, ['SB000002']);
  assert.strictEqual(internals<{ calls: Map<unknown, unknown> }>(call).calls.size, 1);
  assert.strictEqual(call.activeCall()?.conn0, next.conn0);
});

test('the intercom audio request that arrives before ours is used for talk-back, without waiting (6741W, 2026-11-08)', async () => {
  const sent: Buffer[] = [];
  const call: CallHandler = new CallHandler('answer-on-view', 'SB0000023', 'SB000002', async (f) => {
    sent.push(f);
    // As captured: right after our answer the intercom sends its own audio request, naming
    // the RTPC channel it opened (0xb567 = 46439).
    if (parseFrame(f)?.opcode === 0x000c) {
      setImmediate(() => void call.onFrame(incoming({ flags: 0x40, conn0: 0x36, conn1: 0x96, seq: 177, ack: 143, body: Buffer.from('001118020000000067b5', 'hex'), opcode: 0x0011 }), ['SB000002']));
    }
  }, quietLog());
  const client = fakeClient();
  call.attach(fake<IconaBridgeClient>(client));
  await ring(call);
  const t0 = Date.now();
  const session = await call.startMedia(false);
  assert.ok(session);
  // 1.5 s for the answer (the intercom sends no SETUP_ACK back), but not 3 s more for its audio request
  assert.ok(Date.now() - t0 < 2500, `media started in ${Date.now() - t0} ms`);
  await session.sendAudio(Buffer.alloc(160));
  assert.strictEqual(client.media[0]?.[0], 0xb567);
  await session.end('done');
});

test('video without a keyframe asks for video again; the SPS is logged with its size', async () => {
  const { call, client, sent } = setup('answer-on-view');
  const log = quietLog();
  setLog(call, log);
  await ring(call);
  const session = await call.startMedia(false);
  assert.ok(session);
  setLog(session, log);
  const before = ops(sent).filter((o) => o === '11').length;
  handlerOf(client, 0x2004)(buildRtp({ marker: true, payloadType: 96, sequence: 1, timestamp: 0, ssrc: 2 }, Buffer.from([0x41, 9])));
  await new Promise((r) => setTimeout(r, 1700));
  assert.strictEqual(ops(sent).filter((o) => o === '11').length, before + 1, 'one extra video request');
  const sps = Buffer.from('6742c00cd90141fb011000000300100000030200f142a480', 'hex');
  handlerOf(client, 0x2004)(buildRtp({ marker: true, payloadType: 96, sequence: 2, timestamp: 0, ssrc: 2 }, sps));
  assert.ok(log.lines.some((l) => /call: video 320x240/.test(l)), log.lines.join('\n'));
  await session.sendAudio(Buffer.alloc(160));
  await session.end('done');
  assert.ok(log.lines.some((l) => /talk-back sent=1/.test(l)));
  // after the end, late packets on the media channels are dropped quietly (released after 5 s)
  assert.ok(client.handlers.size > 0);
  for (const fn of client.handlers.values()) {
    fn(Buffer.alloc(20));
  }
  assert.ok(!log.lines.some((l) => /unknown channel/.test(l)));
});

test('doctor mode: a forced open answers and opens even with answering in handshake mode', async () => {
  const { call, sent } = setup('handshake');
  await ring(call);
  const door = doorOf({ name: 'Entrance', index: 0, outputIndex: 1, aptAddress: 'SB100001' });
  assert.strictEqual(await call.openInCall(door, false), null, 'not without force');
  const result = await call.openInCall(door, true);
  assert.deepStrictEqual(result, { confirmed: true });
  const o = ops(sent);
  assert.ok(o.indexOf('c') >= 0 && o.indexOf('2d') > o.indexOf('c'), `answer, then open: ${o.join(' ')}`);
  assert.ok(o.indexOf('e') > o.indexOf('2d'), 'hung up afterwards');
});

test('data from the intercom is acknowledged, including the keepalive probe of an unanswered ring', async () => {
  const sent: CtpFrame[] = [];
  const call = new CallHandler('answer-on-view', 'SB0000023', 'SB000002', async (f) => { sent.push(frameOf(f)); }, quietLog());
  await ring(call); // INVITE (seq b4) and capabilities (seq b5): answered with our echo and capabilities
  const acks = () => sent.filter((f) => f.flags === 0x00);
  assert.strictEqual(acks().length, 0, 'capabilities are acknowledged by our own capabilities');
  const ackNow = sent.at(-1)?.ack;
  // 20 s later: an empty data frame that doesn't consume a sequence number (seen 2026-11-08 22:07)
  const probe = incoming({ flags: 0x40, conn0: 0x36, conn1: 0x96, seq: 0xb6, ack: 0xd9, body: Buffer.alloc(0), opcode: -1 });
  await call.onFrame(probe, ['SB000002']);
  assert.strictEqual(acks().length, 1);
  assert.strictEqual(acks()[0]?.ack, ackNow, 'probe acknowledged without advancing');
  assert.strictEqual(acks()[0]?.conn0, 0x36 ^ 0x80, 'on our side of the connection');
  // it was sent again: acknowledged again
  await call.onFrame(probe, ['SB000002']);
  assert.strictEqual(acks().length, 2);
  // the intercom's media request (data with a body): acknowledged, ack advanced
  await call.onFrame(incoming({ flags: 0x40, conn0: 0x36, conn1: 0x96, seq: 0xb6, ack: 0xd9, body: Buffer.from('001118020000000067b5', 'hex'), opcode: 0x0011 }), ['SB000002']);
  assert.strictEqual(acks().length, 3);
  assert.strictEqual(acks()[2]?.ack, 0xb7);
  // plain acks from the intercom are not acknowledged back
  await call.onFrame(incoming({ flags: 0x00, conn0: 0x36, conn1: 0x96, seq: 0xb7, ack: 0xd9, body: Buffer.alloc(0), opcode: -1 }), ['SB000002']);
  assert.strictEqual(acks().length, 3);
});

const release = (call: CallHandler) => call.onFrame(incoming({ flags: 0x40, conn0: 0x36, conn1: 0x96, seq: 0xc0, ack: 0xd9, body: Buffer.from('000e0000', 'hex'), opcode: 0x000e }), ['SB000002']);

test('a call the intercom ends while its media is being set up is not kept (beta.26)', async () => {
  const { call, client } = setup('answer-on-view');
  await ring(call);
  const open = client.openChannel;
  client.openChannel = async (name: string, ...rest: unknown[]) => {
    const r = await open(name, ...rest);
    if (name === 'RTPC-video') await release(call);
    return r;
  };
  const session = await call.startMedia(false).catch(() => null);
  assert.strictEqual(session, null);
  assert.strictEqual(call.busy(), false);
  assert.deepStrictEqual(client.closed.sort(), client.opened.map((o) => o[2]).sort(), 'all channels closed');
});

test('an open without a viewer does not hang up if a live view starts meanwhile (beta.26)', async () => {
  const { call, sent } = setup('answer-on-view');
  await ring(call);
  const door = doorOf({ name: 'Entrance', index: 0, outputIndex: 1, aptAddress: 'SB100001' });
  const opening = call.openInCall(door, true);
  // answering takes 1.5 s, the open waits 4 s for a reply, then 1.5 s before hanging up: view in that pause
  await new Promise((r) => setTimeout(r, 6000));
  const session = await call.startMedia(false);
  assert.ok(session);
  await opening;
  assert.ok(!ops(sent).includes('e'), `not hung up: ${ops(sent).join(' ')}`);
  await session.end('test');
});

test('a live view that fails to start in the pause after an open still lets the call be hung up (beta.26)', async () => {
  const { call, client, sent } = setup('answer-on-view');
  await ring(call);
  client.openChannel = async () => { throw new Error('refused'); };
  const door = doorOf({ name: 'Entrance', index: 0, outputIndex: 1, aptAddress: 'SB100001' });
  const opening = call.openInCall(door, true);
  await new Promise((r) => setTimeout(r, 6000));
  await assert.rejects(call.startMedia(false), /refused/);
  await opening;
  assert.strictEqual(ops(sent).at(-1), 'e', `hung up: ${ops(sent).join(' ')}`);
});

// Up to 3 s: without recording, the preview stays 2.3 s after its picture, for a fresh keyframe after the intercom's old one (2.3.3).
const until = async (cond: () => unknown) => { for (let i = 0; i < 600 && !cond(); i++) await new Promise((r) => setTimeout(r, 5)); };

test('ring preview: asks for video during the ring without answering, takes the keyframe, then closes its channels (test build)', async () => {
  const { call, client, sent } = setup('answer-on-view');
  const units: Buffer[] = [];
  call.enablePreview({ hd: false, onVideo: (c, u) => units.push(u) });
  await ring(call);
  await until(() => ops(sent).length >= 3);
  // echo, capabilities, then the video request; no answer (0c), no audio
  assert.deepStrictEqual(ops(sent), ['1', '3', '11']);
  assert.strictEqual(frameOf(sent[2]).body.subarray(0, 8).toString('hex'), '0011143200000000');
  assert.deepStrictEqual(client.opened.map((o) => o[1]), ['UDPM', 'RTPC']);
  assert.strictEqual(call.busy(), true, 'a planned reconnect waits for the preview');
  handlerOf(client, 0x2003)(buildRtp({ marker: true, payloadType: 96, sequence: 1, timestamp: 0, ssrc: 2 }, Buffer.from([0x67, 1])));
  handlerOf(client, 0x2003)(buildRtp({ marker: true, payloadType: 96, sequence: 2, timestamp: 0, ssrc: 2 }, Buffer.concat([Buffer.from([0x65]), Buffer.alloc(2100, 9)])));
  handlerOf(client, 0x2003)(buildRtp({ marker: true, payloadType: 96, sequence: 3, timestamp: 1, ssrc: 2 }, Buffer.from([0x41, 1])));
  assert.strictEqual(units.length, 3);
  await until(() => client.closed.length === 2);
  assert.deepStrictEqual(client.closed.sort(), [0x2001, 0x2002]);
  assert.strictEqual(call.busy(), false);
  assert.ok(!ops(sent).includes('e'), 'never hangs up');
});

test('ring preview: answering stops it first; the live view opens its own channels (test build)', async () => {
  const { call, client, sent } = setup('answer-on-view');
  call.enablePreview({ hd: false, onVideo: () => undefined });
  await ring(call);
  await until(() => ops(sent).length >= 3);
  const session = await call.startMedia(false);
  assert.ok(session);
  assert.deepStrictEqual(client.closed.sort(), [0x2001, 0x2002], 'the preview channels closed before answering');
  assert.deepStrictEqual(ops(sent).slice(2, 4), ['11', 'c']);
  await session.end('test');
});

test('ring preview: the intercom ending the call stops it, without hanging up (test build)', async () => {
  const { call, client, sent } = setup('answer-on-view');
  call.enablePreview({ hd: false, onVideo: () => undefined });
  await ring(call);
  await until(() => ops(sent).length >= 3);
  await release(call);
  await until(() => client.closed.length === 2);
  assert.deepStrictEqual(client.closed.sort(), [0x2001, 0x2002]);
  assert.ok(!ops(sent).includes('e'));
});

test('ring preview off: nothing is asked during the ring', async () => {
  const { call, client, sent } = setup('answer-on-view');
  await ring(call);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepStrictEqual(ops(sent), ['1', '3']);
  assert.deepStrictEqual(client.opened, []);
});

test('an open whose call ends while answering opens the normal way (beta.29)', async () => {
  const { call, sent } = setup('answer-on-view');
  await ring(call);
  const opening = call.openInCall(doorOf({ aptAddress: 'SB100001', outputIndex: 1 }));
  await until(() => ops(sent).includes('c'));
  await release(call);
  assert.strictEqual(await opening, null);
  assert.ok(!ops(sent).includes('2d'), 'no open sent into the ended call');
});

test('previewOn: only with calls followed and the preview set', () => {
  const a = setup('off').call;
  a.enablePreview({ hd: false, onVideo: () => undefined });
  assert.strictEqual(a.previewOn, false);
  const b = setup('answer-on-view').call;
  assert.strictEqual(b.previewOn, false);
  b.enablePreview({ hd: false, onVideo: () => undefined });
  assert.strictEqual(b.previewOn, true);
});

test('ring preview: an empty (black) first keyframe is skipped, the next real one stops the preview (2.1.1)', async () => {
  const { call, client } = setup('answer-on-view');
  let empty = 0;
  call.enablePreview({ hd: false, onVideo: () => undefined, onEmptyKeyframe: () => empty++ });
  await ring(call);
  await until(() => client.handlers.get(0x2003));
  const send = (seq: number, payload: Buffer) => handlerOf(client, 0x2003)(buildRtp({ marker: true, payloadType: 96, sequence: seq, timestamp: seq, ssrc: 2 }, payload));
  send(1, Buffer.from([0x67, 1]));
  send(2, Buffer.concat([Buffer.from([0x65]), Buffer.alloc(1000)])); // black: about 1 KB
  send(3, Buffer.from([0x41, 1]));
  await new Promise((r) => setTimeout(r, 700));
  assert.strictEqual(empty, 1);
  assert.deepStrictEqual(client.closed, [], 'still waiting for a real picture');
  send(4, Buffer.concat([Buffer.from([0x65]), Buffer.alloc(3000, 7)]));
  send(5, Buffer.from([0x41, 2]));
  await until(() => client.closed.length === 2);
  assert.strictEqual(client.closed.length, 2, 'stopped after the real picture');
});

test('recording: the preview keeps running after the picture while a ring is recorded, and the listener hears the video and the end (2.3.0)', async () => {
  const { call, client, sent } = setup('handshake');
  const heard: Array<[string, number?]> = [];
  call.setCallListener({ video: (c, u) => heard.push(['video', u.length]), audio: (c, a) => heard.push(['audio', a.length]), ended: () => heard.push(['ended']) });
  call.enablePreview({ hd: false, onVideo: () => undefined, keepRunning: () => true });
  await ring(call);
  await until(() => client.handlers.get(0x2003));
  // Recording: a sound channel too, before the video's, and a sound request without answering.
  assert.deepStrictEqual(client.opened.map((o) => o[0]), ['UDPM', 'RTPC-audio', 'RTPC-video']);
  await until(() => sent.some((f) => frameOf(f).body.subarray(0, 4).equals(Buffer.from('00111802', 'hex'))));
  assert.ok(!ops(sent).includes('c') && !ops(sent).includes('70'), 'not answered, no voice status');
  handlerOf(client, 0x2002)(buildRtp({ marker: false, payloadType: 8, sequence: 1, timestamp: 1, ssrc: 3 }, Buffer.alloc(160, 0xd5)));
  assert.deepStrictEqual(heard, [['audio', 160]], 'the intercom\'s sound during the ring goes to the listener');
  const send = (seq: number, payload: Buffer) => handlerOf(client, 0x2003)(buildRtp({ marker: true, payloadType: 96, sequence: seq, timestamp: seq, ssrc: 2 }, payload));
  send(1, Buffer.from([0x67, 1]));
  send(2, Buffer.concat([Buffer.from([0x65]), Buffer.alloc(3000, 7)]));
  send(3, Buffer.from([0x41, 1]));
  await new Promise((r) => setTimeout(r, 1200));
  assert.deepStrictEqual(client.closed, [], 'still receiving video for the recording');
  send(4, Buffer.from([0x41, 2]));
  assert.strictEqual(heard.filter((h) => h[0] === 'video').length, 4);
  await release(call);
  await until(() => client.closed.length === 3);
  assert.deepStrictEqual(heard.at(-1), ['ended']);
});

test('recording: the preview stops once the intercom stops sending video (2.3.0)', async () => {
  const { call, client } = setup('handshake');
  call.enablePreview({ hd: false, onVideo: () => undefined, keepRunning: () => true });
  await ring(call);
  await until(() => client.handlers.get(0x2003));
  const send = (seq: number, payload: Buffer) => handlerOf(client, 0x2003)(buildRtp({ marker: true, payloadType: 96, sequence: seq, timestamp: seq, ssrc: 2 }, payload));
  send(1, Buffer.from([0x67, 1]));
  send(2, Buffer.concat([Buffer.from([0x65]), Buffer.alloc(3000, 7)]));
  send(3, Buffer.from([0x41, 1]));
  await new Promise((r) => setTimeout(r, 3500));
  assert.deepStrictEqual(client.closed, [], 'not yet');
  await new Promise((r) => setTimeout(r, 1000));
  assert.strictEqual(client.closed.length, 3, '4 s without video: channels closed');
  assert.strictEqual(call.busy(), false);
});

test('doctor mode / Next Visitor: turned off while the call is being answered, the call is hung up instead of opening (2.3.0)', async () => {
  const { call, sent } = setup('handshake');
  await ring(call);
  const door = doorOf({ name: 'Entrance', index: 0, outputIndex: 1, aptAddress: 'SB100001' });
  let wanted = true;
  const opening = call.openInCall(door, true, () => wanted);
  wanted = false; // the switch goes off while answering
  assert.strictEqual(await opening, null);
  const o = ops(sent);
  assert.ok(o.includes('c') && !o.includes('2d'), `answered, not opened: ${o.join(' ')}`);
  assert.strictEqual(o.at(-1), 'e', 'hung up');
});

test('recording: answering stops the preview\'s sound first, and the intercom\'s reply to it is not taken as the call\'s talk-back channel (2.3.0 review)', async () => {
  const { call, client, sent } = setup('answer-on-view');
  call.enablePreview({ hd: false, onVideo: () => undefined, keepRunning: () => true });
  await ring(call);
  await until(() => client.handlers.get(0x2003));
  const asked = () => sent.some((f) => frameOf(f).body.subarray(0, 4).equals(Buffer.from('00111802', 'hex')));
  for (let i = 0; i < 4 && !asked(); i++) await until(asked); // after the video request's 2 s wait
  assert.ok(asked(), 'the preview asked for sound');
  await new Promise((r) => setTimeout(r, 20)); // the fake intercom replies with its own sound request
  const c = call.activeCall();
  assert.ok(c);
  assert.strictEqual(c.panelAudioHandle, undefined, 'a reply during the ring is not for the call');
  await call.answer(c);
  const bodies = sent.map((f) => frameOf(f).body.toString('hex'));
  const stop = bodies.findIndex((b) => b.startsWith('00119802'));
  const answer = bodies.findIndex((b) => b.startsWith('000c'));
  assert.ok(stop >= 0 && stop < answer, `sound stop, then answer: ${bodies.join(' ')}`);
});

test('doctor mode / Next Visitor: turned off while a live view is answering, the live view keeps the call (2.3.0 review)', async () => {
  const { call, sent } = setup('answer-on-view');
  await ring(call);
  const c = call.activeCall();
  assert.ok(c);
  c.mediaStarting = new Promise(() => undefined); // a live view is starting
  const door = doorOf({ name: 'Entrance', index: 0, outputIndex: 1, aptAddress: 'SB100001' });
  assert.strictEqual(await call.openInCall(door, true, () => false), null);
  assert.ok(!ops(sent).includes('e'), 'not hung up');
  assert.ok(!ops(sent).includes('2d'), 'not opened');
});

test('call log (debug): sound packets that never arrived are counted by sequence number, with the longest pause (2.3.0-beta.5)', async () => {
  const { call, client } = setup('answer-on-view');
  const lines: string[] = [];
  setLog(call, fake<Logging>({ ...quietLog(), debug: (m: string) => lines.push(m) }));
  await ring(call);
  const session = await call.startMedia(false);
  assert.ok(session);
  const audio = (seq: number) => handlerOf(client, 0x2002)(buildRtp({ marker: false, payloadType: 8, sequence: seq, timestamp: seq * 160, ssrc: 3 }, Buffer.alloc(160, 0xd5)));
  audio(1);
  audio(2);
  await new Promise((r) => setTimeout(r, 120));
  audio(10); // 7 never came, after a pause
  await session.end('viewer closed');
  const line = lines.find((l) => l.startsWith('call: sound from the intercom'));
  assert.match(line ?? '', /3 packets, 7 never arrived \(0\.1 s\), longest pause 0\.1 s/);
});

test('a video request that can\'t be sent is in the debug log, and the view goes on (2.6.0)', async () => {
  const log = quietLog();
  let failing = false;
  const call: CallHandler = new CallHandler('answer-on-view', 'SB0000023', 'SB000002', async (f) => {
    if (failing) throw new Error('socket closed');
    const fr = parseFrame(f);
    if (fr?.opcode === 0x0011 && fr.body[2] === 0x18) {
      setImmediate(() => void call.onFrame(incoming({ flags: 0x40, conn0: 0x36, conn1: 0x96, seq: 0xb6, ack: 0xd9, body: Buffer.from('00111802000000000130', 'hex'), opcode: 0x0011 }), ['SB000002']));
    }
  }, log, fake<MediaTiming>({ videoRefreshMs: 20 }));
  call.attach(fake<IconaBridgeClient>(fakeClient()));
  await ring(call);
  const session = await call.startMedia(false);
  assert.ok(session);
  failing = true; // the connection goes; the periodic video request now fails
  await new Promise((r) => setTimeout(r, 80));
  await session.end('viewer closed'); // first, so a failed check can't leave the refresh timer running
  assert.ok(log.lines.includes('D call: video request not sent: socket closed'), log.lines.join('\n'));
});

test('recordAfterOpen: an open without a viewer in a ring being recorded keeps the call up and starts its video for the recording (2.10.0)', async () => {
  const { call, client, sent } = setup('answer-on-open', { startTimeoutMs: 60_000, silenceMs: 60_000, videoRefreshMs: 60_000 });
  const recorded: Buffer[] = [];
  const kept: object[] = [];
  call.setCallListener({ video: (_c, u) => recorded.push(u), ended: () => undefined, keepRecording: (c) => (kept.push(c), true) });
  await ring(call);
  const door = doorOf({ name: 'Entrance', index: 0, outputIndex: 1, aptAddress: 'SB100001' });
  const result = await call.openInCall(door);
  assert.ok(result?.confirmed);
  assert.strictEqual(kept.length, 1, 'asked once');
  const o = ops(sent);
  // answer, open, then the media setup (audio request, voice status, audio request, video request); no hang-up
  assert.ok(o.indexOf('2d') > o.indexOf('c'), `answer, then open: ${o.join(' ')}`);
  assert.ok(o.lastIndexOf('11') > o.indexOf('2d'), `video requested after the open: ${o.join(' ')}`);
  assert.ok(!o.includes('e'), `not hung up: ${o.join(' ')}`);
  assert.deepStrictEqual(client.opened.map((o) => o[1]), ['UDPM', 'RTPC', 'RTPC']);
  // the call's video goes to the recording
  handlerOf(client, 0x2004)(buildRtp({ marker: true, payloadType: 96, sequence: 1, timestamp: 0, ssrc: 2 }, Buffer.from([0x65, 9])));
  assert.deepStrictEqual(recorded, [Buffer.from([0, 0, 0, 1, 0x65, 9])]);
  // the intercom ends the call: the media ends without our hang-up
  await release(call);
  await until(() => client.closed.length === 3);
  assert.ok(!ops(sent).includes('e'), 'never hung up by us');
  assert.deepStrictEqual(client.closed.sort(), [0x2001, 0x2002, 0x2003]);
});

test('recordAfterOpen: a ring not being recorded is hung up after the open, as before (2.10.0)', async () => {
  const { call, client, sent } = setup('answer-on-open');
  call.setCallListener({ video: () => undefined, ended: () => undefined, keepRecording: () => false });
  await ring(call);
  const result = await call.openInCall(doorOf({ aptAddress: 'SB100001', outputIndex: 1 }));
  assert.ok(result?.confirmed);
  assert.deepStrictEqual(ops(sent), ['1', '3', 'c', '2d', 'e']);
  assert.strictEqual(client.opened.length, 0, 'no media');
});

test('recordAfterOpen: media that fails to start after the open still lets the call be hung up (2.10.0)', async () => {
  const { call, client, sent } = setup('answer-on-open');
  call.setCallListener({ video: () => undefined, ended: () => undefined, keepRecording: () => true });
  client.openChannel = async () => { throw new Error('refused'); };
  await ring(call);
  const result = await call.openInCall(doorOf({ aptAddress: 'SB100001', outputIndex: 1 }));
  assert.ok(result?.confirmed);
  assert.strictEqual(ops(sent).at(-1), 'e', `hung up: ${ops(sent).join(' ')}`);
});

test('recordAfterOpen: doctor mode in handshake mode: an extra buzz goes inside the call kept up for the recording (2.10.0)', async () => {
  const { call, sent } = setup('handshake', { startTimeoutMs: 60_000, silenceMs: 60_000, videoRefreshMs: 60_000 });
  call.setCallListener({ video: () => undefined, ended: () => undefined, keepRecording: () => true });
  await ring(call);
  const door = doorOf({ name: 'Entrance', index: 0, outputIndex: 1, aptAddress: 'SB100001' });
  assert.ok((await call.openInCall(door, true))?.confirmed);
  // buzz 2 (extraBuzzes → openOnce → openInCall without force): inside the call, not a separate open
  const second = await call.openInCall(door);
  assert.ok(second?.confirmed, 'opened in the call');
  assert.strictEqual(ops(sent).filter((o) => o === '2d').length, 2);
  assert.ok(!ops(sent).includes('e'), `still up: ${ops(sent).join(' ')}`);
  await release(call);
});

test('recordAfterOpen: without a kept-up call, handshake mode still opens the normal way (2.10.0)', async () => {
  const { call } = setup('handshake');
  await ring(call);
  assert.strictEqual(await call.openInCall(doorOf({ aptAddress: 'SB100001', outputIndex: 1 })), null);
});

test('recordAfterOpen: when the recording ends, the call kept up for it is hung up (2.10.0)', async () => {
  const { call, client, sent } = setup('answer-on-open', { startTimeoutMs: 60_000, silenceMs: 60_000, videoRefreshMs: 60_000 });
  let stop: (() => void) | undefined;
  call.setCallListener({ video: () => undefined, ended: () => undefined, keepRecording: (_c, s) => ((stop = s), true) });
  await ring(call);
  assert.ok((await call.openInCall(doorOf({ aptAddress: 'SB100001', outputIndex: 1 })))?.confirmed);
  assert.ok(stop);
  assert.ok(!ops(sent).includes('e'));
  stop();
  await until(() => client.closed.length === 3);
  assert.strictEqual(ops(sent).at(-1), 'e', `hung up: ${ops(sent).join(' ')}`);
});

test('recordAfterOpen: the call\'s video is asked in the ring preview\'s quality (2.10.0)', async () => {
  const { call, sent } = setup('answer-on-open', { startTimeoutMs: 60_000, silenceMs: 60_000, videoRefreshMs: 60_000 });
  call.enablePreview({ hd: true, onVideo: () => undefined });
  call.setCallListener({ video: () => undefined, ended: () => undefined, keepRecording: () => true });
  await ring(call);
  await until(() => ops(sent).length >= 3);
  const before = sent.length;
  assert.ok((await call.openInCall(doorOf({ aptAddress: 'SB100001', outputIndex: 1 })))?.confirmed);
  const videoRequests = sent.slice(before).map((f) => frameOf(f)).filter((f) => f.body.subarray(0, 4).toString('hex') === '00111432');
  assert.ok(videoRequests.length >= 1);
  const hd = videoSettings([800, 480], 0).toString('hex');
  assert.ok(videoRequests.every((f) => f.body.toString('hex').includes(hd.slice(12))), 'HD video settings');
  await release(call);
});

test('a ring the intercom ends is passed on as ended once, though the clean-up sees it again (2.11.0 review)', async () => {
  const { call } = setup('answer-on-view');
  const ended: object[] = [];
  call.setCallListener({ video: () => undefined, ended: (c) => ended.push(c) });
  await ring(call);
  await release(call);
  assert.strictEqual(ended.length, 1, 'on the RELEASE');
  call.busy(); // activeCall() drops the ended call
  call.ringingCall();
  assert.strictEqual(ended.length, 1, 'not again from the clean-up');
});

test('CallHandler + recorder: a held clip survives the clean-up of its ended ring and goes on with the reconnected call (2.11.0 review)', async () => {
  const { call } = setup('answer-on-view');
  const { RingRecorder } = await import('../src/recording.js');
  const motion: boolean[] = [];
  const r = new RingRecorder(quietLog(), (on) => motion.push(on), () => false, () => { throw new Error('not spawned here'); });
  r.leftoverGapMs = 0;
  r.updateRecordingActive(true);
  r.updateRecordingConfiguration(fake({ videoCodec: { resolution: [1280, 720, 15], parameters: { bitRate: 800 } }, mediaContainerConfiguration: { fragmentLength: 4000 } }));
  const held: { call?: object } = {};
  r.reconnectHold = (c) => (c === held.call ? 30_000 : 0);
  call.setCallListener({ video: (c, u) => r.onCallVideo(c, u), ended: (c) => r.onCallEnded(c) });
  await ring(call);
  const ringCall = call.ringingCall();
  assert.ok(ringCall);
  held.call = ringCall;
  const idr = Buffer.concat([Buffer.from([0, 0, 0, 1, 0x65, 0x88]), Buffer.alloc(3000, 7)]);
  for (const u of [Buffer.from([0, 0, 0, 1, 0x67, 1]), Buffer.from([0, 0, 0, 1, 0x68, 1]), idr, Buffer.from([0, 0, 0, 1, 0x41, 1])]) r.onCallVideo(ringCall, u);
  assert.deepStrictEqual(motion, [true], 'recording');
  await release(call);
  call.busy(); // the second end notice that used to end the held clip
  const own = {};
  assert.deepStrictEqual(motion, [true], 'still recording after both end notices');
  assert.strictEqual(r.adopt(own), true, 'still held: adopted');
  r.shutdown();
});
