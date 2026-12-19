/**
 * Experimental: a HomeKit doorbell camera showing the intercom's video and audio.
 *
 * The intercom only sends media inside a call, so live video works while a ring is in
 * progress and the call is answered (`answerMode: answer-on-view`): opening the live view
 * answers the ring, like pressing Answer in the Comelit app. Without a call the camera
 * shows a still image.
 *
 * Video arrives as H.264, audio as G.711 A-law; ffmpeg re-encodes them for HomeKit (SRTP),
 * and with talk-back on, HomeKit's microphone audio is turned back into A-law for the
 * intercom's speaker. The ffmpeg arguments follow homebridge-camera-ffmpeg.
 */
import { PREBUFFER_MS, RingRecorder, spawnFfmpeg } from './recording.js';
import { type ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { createSocket, type Socket } from 'dgram';
import { createWriteStream, existsSync, promises as fs, type WriteStream } from 'fs';
import os from 'os';
import path from 'path';
import type {
  API,
  CameraControllerOptions,
  CameraStreamingDelegate,
  DoorbellController,
  Logging,
  PlatformAccessory,
  PrepareStreamCallback,
  PrepareStreamRequest,
  Service,
  SnapshotRequest,
  SnapshotRequestCallback,
  StreamingRequest,
  StreamRequestCallback,
} from 'homebridge';
import type { CallHandler, MediaSession } from './call.js';
import type { Settings } from './config.js';
import { ALAW_FRAME_BYTES, KeyframeCache, nalType } from './media.js';
import { createRequire } from 'node:module';

/** A new viewer of an ongoing call starts from the latest keyframe if it is this recent. */
const FRESH_KEYFRAME_MS = 10_000;
/**
 * After the intercom ends a ring's call with live views open (setting reconnectSeconds): the
 * first call to the panel this long after (it takes a new call about 20 s after one ends: the
 * 14:17:50 view of 2026-12-18 failed 9 s after), then one every RECONNECT_RETRY_MS.
 */
const RECONNECT_FIRST_MS = 20_000;
const RECONNECT_RETRY_MS = 5_000;
/** A reconnected call that sends no video within this long is ended and tried again. */
const RECONNECT_VIDEO_WAIT_MS = 8_000;
/** While waiting, the last picture is sent to the views again this often (the Home app would freeze or give up). */
const HELD_FRAME_MS = 1_000;

/** Live views kept open after the intercom ended a ring's call, until the panel takes a new one. */
interface Reconnect {
  /** The ring's call that ended (the recorder may hold its clip: released unless adopted). */
  ringCall: object;
  views: Set<string>;
  endedAt: number;
  deadline: number;
  attempts: number;
  timer?: NodeJS.Timeout;
  repeat: NodeJS.Timeout;
  /** A try is running; `again`: run the next at once when it's done (a ring came meanwhile). */
  busy?: boolean;
  again?: boolean;
}

interface PendingSession {
  address: string;
  ipv6: boolean;
  videoPort: number;
  videoReturnPort: number;
  videoSrtp: Buffer;
  videoSsrc: number;
  audioPort: number;
  audioReturnPort: number;
  audioSrtp: Buffer;
  audioSsrc: number;
}

interface ActiveSession {
  video?: ChildProcessWithoutNullStreams;
  audio?: ChildProcessWithoutNullStreams;
  talk?: ChildProcessWithoutNullStreams;
  socket?: Socket;
  inactivity?: NodeJS.Timeout;
  capture?: MediaCapture;
  media?: MediaSession | null;
  cleanup: Array<() => void>;
  /** Undoes the binding to the current call's media (attachMedia), when it is swapped or the view ends. */
  unbind: Array<() => void>;
  /** The Home app's stream (ports and keys), for talk-back on a reconnected call. */
  p: PendingSession;
  /** For the summary line when the view ends. */
  stats: ViewStats;
}

/** What happened in one live view, logged as one line when it ends. */
interface ViewStats {
  startedAt: number;
  live: boolean;
  request: string;
  firstPictureAt: number;
  unitsToFfmpeg: number;
  /** From ffmpeg's progress: frames encoded and sent to the Home app. */
  framesOut: number;
  /** RTCP packets from the Home app (it sends them while it receives and shows the stream). */
  homekitReports: number;
  micFrames: number;
  /** For Recent events: what happened when the intercom ended the ring's call (reconnect). */
  reconnect?: string;
}

/** Counts RTCP receiver/sender reports in a (S)RTCP datagram. The headers are not encrypted. */
export function countRtcpReports(msg: Buffer): number {
  let n = 0;
  for (let off = 0; off + 4 <= msg.length; ) {
    const pt = msg[off + 1];
    if ((msg[off] & 0xc0) !== 0x80) {
      break;
    }
    if (pt === 200 || pt === 201) {
      n++;
    }
    const len = (msg.readUInt16BE(off + 2) + 1) * 4;
    off += len;
  }
  return n;
}

/** Saves a call's raw media for troubleshooting (mediaCaptureDir); keeps the last 10. */
export class MediaCapture {
  private readonly files: WriteStream[] = [];
  readonly video: WriteStream;
  readonly audio: WriteStream;
  readonly talk: WriteStream;
  readonly base: string;

  constructor(dir: string) {
    this.base = path.join(dir, `call-${localStamp(new Date())}`);
    this.video = this.open('.h264');
    this.audio = this.open('.alaw');
    this.talk = this.open('-talkback.alaw');
  }

  private open(ext: string): WriteStream {
    const f = createWriteStream(this.base + ext);
    f.on('error', () => undefined);
    this.files.push(f);
    return f;
  }

  close(): void {
    for (const f of this.files) {
      f.end();
    }
  }

  /** Makes the folder and keeps the last 9 recordings starting with `prefix` (call-, ring-), to add one. */
  static async prepare(dir: string, prefix = 'call-'): Promise<void> {
    await fs.mkdir(dir, { recursive: true });
    const len = prefix.length + 15; // prefix + 20261108-181624
    const old = (await fs.readdir(dir)).filter((f) => f.startsWith(prefix)).sort();
    const keep = new Set(old.map((f) => f.slice(0, len)).filter((v, i, a) => a.indexOf(v) === i).slice(-9));
    await Promise.all(old.filter((f) => !keep.has(f.slice(0, len))).map((f) => fs.unlink(path.join(dir, f)).catch(() => undefined)));
  }
}

/** Local time, like the Homebridge log: 20261108-181624. */
export function localStamp(d: Date): string {
  const n = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}${n(d.getMonth() + 1)}${n(d.getDate())}-${n(d.getHours())}${n(d.getMinutes())}${n(d.getSeconds())}`;
}

/** Finds a free UDP port. */
function freePort(ipv6: boolean): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createSocket(ipv6 ? 'udp6' : 'udp4');
    s.once('error', reject);
    s.bind(0, () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

/** The picture shown when there is no call, shipped with the plugin. */
export const DEFAULT_STILL = path.join(import.meta.dirname, '..', 'assets', 'doorbell-idle.jpg');

/**
 * ffmpeg: the configured path; else ffmpeg-for-homebridge (installed on its own, or inside
 * homebridge-camera-ffmpeg); else /usr/local/bin/ffmpeg (the Homebridge Raspberry Pi image);
 * else `ffmpeg` from PATH.
 */
export function resolveFfmpeg(configured: string, nodeModules = path.join(import.meta.dirname, '..', '..')): string {
  if (configured) {
    return configured;
  }
  try {
    const bundled = createRequire(import.meta.url)('ffmpeg-for-homebridge') as string | undefined;
    if (bundled && existsSync(bundled)) {
      return bundled;
    }
  } catch {
    // not installed next to the plugin
  }
  const candidates = [
    path.join(nodeModules, '@homebridge-plugins', 'homebridge-camera-ffmpeg', 'node_modules', 'ffmpeg-for-homebridge', 'ffmpeg'),
    path.join(nodeModules, 'homebridge-camera-ffmpeg', 'node_modules', 'ffmpeg-for-homebridge', 'ffmpeg'),
    '/usr/local/bin/ffmpeg',
  ];
  return candidates.find((c) => existsSync(c)) ?? 'ffmpeg';
}

/** Pictures wider than 2:1 (the 6741W's 640x240) are 4:3 at half height: restore the height. */
export const RESTORE_ASPECT = "scale=w=iw:h='if(gt(iw/ih,2),2*ih,ih)',setsar=1";

/**
 * The intercom's video, read from stdin. Measured on 6741W recordings (2026-11-08):
 * ffmpeg showed nothing until the second keyframe, 3-4 s later: `showall` starts at the first.
 */
export const LIVE_INPUT = ['-flags2', '+showall', '-f', 'h264', '-framerate', '16', '-i', 'pipe:0'];

/**
 * The 6741W's SPS declares 1,200,000 fps, so ffmpeg gave frames timestamps microseconds apart
 * and sent 2 frames per call (a frozen picture). Each frame gets its arrival time instead.
 * Done in the filter, because `-use_wallclock_as_timestamps` works with ffmpeg 8 but not with
 * the 7.0 on the Homebridge Raspberry Pi image.
 */
export const ARRIVAL_TIME = 'setpts=(RTCTIME-RTCSTART)/(TB*1000000)';

export function videoArgs(o: { width: number; height: number; fps: number; bitrate: number; pt: number; ssrc: number; srtp: Buffer; address: string; port: number; mtu: number; codec: string; live?: boolean }): string[] {
  const encode =
    o.codec === 'copy'
      ? ['-c:v', 'copy']
      : [
          '-c:v', o.codec,
          // A keyframe every 2 s: the Home app joins the stream a moment after it starts, and
          // without a keyframe it shows grey smears until one comes (x264's default is 250 frames).
          ...(o.codec === 'libx264' ? ['-preset', 'ultrafast', '-tune', 'zerolatency', '-g', String(o.fps * 2)] : []),
          '-pix_fmt', 'yuv420p',
          '-color_range', 'mpeg',
          '-r', String(o.fps),
          // The 6741W sends 640x240: a 4:3 picture squeezed to half height. Restore the height for
          // pictures wider than 2:1, then fit the Home app's size.
          '-vf',
          `${o.live === false ? '' : `${ARRIVAL_TIME},`}${RESTORE_ASPECT},` +
            `scale=${o.width}:${o.height}:force_original_aspect_ratio=decrease,pad=${o.width}:${o.height}:(ow-iw)/2:(oh-ih)/2`,
          '-b:v', `${o.bitrate}k`,
        ];
  return [
    '-hide_banner', '-loglevel', 'error',
    // No `nobuffer`: it drops what ffmpeg reads while probing the input, which is the intercom's
    // first keyframe (33 KB), so the picture stayed grey until the next one, 3-7 s later.
    '-fflags', '+genpts', '-flags', 'low_delay', '-probesize', '32768', '-analyzeduration', '0',
    ...LIVE_INPUT,
    '-an', '-sn', '-dn',
    ...encode,
    '-payload_type', String(o.pt),
    '-ssrc', String(o.ssrc),
    '-f', 'rtp',
    '-srtp_out_suite', 'AES_CM_128_HMAC_SHA1_80',
    '-srtp_out_params', o.srtp.toString('base64'),
    `srtp://${o.address}:${o.port}?rtcpport=${o.port}&pkt_size=${o.mtu}`,
  ];
}

export function audioArgs(o: { sampleRate: number; bitrate: number; pt: number; ssrc: number; srtp: Buffer; address: string; port: number; gainDb?: number }): string[] {
  return [
    '-hide_banner', '-loglevel', 'error',
    // Without these, ffmpeg buffers about 3 s of audio to probe it, and the sound lags by that much.
    '-probesize', '32', '-analyzeduration', '0',
    '-f', 'alaw', '-ar', '8000', '-ac', '1', '-i', 'pipe:0',
    '-vn', '-sn', '-dn',
    // The 6741W's microphone is quiet (speech about -33 dB, 2026-11-08): turn it up, with a
    // limiter so loud sounds (the door release) don't distort.
    ...(o.gainDb ? ['-af', `volume=${o.gainDb}dB,alimiter=limit=0.9`] : []),
    '-c:a', 'libfdk_aac', '-profile:a', 'aac_eld', '-flags', '+global_header',
    '-ar', `${o.sampleRate}k`, '-b:a', `${o.bitrate}k`, '-ac', '1',
    '-payload_type', String(o.pt),
    '-ssrc', String(o.ssrc),
    '-f', 'rtp',
    '-srtp_out_suite', 'AES_CM_128_HMAC_SHA1_80',
    '-srtp_out_params', o.srtp.toString('base64'),
    `srtp://${o.address}:${o.port}?rtcpport=${o.port}&pkt_size=188`,
  ];
}

/** SDP describing the AAC-ELD audio HomeKit sends back (the microphone), for ffmpeg to decode. */
export function talkSdp(address: string, ipv6: boolean, port: number, srtp: Buffer): string {
  const ip = ipv6 ? 'IP6' : 'IP4';
  return [
    'v=0',
    `o=- 0 0 IN ${ip} ${address}`,
    's=Talk',
    `c=IN ${ip} ${address}`,
    't=0 0',
    `m=audio ${port} RTP/AVP 110`,
    'b=AS:24',
    'a=rtpmap:110 MPEG4-GENERIC/16000/1',
    'a=rtcp-mux',
    'a=fmtp:110 profile-level-id=1;mode=AAC-hbr;sizelength=13;indexlength=3;indexdeltalength=3; config=F8F0212C00BC00',
    `a=crypto:1 AES_CM_128_HMAC_SHA1_80 inline:${srtp.toString('base64')}`,
    '',
  ].join('\r\n');
}

/**
 * ffmpeg for talk-back: the Home app's microphone (AAC-ELD over SRTP, described by talkSdp on
 * stdin) to the intercom's A-law. Low delay: no input buffering or probing (the SDP says what the
 * stream is), no waiting to reorder late packets, and each piece passed on at once.
 */
export const TALK_BACK_ARGS = [
  '-hide_banner', '-loglevel', 'error',
  '-fflags', 'nobuffer', '-flags', 'low_delay', '-probesize', '512', '-analyzeduration', '0', '-max_delay', '0', '-reorder_queue_size', '0',
  '-protocol_whitelist', 'pipe,udp,rtp,file,crypto',
  '-f', 'sdp', '-c:a', 'libfdk_aac', '-i', 'pipe:0',
  '-vn', '-c:a', 'pcm_alaw', '-ar', '8000', '-ac', '1', '-flush_packets', '1', '-f', 'alaw', 'pipe:1',
];

/** The talk-back ffmpeg's report that no sound came from the Home app microphone. */
export const isTalkBackTimeout = (text: string): boolean => /Operation timed out/i.test(text);

/** The last visitor's picture, saved in Homebridge's storage folder. */
const VISITOR_FILE = 'comelit-last-visitor.h264';
/** Folder inside Homebridge's storage folder for the live view's short-lived files. */
const WORK_DIR = 'comelit-doorbell';

/** Whether a process with this id is running (files named after it may be in use). */
function processAlive(pid: number): boolean {
  if (pid === process.pid) {
    // Our own id at startup: left by an earlier process that had the same id.
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
/**
 * JPEG quality for the visitor's picture. ffmpeg's default is low; near-best quality measured
 * +2.7 dB (PSNR) on a 6741W frame, about 60 KB instead of 33 KB at 640x480.
 */
const SNAPSHOT_QUALITY = ['-q:v', '2'];
/** A prepared stream that HomeKit hasn't started after this long is forgotten. */
const PENDING_STREAM_MS = 60_000;
/**
 * How long after a ring a picture request waits for the ring preview's picture. The first
 * picture comes 2.5-4.5 s after the ring; deciding whether it is the intercom's old one takes up
 * to LEFTOVER_GAP_MS more (2.3.3; it was 4.5 s). HomeKit warns after 8 s.
 */
const PREVIEW_PICTURE_WAIT_MS = 7_000;
/**
 * After an empty (black) first keyframe, picture requests wait for the next keyframe (the 6741W
 * sends one every 2.7-3 s) up to this long after the ring; HomeKit warns after 8 s. Since 2.3.3
 * this is the same as PREVIEW_PICTURE_WAIT_MS, so extending the wait changes nothing; kept in
 * case the two differ again.
 */
const PREVIEW_EMPTY_WAIT_MS = 7_000;
/** If no ring preview has started this long after a ring, picture requests stop waiting. */
const PREVIEW_START_MS = 1_500;

/** The subtype of the camera's own motion sensor (recording's trigger). */
export const MOTION_SUBTYPE = 'recording';

export class DoorbellCamera implements CameraStreamingDelegate {
  readonly controller: DoorbellController;
  /**
   * With recording: the camera's motion sensor, made here and added to the accessory in
   * attach(). hap-nodejs's own (sensors: {motion: true}) is not added to a camera accessory
   * Homebridge already had, so the Home app then offered no recording.
   */
  readonly motionService?: Service;
  private readonly ffmpeg: string;
  private readonly pending = new Map<string, PendingSession>();
  private readonly active = new Map<string, ActiveSession>();
  private readonly keyframes = new KeyframeCache();
  private placeholder?: Buffer;
  private placeholderFile?: string;
  private warnedMissingImage = false;
  /** Which live view's microphone a call's talk-back is coming from (one at a time). */
  private readonly talkers = new WeakMap<MediaSession, { who: ActiveSession; at: number }>();
  /** Calls already being recorded (mediaCaptureDir). */
  private readonly captured = new WeakSet<MediaSession>();
  /** HomeKit Secure Video (setting `recording`): records each ring. */
  readonly recorder?: RingRecorder;
  /** Calls whose video already feeds the keyframe cache. */
  private readonly fed = new WeakSet<MediaSession>();

  constructor(
    private readonly api: API,
    private readonly log: Logging,
    private readonly settings: Settings,
    private readonly getCall: () => CallHandler | undefined,
    /** Notes a live view for the Recent events tab. */
    private readonly onEvent: (kind: 'view', text: string, t: number) => void = () => undefined,
  ) {
    this.ffmpeg = resolveFfmpeg(settings.ffmpegPath);
    const hap = api.hap;
    const options: CameraControllerOptions = {
      cameraStreamCount: 2,
      delegate: this,
      streamingOptions: {
        supportedCryptoSuites: [hap.SRTPCryptoSuites.AES_CM_128_HMAC_SHA1_80],
        video: {
          // Nothing larger than the intercom's own picture (640x240, shown as 640x480): offered
          // 1280x720, the Home app took it at ~300 kbps, and the enlarged picture came out
          // smeared, worst at the start.
          resolutions: [
            [320, 240, 15],
            [480, 360, 15],
            [640, 360, 15],
            [640, 480, 15],
          ],
          codec: { profiles: [hap.H264Profile.BASELINE, hap.H264Profile.MAIN, hap.H264Profile.HIGH], levels: [hap.H264Level.LEVEL3_1, hap.H264Level.LEVEL3_2, hap.H264Level.LEVEL4_0] },
        },
        audio: {
          twoWayAudio: settings.talkBack,
          codecs: [{ type: hap.AudioStreamingCodecType.AAC_ELD, samplerate: hap.AudioStreamingSamplerate.KHZ_16 }],
        },
      },
    };
    if (settings.recording) {
      this.recorder = new RingRecorder(
        log,
        (on) => this.motionService?.updateCharacteristic(hap.Characteristic.MotionDetected, on),
        // Record audio, in the camera's Recording Options: on the recording management service
        // (1 or true), not the operating mode one.
        () => Boolean(this.controller.recordingManagement?.recordingManagementService.getCharacteristic(hap.Characteristic.RecordingAudioActive).value),
        spawnFfmpeg(this.ffmpeg, log),
        () => new hap.HDSProtocolError(hap.HDSProtocolSpecificErrorReason.NOT_ALLOWED),
        settings.doorVolumeDb,
      );
      this.recorder.reconnectHold = (call) => this.reconnectHoldFor(call);
      // The camera's own motion sensor: the home hub records while it shows motion, which the
      // recorder sets for a ring.
      this.motionService = new hap.Service.MotionSensor('Recording', MOTION_SUBTYPE);
      options.sensors = { motion: this.motionService };
      options.recording = {
        delegate: this.recorder,
        options: {
          prebufferLength: PREBUFFER_MS,
          mediaContainerConfiguration: [{ type: hap.MediaContainerType.FRAGMENTED_MP4, fragmentLength: 4000 }],
          video: {
            type: hap.VideoCodecType.H264,
            parameters: { profiles: [hap.H264Profile.BASELINE, hap.H264Profile.MAIN, hap.H264Profile.HIGH], levels: [hap.H264Level.LEVEL3_1, hap.H264Level.LEVEL3_2, hap.H264Level.LEVEL4_0] },
            // The intercom's picture is 640x480 at most; 1280x720 is offered as hubs may want it.
            resolutions: [
              [320, 240, 15],
              [640, 360, 15],
              [640, 480, 15],
              [1280, 720, 15],
            ],
          },
          audio: {
            codecs: [{ type: hap.AudioRecordingCodecType.AAC_LC, samplerate: hap.AudioRecordingSamplerate.KHZ_16, audioChannels: 1 }],
          },
        },
      };
    }
    this.controller = new hap.DoorbellController(options);
    this.log.info(`Doorbell camera: ffmpeg ${this.ffmpeg}${settings.talkBack ? ', talk-back on' : ''}${settings.recording ? ', recording rings (HomeKit Secure Video)' : ''}`);
    // The last visitor's picture is kept on disk too, so it survives a restart.
    const storage = api.user?.storagePath?.();
    // Files the live view needs for a moment (pictures ffmpeg loops) go in a folder of their
    // own inside Homebridge's storage folder, not in the system's temporary folder. (Homebridge
    // always gives a storage folder; the temporary folder is only for tests without one.)
    this.workDir = path.join(storage ?? os.tmpdir(), WORK_DIR);
    void this.clearWorkDir();
    if (storage && settings.lastVisitorMs > 0) {
      this.visitorFile = path.join(storage, VISITOR_FILE);
      void this.loadVisitor();
    }
    this.keyframes.onVisitor = (frame, _at, late) => {
      if (!late) {
        this.pictureWait?.resolve();
      }
      void this.saveVisitor(frame);
    };
    this.keyframes.onEmptyKeyframe = (bytes) =>
      this.log.debug(`Doorbell camera: skipped an empty (black) keyframe of ${bytes} bytes; the next one becomes the visitor's picture`);
    this.keyframes.onLeftover = (frame, gapMs, bytes) => {
      this.log.debug(
        `Doorbell camera: skipped the intercom's first keyframe (${bytes} bytes, its old picture): a fresh one followed ${(gapMs / 1000).toFixed(1)} s later and becomes the visitor's picture`,
      );
      // Saved for a ring's preview (not for a live view long after the ring).
      if (this.settings.mediaCaptureDir && this.ringAt && Date.now() - this.ringAt < 30_000) {
        void this.saveSkippedPicture(this.ringAt, frame);
      }
    };
  }

  /** Folder for the live view's short-lived files (see the constructor). */
  private readonly workDir: string;

  /** Creates the work folder if needed and returns the path of `name` in it. */
  private async workFile(name: string): Promise<string> {
    await fs.mkdir(this.workDir, { recursive: true });
    return path.join(this.workDir, name);
  }

  /**
   * Removes pictures left behind by a Homebridge process that has stopped (during a live view,
   * say). Their names carry the process id, so another child bridge's files in use are kept.
   */
  private async clearWorkDir(): Promise<void> {
    try {
      for (const name of await fs.readdir(this.workDir)) {
        const owner = /^(?:view|still)-(\d+)[-.]/.exec(name);
        if (owner && !processAlive(Number(owner[1]))) {
          await fs.unlink(path.join(this.workDir, name)).catch(() => undefined);
        }
      }
    } catch {
      // No folder yet: nothing to clear.
    }
  }

  /** Where the last visitor's picture is saved (as H.264), if anywhere. */
  private visitorFile?: string;

  private async saveVisitor(frame: Buffer): Promise<void> {
    if (!this.visitorFile) {
      return;
    }
    const tmp = `${this.visitorFile}.tmp`;
    try {
      await fs.writeFile(tmp, frame);
      await fs.rename(tmp, this.visitorFile);
    } catch (e) {
      this.log.debug(`Doorbell camera: could not save the last visitor's picture: ${(e as Error).message}`);
    }
  }

  /** Loads the picture saved before a restart; its age is the file's. */
  private async loadVisitor(): Promise<void> {
    if (!this.visitorFile) {
      return;
    }
    try {
      const [frame, stat] = await Promise.all([fs.readFile(this.visitorFile), fs.stat(this.visitorFile)]);
      if (frame.length > 0 && Date.now() - stat.mtimeMs <= this.settings.lastVisitorMs) {
        this.keyframes.restoreVisitor(frame, stat.mtimeMs);
        this.log.debug(`Doorbell camera: showing the last visitor from ${stat.mtime.toLocaleString()}`);
      }
    } catch {
      // none saved yet
    }
  }

  ring(): void {
    this.ringAt = Date.now();
    const r = this.reconnect;
    if (r && r.views.size > 0 && this.settings.answerMode === 'answer-on-view') {
      // A new ring while live views wait for the panel: they take it at once (answered), rather
      // than at the next try. (In the other modes a ring isn't answered for a view.)
      if (r.busy) {
        r.again = true; // after the try that is running
      } else {
        clearTimeout(r.timer);
        r.timer = setTimeout(() => void this.tryReconnect(r), 0);
        r.timer.unref?.();
      }
    }
    // HomeKit asks for the notification's picture within a second or two of the ring; the
    // intercom's first picture comes about 3 s after it. Hold such requests until it is here,
    // but only if a ring preview can run (it needs the call followed, and a picture to keep),
    // and only until PREVIEW_START_MS if none starts (calls diverted, a failed setup).
    if (this.settings.ringPreview && this.settings.lastVisitorMs > 0 && this.getCall()?.previewOn) {
      this.pictureWait?.resolve();
      this.emptyNoted = false;
      let resolve!: () => void;
      const promise = new Promise<void>((r) => (resolve = r));
      const timers = [setTimeout(resolve, PREVIEW_PICTURE_WAIT_MS), setTimeout(() => !wait.started && resolve(), PREVIEW_START_MS)];
      timers.forEach((t) => t.unref?.());
      const ringAt = this.ringAt;
      const wait = {
        promise,
        started: false,
        resolve: () => {
          timers.forEach((t) => clearTimeout(t));
          resolve();
        },
        /** The first keyframe was empty: wait for the next one, up to PREVIEW_EMPTY_WAIT_MS after the ring. */
        extend: () => {
          clearTimeout(timers[0]);
          timers[0] = setTimeout(resolve, Math.max(0, ringAt + PREVIEW_EMPTY_WAIT_MS - Date.now()));
          timers[0].unref?.();
        },
      };
      this.pictureWait = wait;
      void promise.then(() => {
        if (this.pictureWait === wait) {
          this.pictureWait = undefined; // not a newer ring's wait
        }
      });
    }
    this.controller.ringDoorbell();
  }

  /** The ring preview got an empty (black) keyframe: keep waiting for the next, real one. */
  previewEmptyKeyframe(): void {
    if (this.pictureWait && !this.emptyNoted) {
      this.emptyNoted = true;
      this.pictureWait.extend();
    }
  }
  /** The current ring's wait was already extended. */
  private emptyNoted = false;

  /** The ring preview has started: keep waiting for its picture. */
  previewStarted(): void {
    if (this.pictureWait) {
      this.pictureWait.started = true;
    }
  }

  /** When the doorbell last rang. */
  private ringAt = 0;
  /** Set from a ring until the ring preview's picture arrives, the preview stops, or PREVIEW_PICTURE_WAIT_MS. */
  private pictureWait?: { promise: Promise<void>; resolve: () => void; extend: () => void; started: boolean };

  /** The ring preview stopped: stop waiting for its picture (it may have none). */
  previewDone(): void {
    this.keyframes.settle();
    this.pictureWait?.resolve();
  }

  /** Video from the ring preview: its first keyframe becomes the visitor's picture. */
  previewVideo(call: object, unit: Buffer): void {
    this.keyframes.newCall(call);
    this.keyframes.push(unit);
  }

  // ─── Snapshots ─────────────────────────────────────────────────────────────

  handleSnapshotRequest(request: SnapshotRequest, callback: SnapshotRequestCallback): void {
    this.snapshot(request)
      .then((jpeg) => callback(undefined, jpeg))
      .catch((e) => {
        this.log.warn(`Doorbell camera snapshot failed: ${(e as Error).message}`);
        callback(e as Error);
      });
  }

  private async snapshot(request: SnapshotRequest): Promise<Buffer> {
    const asked = Date.now();
    const waiting = this.pictureWait;
    if (waiting) {
      await waiting.promise;
    }
    const visitor = await this.lastVisitor(request.width);
    const picture = visitor ?? (await this.placeholderImage());
    if (this.ringAt && asked - this.ringAt < 60_000) {
      const which = !visitor ? 'the idle picture' : this.keyframes.visitorAt() >= this.ringAt ? "this ring's picture" : "an earlier visitor's picture";
      const waited = waiting ? ` after waiting ${((Date.now() - asked) / 1000).toFixed(1)} s` : '';
      this.log.debug(
        `Doorbell camera: HomeKit asked for a ${request.width}x${request.height} picture ${((asked - this.ringAt) / 1000).toFixed(1)} s after the ring; ` +
          `gave ${which}${waited}${this.savedRingAt !== this.ringAt && this.settings.mediaCaptureDir ? ' (saved)' : ''}`,
      );
      if (this.settings.mediaCaptureDir && this.savedRingAt !== this.ringAt) {
        this.savedRingAt = this.ringAt;
        void this.saveRingPicture(this.ringAt, picture, which);
      }
    }
    return picture;
  }

  /** The ring whose notification picture is already saved (one per ring). */
  private savedRingAt = 0;

  /** Troubleshooting (mediaCaptureDir): keeps the first picture HomeKit got after a ring, as sent. */
  private async saveRingPicture(ringAt: number, picture: Buffer, which: string): Promise<void> {
    const dir = this.settings.mediaCaptureDir;
    const file = path.join(dir, `ring-${localStamp(new Date(ringAt))}.jpg`);
    try {
      await MediaCapture.prepare(dir, 'ring-');
      await fs.writeFile(file, picture);
      this.log.info(`Doorbell camera: saved the notification picture (${which}) to ${file}`);
    } catch (e) {
      this.log.warn(`Doorbell camera: can't save the notification picture to ${dir}: ${(e as Error).message}`);
    }
  }

  /** Troubleshooting (mediaCaptureDir): keeps the intercom's skipped first keyframe of a ring, to compare with the ring's picture. */
  private async saveSkippedPicture(ringAt: number, keyframe: Buffer): Promise<void> {
    const dir = this.settings.mediaCaptureDir;
    const file = path.join(dir, `ring-${localStamp(new Date(ringAt))}-skipped.jpg`);
    try {
      const jpeg = await this.runToBuffer(['-hide_banner', '-loglevel', 'error', '-f', 'h264', '-i', 'pipe:0', '-frames:v', '1', '-vf', RESTORE_ASPECT, ...SNAPSHOT_QUALITY, '-f', 'image2', '-'], keyframe);
      await MediaCapture.prepare(dir, 'ring-');
      await fs.writeFile(file, jpeg);
      this.log.info(`Doorbell camera: saved the skipped first picture (the intercom's old one) to ${file}`);
    } catch (e) {
      this.log.warn(`Doorbell camera: can't save the skipped picture to ${dir}: ${(e as Error).message}`);
    }
  }

  /** The last visitor's picture from the last call, if it is recent enough (lastVisitorMinutes). */
  private async lastVisitor(width: number): Promise<Buffer | undefined> {
    const keyframe = this.settings.lastVisitorMs > 0 ? this.keyframes.visitor(this.settings.lastVisitorMs) : undefined;
    if (!keyframe) {
      return undefined;
    }
    try {
      return await this.runToBuffer(['-hide_banner', '-loglevel', 'error', '-f', 'h264', '-i', 'pipe:0', '-frames:v', '1', '-vf', `${RESTORE_ASPECT},scale=${width}:-2`, ...SNAPSHOT_QUALITY, '-f', 'image2', '-'], keyframe);
    } catch (e) {
      this.log.warn(`Doorbell camera: could not make a picture from the video (${(e as Error).message}); showing the idle picture`);
      return undefined;
    }
  }

  private async placeholderImage(): Promise<Buffer> {
    if (!this.placeholder) {
      try {
        this.placeholder = await fs.readFile(await this.placeholderPath());
      } catch (e) {
        this.log.warn(`Doorbell camera: can't read the picture (${(e as Error).message}); using a plain one`);
        this.placeholder = await this.runToBuffer(['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x202020:s=1280x720', '-frames:v', '1', '-f', 'image2', '-']);
      }
    }
    return this.placeholder;
  }

  /** The still image as a file, for ffmpeg to loop: the configured one, else the one shipped with the plugin. */
  private async placeholderPath(): Promise<string> {
    const configured = this.settings.snapshotImage;
    if (configured && existsSync(configured)) {
      return configured;
    }
    if (configured && !this.warnedMissingImage) {
      // A missing file would make every live view without a call fail: use the built-in picture.
      this.warnedMissingImage = true;
      this.log.warn(`Doorbell camera: snapshotImage ${configured} not found; using the built-in picture`);
    }
    if (existsSync(DEFAULT_STILL)) {
      return DEFAULT_STILL;
    }
    if (!this.placeholderFile) {
      const file = await this.workFile(`still-${process.pid}.jpg`);
      await fs.writeFile(file, await this.runToBuffer(['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x202020:s=1280x720', '-frames:v', '1', '-f', 'image2', '-']));
      this.placeholderFile = file;
    }
    return this.placeholderFile;
  }

  private runToBuffer(args: string[], input?: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const p = spawn(this.ffmpeg, args);
      const out: Buffer[] = [];
      let err = '';
      p.stdout.on('data', (d: Buffer) => out.push(d));
      p.stderr.on('data', (d: Buffer) => (err += d.toString()));
      p.on('error', reject);
      p.on('close', (code) => (code === 0 && out.length > 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg exited ${code}: ${err.trim().slice(0, 200)}`))));
      p.stdin.on('error', () => undefined);
      p.stdin.end(input);
    });
  }

  // ─── Streaming ─────────────────────────────────────────────────────────────

  // HAP calls these two and ignores what they return: they run the async work and log its errors.
  prepareStream(request: PrepareStreamRequest, callback: PrepareStreamCallback): void {
    this.prepare(request, callback).catch((e) => this.log.error(`Doorbell camera: stream setup failed: ${(e as Error).message}`));
  }

  handleStreamRequest(request: StreamingRequest, callback: StreamRequestCallback): void {
    this.streamRequest(request, callback).catch((e) => this.log.error(`Doorbell camera: stream request failed: ${(e as Error).message}`));
  }

  private async prepare(request: PrepareStreamRequest, callback: PrepareStreamCallback): Promise<void> {
    const ipv6 = request.addressVersion === 'ipv6';
    try {
      const hap = this.api.hap;
      const session: PendingSession = {
        address: request.targetAddress,
        ipv6,
        videoPort: request.video.port,
        videoReturnPort: await freePort(ipv6),
        videoSrtp: Buffer.concat([request.video.srtp_key, request.video.srtp_salt]),
        videoSsrc: hap.CameraController.generateSynchronisationSource(),
        audioPort: request.audio.port,
        audioReturnPort: await freePort(ipv6),
        audioSrtp: Buffer.concat([request.audio.srtp_key, request.audio.srtp_salt]),
        audioSsrc: hap.CameraController.generateSynchronisationSource(),
      };
      this.pending.set(request.sessionID, session);
      // HomeKit normally starts a prepared stream within a second; forget one it never starts.
      setTimeout(() => {
        if (this.pending.get(request.sessionID) === session) {
          this.pending.delete(request.sessionID);
        }
      }, PENDING_STREAM_MS).unref?.();
      callback(undefined, {
        video: { port: session.videoReturnPort, ssrc: session.videoSsrc, srtp_key: request.video.srtp_key, srtp_salt: request.video.srtp_salt },
        audio: { port: session.audioReturnPort, ssrc: session.audioSsrc, srtp_key: request.audio.srtp_key, srtp_salt: request.audio.srtp_salt },
      });
    } catch (e) {
      callback(e as Error);
    }
  }

  private async streamRequest(request: StreamingRequest, callback: StreamRequestCallback): Promise<void> {
    if (request.type === 'start') {
      // Answer HomeKit at once. Waiting for the intercom's video first (4-7 s on a 6741W) made
      // Homebridge warn that the plugin slows it down ("Selected RTP Stream Configuration was
      // slow to respond"); the Home app shows its spinner until the picture arrives either way.
      callback();
      try {
        await this.startStream(request.sessionID, request);
      } catch (e) {
        this.log.error(`Doorbell camera: stream failed: ${(e as Error).message}`);
        this.controller.forceStopStreamingSession(request.sessionID);
        await this.stopStream(request.sessionID, 'start failed');
      }
    } else if (request.type === 'stop') {
      await this.stopStream(request.sessionID, 'viewer closed');
      callback();
    } else {
      callback(); // reconfigure: ignored
    }
  }

  private async startStream(sessionID: string, request: Extract<StreamingRequest, { type: 'start' }>): Promise<void> {
    const p = this.pending.get(sessionID);
    if (!p) {
      throw new Error('unknown stream session');
    }
    this.pending.delete(sessionID);
    const v0 = request.video;
    const active: ActiveSession = {
      cleanup: [],
      unbind: [],
      p,
      stats: { startedAt: Date.now(), live: false, request: `${v0.width}x${v0.height} ${v0.fps} fps ${v0.max_bit_rate} kbps`, firstPictureAt: 0, unitsToFfmpeg: 0, framesOut: 0, homekitReports: 0, micFrames: 0 },
    };
    this.active.set(sessionID, active);

    // Answer the ring and start the intercom's media, if a call is ringing. The Home app gives
    // up on a stream that sends nothing for long, so after liveViewWaitSeconds show the picture.
    let media: MediaSession | null = null;
    // Views kept open after a ring's call ended are waiting for the panel: join them, rather
    // than call the panel now (it refuses for about 20 s after a call).
    // A new ring meanwhile is answered as usual (the waiting views follow it: see ring()).
    const waiting = this.reconnect !== undefined && !(this.settings.answerMode === 'answer-on-view' && this.getCall()?.ringingCall?.());
    const starting = waiting ? undefined : this.getCall()?.startMedia(this.settings.videoQuality === 'hd');
    if (starting) {
      let timedOut = false;
      const cap = new Promise<null>((r) =>
        setTimeout(() => {
          timedOut = true;
          r(null);
        }, this.settings.liveViewWaitMs),
      );
      try {
        media = await Promise.race([starting, cap]);
      } catch (e) {
        this.log.warn(`Doorbell camera: could not start the intercom's media: ${(e as Error).message}`);
      }
      if (timedOut) {
        this.log.warn(`Doorbell camera: the intercom's media took over ${this.settings.liveViewWaitMs / 1000} s; showing the picture`);
        // If it does arrive later and nobody is watching it, end it.
        starting
          .then((late) => {
            if (late && ![...this.active.values()].some((s) => s.media === late)) {
              void late.end('no viewer');
            }
          })
          .catch(() => undefined);
      }
    }
    active.media = media;
    // The viewer can leave (stopStream) during any await below: check again after each, before
    // starting ffmpeg or the socket, which stopStream would no longer clean up.
    const left = (): boolean => this.active.get(sessionID) !== active;
    if (left()) {
      // The viewer left while the media was starting: end the media if nobody else watches it.
      if (media && ![...this.active.values()].some((s) => s.media === media)) {
        void media.end('viewer left');
      }
      return;
    }
    if (media?.isEnded) {
      // The call ended (or another viewer's leaving ended it) while it was starting: show the
      // picture instead of a live view that would never get anything.
      this.log.debug('Doorbell camera: the call ended while the live view was starting; showing the picture');
      media = null;
      active.media = null;
    }
    const v = request.video;
    // Live: the call's video, or (waiting) the last picture until the panel takes a new call.
    const live = Boolean(media) || (waiting && this.reconnect !== undefined);
    this.log.debug(`Doorbell camera: streaming ${v.width}x${v.height} ${v.fps} fps ${v.max_bit_rate} kbps (${media ? 'live from the intercom' : live ? 'waiting for the entrance panel to take a new call' : 'still image, no call to show'})`);

    const vargs = videoArgs({
      width: v.width, height: v.height, fps: Math.min(v.fps, 16), bitrate: v.max_bit_rate, pt: v.pt, ssrc: p.videoSsrc, srtp: p.videoSrtp,
      address: p.address, port: p.videoPort, mtu: v.mtu, codec: live ? this.settings.videoCodec : 'libx264', live,
    });
    // ffmpeg reports its progress on stdout: frames encoded and sent to the Home app.
    vargs.unshift('-progress', 'pipe:1');
    active.stats.live = live;
    if (!live) {
      // No call: loop a still picture. The last visitor's, if recent, so that looking at the
      // camera after a call shows the same picture as its tile (not the idle one).
      const visitor = await this.lastVisitor(v.width);
      let still = await this.placeholderPath();
      if (left()) {
        return;
      }
      if (visitor) {
        // One file per view: ffmpeg re-reads it for every frame, so views mustn't share it.
        let file: string | undefined;
        try {
          file = await this.workFile(`view-${process.pid}-${sessionID.slice(0, 8)}.jpg`);
          await fs.writeFile(file, visitor);
        } catch (e) {
          // Can't write to the storage folder: show the idle picture instead.
          this.log.warn(`Doorbell camera: can't write the last visitor's picture to ${this.workDir}: ${(e as Error).message}`);
          if (file) {
            void fs.unlink(file).catch(() => undefined);
          }
          file = undefined;
        }
        if (file) {
          const written = file;
          const remove = () => void fs.unlink(written).catch(() => undefined);
          if (left()) {
            remove();
            return;
          }
          still = written;
          active.cleanup.push(remove);
          active.stats.request += ', showing the last visitor';
        }
      }
      if (left()) {
        return;
      }
      const idx = vargs.indexOf(LIVE_INPUT[0]);
      vargs.splice(idx, LIVE_INPUT.length, '-re', '-loop', '1', '-framerate', '1', '-i', still);
      active.video = this.spawnProcess('video', vargs);
      this.watchProgress(active);
    } else {
      // One recording per call, even when several devices watch it.
      let capture: MediaCapture | undefined;
      if (media && this.settings.mediaCaptureDir && !this.captured.has(media)) {
        this.captured.add(media);
        capture = await this.startCapture();
        if (left()) {
          // stopStream has already ended the media if this was its last viewer.
          capture?.close();
          this.captured.delete(media);
          return;
        }
        if (media.isEnded) {
          // The call ended meanwhile: its 'end' came before anything below listens for it.
          capture?.close();
          this.controller.forceStopStreamingSession(sessionID);
          await this.stopStream(sessionID, 'the intercom ended the call');
          return;
        }
      }
      active.video = this.spawnProcess('video', vargs);
      this.watchProgress(active);
      if (capture && media) {
        const m = media;
        const onRawVideo = (unit: Buffer) => capture.video.write(unit);
        const onRawAudio = (alaw: Buffer) => capture.audio.write(alaw);
        m.on('video', onRawVideo);
        m.on('audio', onRawAudio);
        active.cleanup.push(() => {
          m.off('video', onRawVideo);
          m.off('audio', onRawAudio);
          capture.close();
        });
        active.capture = capture;
      }
      const a = request.audio;
      active.audio = this.spawnProcess('audio', audioArgs({ sampleRate: a.sample_rate, bitrate: a.max_bit_rate, pt: a.pt, ssrc: p.audioSsrc, srtp: p.audioSrtp, address: p.address, port: p.audioPort, gainDb: this.settings.doorVolumeDb }));
      if (media) {
        this.attachMedia(sessionID, active, media, true);
      } else if (this.reconnect) {
        this.reconnect.views.add(sessionID);
        active.stats.reconnect = 'opened while the entrance was busy; it did not answer again';
        this.log.info('Doorbell camera: a live view opened while the entrance panel is still busy after the call: it joins the views waiting for it');
        this.showHeld();
      } else {
        // The wait ended while this view was being set up: nothing live to show.
        this.controller.forceStopStreamingSession(sessionID);
        await this.stopStream(sessionID, 'the entrance panel did not take a new call');
        return;
      }
    }

    // HomeKit sends RTCP on the video return port; stop if it goes quiet (or never starts).
    const socket = createSocket(p.ipv6 ? 'udp6' : 'udp4');
    socket.on('error', (e) => this.log.warn(`Doorbell camera: socket error ${e.message}`));
    const armInactivity = () => {
      clearTimeout(active.inactivity);
      active.inactivity = setTimeout(() => {
        this.log.debug('Doorbell camera: viewer inactive, stopping');
        this.controller.forceStopStreamingSession(sessionID);
        void this.stopStream(sessionID, 'viewer inactive');
      }, Math.max(v.rtcp_interval, 0.5) * 5 * 1000 + 5000);
    };
    // If the video ffmpeg dies, HomeKit would keep showing a frozen picture: end the view.
    active.video.once('exit', (code, signal) => {
      if (this.active.get(sessionID) === active) {
        this.log.warn(`Doorbell camera: video ffmpeg stopped (${signal ?? `exit ${code}`}); ending the live view`);
        this.controller.forceStopStreamingSession(sessionID);
        void this.stopStream(sessionID, 'ffmpeg stopped');
      }
    });
    socket.on('message', (msg: Buffer) => {
      active.stats.homekitReports += countRtcpReports(msg);
      armInactivity();
    });
    armInactivity();
    socket.bind(p.videoReturnPort);
    active.socket = socket;
  }

  /**
   * Shows `media` (a call's live video and sound) in this view, and talk-back to it: at the
   * start, or when a reconnected call replaces the one the intercom ended (`fresh` false).
   */
  private attachMedia(sessionID: string, active: ActiveSession, media: MediaSession, fresh: boolean, early: Buffer[] = []): void {
    active.media = media;
    media.markWatched?.(); // a viewer gets this call's live video (counts for unlocking: platform.isUnlockAllowed)
    // A reconnected call's first keyframe isn't the visitor's picture (they have usually gone in).
    this.keyframes.newCall(media, fresh || media.isRing);
    this.feedKeyframes(media);
    const first = this.keyframes.keyframe(FRESH_KEYFRAME_MS);
    if (first) {
      active.video?.stdin.write(first);
    }
    // Until the stream's parameters (SPS) arrive, ffmpeg can't decode anything and logs
    // "non-existing PPS": start at the first SPS instead.
    let decodable = Boolean(first);
    const viewStart = active.stats.startedAt;
    const attachedAt = Date.now();
    if (first && !active.stats.firstPictureAt) {
      active.stats.firstPictureAt = viewStart;
    }
    const onVideo = (unit: Buffer) => {
      if (!decodable && nalType(unit) === 7) {
        decodable = true;
        if (!active.stats.firstPictureAt) {
          active.stats.firstPictureAt = Date.now();
          this.log.debug(`Doorbell camera: first picture to HomeKit ${((Date.now() - viewStart) / 1000).toFixed(1)} s after the live view started`);
        } else if (!fresh) {
          this.log.debug(`Doorbell camera: live picture back ${((Date.now() - attachedAt) / 1000).toFixed(1)} s after the new call`);
        }
      }
      if (decodable) {
        active.stats.unitsToFfmpeg++;
        active.video?.stdin.write(unit);
      }
    };
    for (const u of early) {
      onVideo(u); // the call's first units, seen before this view was attached (reconnect)
    }
    media.on('video', onVideo);
    const onAudio = (alaw: Buffer) => active.audio?.stdin.write(alaw);
    media.on('audio', onAudio);
    const onEnd = (reason: string) => this.mediaEnded(sessionID, active, media, reason);
    media.once('end', onEnd);
    active.unbind.push(() => {
      media.off('video', onVideo);
      media.off('audio', onAudio);
      media.off('end', onEnd);
    });
    if (this.settings.talkBack) {
      this.startTalkBack(active, active.p, media);
      const talk = active.talk;
      active.unbind.push(() => {
        if (talk && talk.exitCode === null) {
          talk.stdin.destroy();
          talk.kill('SIGKILL');
        }
        if (active.talk === talk) {
          active.talk = undefined;
        }
      });
    }
  }

  /** This view's call ended: the view ends too, or (reconnectSeconds) waits for a new call. */
  private mediaEnded(sessionID: string, active: ActiveSession, media: MediaSession, reason: string): void {
    if (this.active.get(sessionID) !== active || active.media !== media) {
      return;
    }
    if (this.canReconnect(media, reason)) {
      for (const u of active.unbind.splice(0)) {
        u();
      }
      active.media = null;
      const r = this.reconnect ?? this.startReconnect(media.callObject);
      r.views.add(sessionID);
      active.stats.reconnect = "call ended; the entrance didn't answer again";
      this.showHeld();
      return;
    }
    this.recorder?.releaseHold(media.callObject);
    this.log.debug(`Doorbell camera: call ended (${reason})`);
    this.controller.forceStopStreamingSession(sessionID);
    void this.stopStream(sessionID, reason);
  }

  /** The intercom ended a ring's call, and the views can call the panel again (reconnectSeconds). */
  private canReconnect(media: MediaSession, reason: string): boolean {
    return this.settings.reconnectMs > 0 && reason === 'the intercom ended the call' && media.isRing && Boolean(this.getCall()?.canCallPanel);
  }

  /**
   * How long the recorder keeps a ring's clip open when its call ends (recordReconnect): while
   * live views of that call will wait for a new one. Asked as the call ends, before the views hear of it.
   */
  private reconnectHoldFor(call: object): number {
    if (!this.settings.recordReconnect || this.settings.reconnectMs <= 0 || !this.getCall()?.canCallPanel) {
      return 0;
    }
    const watched = [...this.active.values()].some((a) => a.media && a.media.isRing && a.media.callObject === call);
    return watched ? this.settings.reconnectMs + this.reconnectTiming.videoWaitMs : 0;
  }

  private reconnect?: Reconnect;
  /** Timing of the reconnect after a ring (see RECONNECT_FIRST_MS); shorter in the tests. */
  reconnectTiming = { firstMs: RECONNECT_FIRST_MS, retryMs: RECONNECT_RETRY_MS, videoWaitMs: RECONNECT_VIDEO_WAIT_MS, heldFrameMs: HELD_FRAME_MS };

  private startReconnect(ringCall: object): Reconnect {
    const now = Date.now();
    const first = Math.min(this.reconnectTiming.firstMs, this.settings.reconnectMs);
    const r: Reconnect = {
      ringCall,
      views: new Set(),
      endedAt: now,
      deadline: now + this.settings.reconnectMs,
      attempts: 0,
      repeat: setInterval(() => this.showHeld(), this.reconnectTiming.heldFrameMs),
    };
    r.repeat.unref?.();
    r.timer = setTimeout(() => void this.tryReconnect(r), first);
    r.timer.unref?.();
    this.reconnect = r;
    this.log.info(`Doorbell camera: the intercom ended the call; the live view stays open on the last picture and calls the entrance panel again in about ${Math.round(first / 1000)} s (it takes a new call about 20 s after one ends)`);
    return r;
  }

  /** The last picture again, to the views waiting for a new call. */
  private showHeld(): void {
    const frame = this.keyframes.keyframe();
    if (!frame || !this.reconnect) {
      return;
    }
    for (const id of this.reconnect.views) {
      const a = this.active.get(id);
      const v = a?.video;
      if (a && v && v.exitCode === null && v.stdin.writable !== false) {
        v.stdin.write(frame);
        a.stats.firstPictureAt ||= Date.now(); // a view that joined the wait shows the last picture
      }
    }
  }

  private async tryReconnect(r: Reconnect): Promise<void> {
    if (this.reconnect !== r) {
      return;
    }
    if (r.busy) {
      r.again = true;
      return;
    }
    r.busy = true;
    try {
      await this.reconnectOnce(r);
    } finally {
      r.busy = false;
    }
    if (this.reconnect !== r) {
      return;
    }
    const again = r.again;
    r.again = false;
    if (!again && Date.now() + this.reconnectTiming.retryMs >= r.deadline) {
      this.giveUpReconnect(r);
      return;
    }
    clearTimeout(r.timer);
    r.timer = setTimeout(() => void this.tryReconnect(r), again ? 0 : this.reconnectTiming.retryMs);
    r.timer.unref?.();
  }

  /** One try at calling the panel again for the waiting views (see tryReconnect). */
  private async reconnectOnce(r: Reconnect): Promise<void> {
    if (r.views.size === 0) {
      this.endReconnect(r);
      return;
    }
    if (Date.now() >= r.deadline) {
      this.giveUpReconnect(r);
      return;
    }
    r.attempts++;
    let media: MediaSession | null = null;
    try {
      media = (await this.getCall()?.startMedia(this.settings.videoQuality === 'hd')) ?? null;
    } catch (e) {
      this.log.debug(`Doorbell camera: reconnect ${r.attempts}: ${(e as Error).message}`);
    }
    // The first units are kept (and given to the views and the clip once attached), so the new
    // call's first keyframe isn't lost while waiting for them.
    const watch = media && !media.isEnded && this.reconnect === r && r.views.size > 0 ? watchVideo(media, this.reconnectTiming.videoWaitMs) : undefined;
    const video = watch ? await watch.first : false;
    const early = watch?.stop() ?? [];
    const viewers = [...r.views].map((id) => [id, this.active.get(id)] as const).filter((e): e is readonly [string, ActiveSession] => e[1] !== undefined);
    if (media && video && !media.isEnded && this.reconnect === r && viewers.length > 0) {
      const continued = Boolean(this.settings.recordReconnect && !media.isRing && this.recorder?.adopt(media.callObject));
      this.endReconnect(r, continued);
      const fedBefore = this.fed.has(media);
      for (const [id, a] of viewers) {
        this.attachMedia(id, a, media, false, early); // these views get the first units only
      }
      for (const u of early) {
        if (!fedBefore) {
          this.keyframes.push(u); // the cache's listener was added just now: it missed them
        }
        if (continued) {
          this.recorder?.onCallVideo(media.callObject, u);
        }
      }
      const back = Math.round((Date.now() - r.endedAt) / 1000);
      for (const [, a] of viewers) {
        a.stats.reconnect = `call ended; back after ${back} s`;
      }
      this.log.info(
        `Doorbell camera: live view back ${back} s after the call ended (try ${r.attempts}), ` +
          `${viewers.length} view(s)${continued ? ', recorded as the rest of the ring' : ''}`,
      );
      return;
    }
    // Our own call nobody took: hung up. A ring is left alone (someone may be answering it).
    if (media && !media.isEnded && !media.isRing && ![...this.active.values()].some((a) => a.media === media)) {
      void media.end(video ? 'no viewer' : 'no video after calling the panel again');
    }
  }

  /** The wait is over; `adopted`: the clip went on with the new call, else a clip held for it ends. */
  private endReconnect(r: Reconnect, adopted = false): void {
    clearTimeout(r.timer);
    clearInterval(r.repeat);
    if (this.reconnect === r) {
      this.reconnect = undefined;
    }
    if (!adopted) {
      this.recorder?.releaseHold(r.ringCall);
    }
  }

  private giveUpReconnect(r: Reconnect): void {
    this.endReconnect(r);
    const reason = 'the entrance panel did not take a new call in time';
    this.log.info(`Doorbell camera: ${reason} (${r.attempts} tries in ${Math.round((Date.now() - r.endedAt) / 1000)} s); the live view ends`);
    for (const id of r.views) {
      if (this.active.has(id)) {
        this.controller.forceStopStreamingSession(id);
        void this.stopStream(id, reason);
      }
    }
  }

  /** Keeps the call's keyframes for the snapshot and later views: once per call, however many watch it. */
  private feedKeyframes(media: MediaSession): void {
    if (this.fed.has(media)) {
      return;
    }
    this.fed.add(media);
    media.on('video', (unit: Buffer) => this.keyframes.push(unit));
  }

  /** Reads ffmpeg's progress (key=value lines) for the number of frames sent to the Home app. */
  private watchProgress(active: ActiveSession): void {
    let rest = '';
    active.video?.stdout.on('data', (d: Buffer) => {
      const lines = (rest + d.toString()).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('frame=')) {
          active.stats.framesOut = Number(line.slice(6)) || active.stats.framesOut;
        }
      }
    });
  }

  private async startCapture(): Promise<MediaCapture | undefined> {
    try {
      await MediaCapture.prepare(this.settings.mediaCaptureDir);
      const c = new MediaCapture(this.settings.mediaCaptureDir);
      this.log.info(`Doorbell camera: saving this call's media to ${c.base}.*`);
      return c;
    } catch (e) {
      this.log.warn(`Doorbell camera: can't save media to ${this.settings.mediaCaptureDir}: ${(e as Error).message}`);
      return undefined;
    }
  }

  /** The one-line summary of a live view, for the log. */
  private summary(active: ActiveSession, reason: string): string {
    const s = active.stats;
    const secs = (at: number) => `${((at - s.startedAt) / 1000).toFixed(1)} s`;
    const parts = [
      `${secs(Date.now())}`,
      s.live ? 'live' : 'still picture',
      `asked ${s.request}`,
      s.live ? `first picture ${s.firstPictureAt ? secs(s.firstPictureAt) : 'never'}` : '',
      `frames sent to the Home app=${s.framesOut}`,
      s.live ? `video units to ffmpeg=${s.unitsToFfmpeg}` : '',
      `Home app reports=${s.homekitReports}`,
      this.settings.talkBack && s.live ? `microphone data=${s.micFrames}` : '',
      `ended: ${reason}`,
    ].filter(Boolean);
    const media = s.live && active.media ? `; ${active.media.describe()}` : '';
    return `Doorbell camera: live view summary: ${parts.join(', ')}${media}`;
  }

  private startTalkBack(active: ActiveSession, p: PendingSession, media: MediaSession): void {
    // With the Home app's microphone off, no sound arrives and ffmpeg stops waiting for it with
    // "Operation timed out": nobody talked, which is no problem.
    const talk = this.spawnProcess('talk-back', TALK_BACK_ARGS, isTalkBackTimeout);
    talk.stdin.end(talkSdp(p.address, p.ipv6, p.audioReturnPort, p.audioSrtp));
    let pending = Buffer.alloc(0);
    let frames = 0;
    talk.stdout.on('data', (d: Buffer) => {
      if (frames === 0) {
        this.log.debug('Doorbell camera: talk-back: sound from the Home app microphone is arriving');
        // Sound in live view without a ring, 'when you talk': the microphone turns the sound on.
        Promise.resolve()
          .then(() => media.openSound())
          .catch((e: Error) => this.log.debug(`Doorbell camera: could not switch to sound (${e.message})`));
      }
      frames++;
      active.stats.micFrames++;
      active.capture?.talk.write(d);
      pending = Buffer.concat([pending, d]);
      // Two viewers talking at once would interleave their sound into a garble: whoever
      // talks first keeps the line until they have been quiet (no data) for a second.
      const now = Date.now();
      const talker = this.talkers.get(media);
      if (talker && talker.who !== active && now - talker.at < 1000) {
        pending = Buffer.alloc(0);
        return;
      }
      this.talkers.set(media, { who: active, at: now });
      while (pending.length >= ALAW_FRAME_BYTES) {
        const frame = pending.subarray(0, ALAW_FRAME_BYTES);
        pending = pending.subarray(ALAW_FRAME_BYTES);
        void media.sendAudio(frame).catch(() => undefined);
      }
    });
    active.talk = talk;
  }

  /** `expected`: ffmpeg output that is no problem, logged as debug instead of as a warning. */
  private spawnProcess(what: string, args: string[], expected?: (text: string) => boolean): ChildProcessWithoutNullStreams {
    this.log.debug(`Doorbell camera: ${what}: ${this.ffmpeg} ${args.join(' ')}`);
    const p = spawn(this.ffmpeg, args);
    p.stdin.on('error', () => undefined);
    p.stderr.on('data', (d: Buffer) => {
      const text = `Doorbell camera ${what}: ${d.toString().trim().slice(0, 300)}`;
      if (expected?.(text)) {
        this.log.debug(text);
      } else {
        this.log.warn(text);
      }
    });
    p.on('error', (e) => this.log.error(`Doorbell camera ${what}: ${e.message}`));
    return p;
  }

  /** Homebridge is shutting down: stop every view, so no ffmpeg is left running. */
  /**
   * Gives the camera's accessory its controller, and before it the recording motion sensor (or
   * removes one left from when recording was on). Once per accessory.
   */
  attach(accessory: PlatformAccessory): void {
    const old = accessory.getServiceById(this.api.hap.Service.MotionSensor, MOTION_SUBTYPE);
    if (old && old !== this.motionService) {
      accessory.removeService(old);
    }
    if (this.motionService && !accessory.services.includes(this.motionService)) {
      accessory.addService(this.motionService);
    }
    accessory.configureController(this.controller);
    this.recorder?.attached();
  }

  async shutdown(): Promise<void> {
    this.pending.clear();
    this.recorder?.shutdown();
    await Promise.all([...this.active.keys()].map((id) => this.stopStream(id, 'Homebridge is shutting down')));
  }

  private async stopStream(sessionID: string, reason: string): Promise<void> {
    const active = this.active.get(sessionID);
    if (!active) {
      return;
    }
    this.active.delete(sessionID);
    clearTimeout(active.inactivity);
    if (this.reconnect?.views.delete(sessionID) && this.reconnect.views.size === 0) {
      this.log.debug('Doorbell camera: the last waiting live view closed; not calling the panel again');
      this.endReconnect(this.reconnect);
    }
    for (const u of active.unbind.splice(0)) {
      u();
    }
    this.log.info(this.summary(active, reason));
    // Live views only: the Home app also asks for still pictures each time it shows the tile.
    if (active.stats.live) {
      const secs = Math.round((Date.now() - active.stats.startedAt) / 1000);
      const note = active.stats.reconnect ? ` (${active.stats.reconnect})` : '';
      this.onEvent('view', active.stats.firstPictureAt ? `Live view, ${secs} s${note}` : `Live view: no video (${reason})`, active.stats.startedAt);
    }
    for (const c of active.cleanup) {
      c();
    }
    for (const proc of [active.video, active.audio, active.talk]) {
      if (proc && proc.exitCode === null) {
        proc.stdin.destroy();
        proc.kill('SIGKILL');
      }
    }
    try {
      active.socket?.close();
    } catch {
      // already closed
    }
    // Last viewer gone: hang up, as closing the call in the app does.
    if (active.media && ![...this.active.values()].some((s) => s.media === active.media)) {
      await active.media.end(reason).catch(() => undefined);
    }
  }
}

/**
 * Watches `media`'s video: `first` resolves true at its first unit, false if it ends first or
 * nothing comes within `ms`; `stop` ends the watch and returns the units seen until then.
 */
function watchVideo(media: MediaSession, ms: number): { first: Promise<boolean>; stop: () => Buffer[] } {
  const units: Buffer[] = [];
  let settle: (ok: boolean) => void = () => undefined;
  const first = new Promise<boolean>((resolve) => (settle = resolve));
  const onVideo = (unit: Buffer) => {
    units.push(unit);
    settle(true);
  };
  const onEnd = () => settle(false);
  const timer = setTimeout(() => settle(false), ms);
  media.on('video', onVideo);
  media.once('end', onEnd);
  return {
    first,
    stop: () => {
      clearTimeout(timer);
      media.off('video', onVideo);
      media.off('end', onEnd);
      return units;
    },
  };
}
