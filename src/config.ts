import type { PlatformConfig } from 'homebridge';
import type { AnswerMode } from './call.js';

/** Sound in live view without a ring. */
export type LiveViewSound = 'off' | 'talk' | 'always';
/** How an actuator shows in HomeKit: a lock (opens only after a ring), or a button for a light. */
export type ActuatorType = 'lock' | 'switch' | 'light';

/** An actuator's name as matched against the settings: case and spaces don't matter. */
export function actuatorKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export type DoctorMode = 'off' | 'switch' | 'always';
import { DEFAULT_RECONNECT_DELAY_S, ICONA_BRIDGE_PORT, PLANNED_RECONNECT_DELAY_MS } from './settings.js';

/** The plugin's block in config.json (see config.schema.json). */
export interface ComelitPlatformConfig extends PlatformConfig {
  host?: string;
  port?: number | string;
  token?: string;
  subaddress?: number | string;
  enableNotifications?: boolean;
  reconnectDelay?: number | string;
  leaseRefreshMode?: string;
  leaseRefreshMinutes?: number;
  leaseRecycleMinutes?: number;
  ringWindowSeconds?: number | string | null;
  doorbellTriggerUrl?: string;
  registerPush?: boolean;
  answerMode?: string;
  doctorMode?: string;
  doctorModeDelaySeconds?: number | string;
  doctorModeMinutes?: number | string;
  doctorModeSensor?: boolean | string;
  nextVisitorSwitch?: boolean | string;
  nextVisitorMinutes?: number | string;
  nextVisitorSensor?: boolean | string;
  offlineSensor?: boolean | string;
  openRepeat?: number | string;
  openRepeatSeconds?: number | string;
  camera?: boolean;
  talkBack?: boolean;
  videoQuality?: string;
  videoCodec?: string;
  ffmpegPath?: string;
  snapshotImage?: string;
  mediaCaptureDir?: string;
  ringPreview?: boolean;
  liveViewWithoutRing?: boolean | string;
  liveViewSound?: boolean | string;
  recording?: boolean | string;
  recordAfterOpen?: boolean | string;
  reconnectSeconds?: number | string;
  recordReconnect?: boolean | string;
  duplicateUnlockSeconds?: number | string;
  doorVolume?: number | string;
  mediaStartTimeoutSeconds?: number;
  mediaSilenceSeconds?: number;
  videoRefreshSeconds?: number;
  liveViewWaitSeconds?: number;
  maxReconnectDelay?: number;
  eventHistoryDays?: number | string;
  lastVisitorMinutes?: number;
}

/** Settings with defaults applied. */
export interface Settings {
  /** Actuators shown as a switch or light, by actuatorKey(name); the rest are locks. */
  actuatorTypes: Record<string, ActuatorType>;
  host: string;
  port: number;
  token: string;
  subaddress?: number;
  enableNotifications: boolean;
  reconnectDelayMs: number;
  /** Longest wait between reconnect attempts while the intercom can't be reached. */
  maxReconnectDelayMs: number;
  /** Recent events are kept this many days. */
  eventHistoryDays: number;
  leaseMode: 'reconnect' | 'inplace';
  leaseRefreshMs: number;
  leaseRecycleMs: number;
  /** 0 = unlocking allowed at any time. */
  ringWindowMs: number;
  /** Empty = no trigger. */
  doorbellTriggerUrl: string;
  registerPush: boolean;
  answerMode: AnswerMode;
  /** Open the door by itself on every ring: never, always, or while a HomeKit switch is on. */
  doctorMode: DoctorMode;
  doctorModeDelayMs: number;
  /** The Doctor Mode switch turns itself off after this long; 0: never. */
  doctorModeMs: number;
  /** A contact sensor that follows the Doctor Mode switch (Open while on). */
  doctorModeSensor: boolean;
  /** Show the Next Visitor switch: the next ring opens the door, then it turns itself off. */
  nextVisitorSwitch: boolean;
  /** The Next Visitor switch turns itself off after this long if nobody rings. */
  nextVisitorMs: number;
  /** A contact sensor that follows the Next Visitor switch (Open while on). */
  nextVisitorSensor: boolean;
  /** A contact sensor that opens while the intercom has been unreachable for 2 minutes. */
  offlineSensor: boolean;
  /**
   * Buzzes per unlock: the door release is sent this many times, for an entrance behind two
   * doors (the first buzz opens the street door, the next ones the inner door).
   */
  openRepeat: number;
  /** Time from one buzz to the next (start to start), for openRepeat above 1. */
  openRepeatMs: number;
  /** Experimental: a doorbell camera with the intercom's video. */
  camera: boolean;
  talkBack: boolean;
  videoQuality: 'sd' | 'hd';
  /** ffmpeg video encoder for the camera (`copy` passes the intercom's H.264 through). */
  videoCodec: string;
  /** Empty: ffmpeg-for-homebridge if installed, else `ffmpeg` from PATH. */
  ffmpegPath: string;
  /** Image shown when there is no call; empty: a plain dark picture. */
  snapshotImage: string;
  /** If set, each call's raw video and audio are saved here, for troubleshooting. */
  mediaCaptureDir: string;
  /** Experimental: ask for the visitor's picture during the ring, before answering. */
  ringPreview: boolean;
  /**
   * Experimental: opening the live view when nobody is ringing places our own call to the
   * entrance panel, as the Comelit app's camera button does, so the view shows the panel's video.
   */
  liveViewWithoutRing: boolean;
  /**
   * Sound in live view without a ring: 'off' (video only), 'talk' (the call is placed again with
   * the sound when the Home app's microphone is turned on) or 'always' (sound from the start).
   */
  liveViewSound: LiveViewSound;
  /** HomeKit Secure Video: each ring is recorded (needs the doorbell camera, a home hub and iCloud+). */
  recording: boolean;
  /**
   * When HomeKit opens the door inside a ring that is being recorded (the lock answering the ring,
   * doctor mode, Next Visitor) with no live view open: keep the call up and its video coming for
   * the recording until the intercom ends the call, instead of hanging up after the open.
   */
  recordAfterOpen: boolean;
  /**
   * When the intercom ends a ring's call while live views are open: keep them open with the last
   * picture and call the entrance panel again (it takes a new call about 20 s after one ends),
   * for up to this long after the call ended (needs live view without a ring). 0: the views end.
   */
  reconnectMs: number;
  /** reconnectSeconds is in the config (not the default): warn if it can't work. */
  explicitReconnect: boolean;
  /** Record that reconnected view as the rest of the ring's clip (setting recordReconnect). */
  recordReconnect: boolean;
  /**
   * An unlock from HomeKit this soon after the same door opened only shows Unlocked again; no
   * second open is sent (several devices, or repeated taps). 0: every unlock opens.
   */
  duplicateUnlockMs: number;
  /** Gain on the intercom's audio to the Home app, in dB (0: as is). */
  doorVolumeDb: number;
  /** Hang up if no video or audio arrives this long after answering. */
  mediaStartTimeoutMs: number;
  /** Treat the call as over when media stops for this long. */
  mediaSilenceMs: number;
  /** Repeat the video request this often (the intercom stops sending after ~35 s otherwise). */
  videoRefreshMs: number;
  /** Longest wait for the intercom's media when a live view opens, before showing the picture. */
  liveViewWaitMs: number;
  /** After a call, show the last visitor this long, then the idle picture (0 = never). */
  lastVisitorMs: number;
  /** Values that were not valid and were replaced by their default, for the startup log. */
  invalid: string[];
}

const isSet = (v: unknown): boolean => v !== undefined && v !== null && v !== '';

/**
 * A number from the config: a real number, or a number written as plain text ("90", "1.5").
 * Anything else (true/false, blank text, lists, "0x10", "1e3") is NaN, so it is reported
 * instead of being read as 0 or as something unexpected.
 */
function toNumber(v: unknown): number {
  if (typeof v === 'number') {
    return v;
  }
  return typeof v === 'string' && /^\s*-?(\d+(\.\d*)?|\.\d+)\s*$/.test(v) ? Number(v) : NaN;
}

export function resolveSettings(c: ComelitPlatformConfig): Settings {
  const invalid: string[] = [];
  /** A number from the config (numbers typed as text are accepted), or the fallback if it isn't valid. */
  const num = (key: keyof ComelitPlatformConfig, fallback: number, ok: (n: number) => boolean): number => {
    const v: unknown = c[key]; // Homebridge types config fields as any: checked below
    if (!isSet(v)) {
      return fallback;
    }
    const n = toNumber(v);
    if (Number.isFinite(n) && ok(n)) {
      return n;
    }
    invalid.push(`${String(key)}: ${JSON.stringify(v)} is not valid, using ${fallback}`);
    return fallback;
  };
  /** A number above zero within the editor's limits, else the fallback, reported if it was set. */
  const pos = (key: keyof ComelitPlatformConfig, fallback: number, min: number, max: number): number =>
    num(key, fallback, (n) => n > 0 && n >= min && n <= max);
  /** One of the editor's choices; anything else is reported and gives the fallback. */
  const choice = <T extends string>(key: keyof ComelitPlatformConfig, options: readonly T[], fallback: T): T => {
    const v: unknown = c[key]; // Homebridge types config fields as any: checked below
    if (!isSet(v)) {
      return fallback;
    }
    const found = options.find((o) => o === v);
    if (found === undefined) {
      invalid.push(`${String(key)}: ${JSON.stringify(v)} is not valid, using ${fallback}`);
      return fallback;
    }
    return found;
  };
  /** Text (a path, a name); anything that isn't text is reported and gives ''. */
  const text = (key: keyof ComelitPlatformConfig): string => {
    const v: unknown = c[key]; // Homebridge types config fields as any: checked below
    if (!isSet(v)) {
      return '';
    }
    if (typeof v !== 'string') {
      invalid.push(`${String(key)}: ${JSON.stringify(v)} is not valid, using none`);
      return '';
    }
    return v.trim();
  };
  /** true/false, also written as text; anything else is reported and gives the fallback. */
  const bool = (key: keyof ComelitPlatformConfig, fallback: boolean): boolean => {
    const v: unknown = c[key]; // Homebridge types config fields as any: checked below
    if (!isSet(v) || typeof v === 'boolean') {
      return isSet(v) ? (v as boolean) : fallback;
    }
    if (v === 'true' || v === 'false') {
      return v === 'true';
    }
    invalid.push(`${String(key)}: ${JSON.stringify(v)} is not valid, using ${fallback}`);
    return fallback;
  };
  /** Sound in live view without a ring: 2.4.0-beta.2's true/false still mean 'always'/'off'. */
  const liveViewSound = (): LiveViewSound => {
    const v = c.liveViewSound;
    if (v === true || v === 'true') {
      return 'always';
    }
    if (v === false || v === 'false') {
      return 'off';
    }
    return choice('liveViewSound', ['off', 'talk', 'always'] as const, 'off');
  };
  /** The actuators setting: [{ name, type }]; entries that aren't valid are reported and skipped. */
  const actuatorTypes = (): Record<string, ActuatorType> => {
    const v: unknown = c.actuators;
    const types: Record<string, ActuatorType> = {};
    if (!isSet(v)) {
      return types;
    }
    if (!Array.isArray(v)) {
      invalid.push(`actuators: ${JSON.stringify(v)} is not valid, using none`);
      return types;
    }
    for (const e of v as unknown[]) {
      const entry = (e ?? {}) as { name?: unknown; type?: unknown };
      const name = typeof entry.name === 'string' ? actuatorKey(entry.name) : '';
      // A row with no name is an empty row the settings form adds: not a mistake, just nothing.
      const blankName = entry.name === undefined || entry.name === null || (typeof entry.name === 'string' && !name);
      if (e && typeof e === 'object' && blankName) {
        continue;
      }
      const type = (['lock', 'switch', 'light'] as const).find((t) => t === entry.type);
      if (!name || !type) {
        invalid.push(`actuators: ${JSON.stringify(e)} is not valid (it needs a name and a type: lock, switch or light), skipped`);
        continue;
      }
      types[name] = type;
    }
    return types;
  };
  // Fails closed: only an explicit 0 allows unlocking at any time; anything invalid keeps the 90 s window.
  const ringWindow = num('ringWindowSeconds', 90, (n) => n >= 0 && n <= 600);
  const subaddress = isSet(c.subaddress) ? num('subaddress', NaN, (n) => Number.isInteger(n) && n >= 0 && n <= 15) : NaN;
  const codec = text('videoCodec');
  if (codec === 'copy') {
    invalid.push("videoCodec: 'copy' can't show the intercom's video (it needs re-encoding), using libx264");
  }
  return {
    actuatorTypes: actuatorTypes(),
    host: text('host'),
    port: num('port', ICONA_BRIDGE_PORT, (n) => Number.isInteger(n) && n > 0 && n < 65536),
    token: text('token'),
    subaddress: Number.isNaN(subaddress) ? undefined : subaddress,
    enableNotifications: bool('enableNotifications', true),
    reconnectDelayMs: num('reconnectDelay', DEFAULT_RECONNECT_DELAY_S, (n) => n >= 1 && n <= 300) * 1000,
    maxReconnectDelayMs: pos('maxReconnectDelay', 300, 1, 3600) * 1000,
    eventHistoryDays: num('eventHistoryDays', 30, (n) => Number.isInteger(n) && n >= 1 && n <= 365),
    leaseMode: choice('leaseRefreshMode', ['inplace', 'reconnect'] as const, 'inplace'),
    leaseRefreshMs: pos('leaseRefreshMinutes', 2, 0.5, 55) * 60_000,
    leaseRecycleMs: pos('leaseRecycleMinutes', 50, 5, 55) * 60_000,
    ringWindowMs: ringWindow * 1000,
    doorbellTriggerUrl: text('doorbellTriggerUrl'),
    registerPush: bool('registerPush', false),
    answerMode: choice('answerMode', ['off', 'handshake', 'answer-on-open', 'answer-on-view'] as const, 'off'),
    doctorMode: choice('doctorMode', ['off', 'switch', 'always'] as const, 'off'),
    doctorModeDelayMs: num('doctorModeDelaySeconds', 2, (n) => n >= 0 && n <= 30) * 1000,
    doctorModeMs: num('doctorModeMinutes', 120, (n) => n >= 0 && n <= 1440) * 60_000,
    doctorModeSensor: bool('doctorModeSensor', false),
    nextVisitorSwitch: bool('nextVisitorSwitch', false),
    nextVisitorMs: num('nextVisitorMinutes', 120, (n) => n >= 1 && n <= 1440) * 60_000,
    nextVisitorSensor: bool('nextVisitorSensor', false),
    offlineSensor: bool('offlineSensor', false),
    openRepeat: num('openRepeat', 1, (n) => Number.isInteger(n) && n >= 1 && n <= 5),
    openRepeatMs: num('openRepeatSeconds', 6, (n) => n >= 1 && n <= 15) * 1000,
    camera: bool('camera', false),
    talkBack: bool('talkBack', true),
    videoQuality: choice('videoQuality', ['sd', 'hd'] as const, 'sd'),
    // 'copy' can't work: the intercom's stream needs new timestamps and its picture restored to 4:3,
    // both done by ffmpeg filters, which need re-encoding.
    videoCodec: ['', 'copy'].includes(codec) ? 'libx264' : codec,
    ffmpegPath: text('ffmpegPath'),
    snapshotImage: text('snapshotImage'),
    mediaCaptureDir: text('mediaCaptureDir'),
    ringPreview: bool('ringPreview', true),
    liveViewWithoutRing: bool('liveViewWithoutRing', false),
    liveViewSound: liveViewSound(),
    recording: bool('recording', false),
    recordAfterOpen: bool('recordAfterOpen', false),
    explicitReconnect: c.reconnectSeconds !== undefined && c.reconnectSeconds !== '',
    reconnectMs: minReconnect(num('reconnectSeconds', 45, (n) => Number.isInteger(n) && n >= 0 && n <= 120), invalid) * 1000,
    recordReconnect: bool('recordReconnect', false),
    duplicateUnlockMs: num('duplicateUnlockSeconds', 10, (n) => Number.isInteger(n) && n >= 0 && n <= 60) * 1000,
    doorVolumeDb: num('doorVolume', 12, (n) => n >= 0 && n <= 24),
    mediaStartTimeoutMs: pos('mediaStartTimeoutSeconds', 10, 1, 60) * 1000,
    mediaSilenceMs: pos('mediaSilenceSeconds', 5, 1, 60) * 1000,
    videoRefreshMs: pos('videoRefreshSeconds', 15, 5, 60) * 1000,
    liveViewWaitMs: pos('liveViewWaitSeconds', 8, 2, 20) * 1000,
    lastVisitorMs: num('lastVisitorMinutes', 5, (n) => n >= 0 && n <= 1440) * 60_000,
    invalid,
  };
}

/**
 * The panel takes no new call for about 20 s after one ends: a reconnect window shorter than
 * MIN_RECONNECT_S could never succeed, so 1 to 24 become MIN_RECONNECT_S (0 stays off).
 */
const MIN_RECONNECT_S = 25;
function minReconnect(n: number, invalid: string[]): number {
  if (n > 0 && n < MIN_RECONNECT_S) {
    invalid.push(`reconnectSeconds: ${n} is too short (the entrance panel takes no new call for about 20 s), using ${MIN_RECONNECT_S}`);
    return MIN_RECONNECT_S;
  }
  return n;
}

/**
 * Wait before reconnect attempt number `failures` (0 = first): the reconnect delay, doubled after
 * each failed attempt, up to the maximum. -1 is a planned reconnect (registration refresh).
 */
export function reconnectDelay(s: Pick<Settings, 'reconnectDelayMs' | 'maxReconnectDelayMs'>, failures: number): number {
  if (failures < 0) {
    // A planned reconnect: keep the gap without a registration short.
    return Math.min(s.reconnectDelayMs, PLANNED_RECONNECT_DELAY_MS);
  }
  return Math.min(s.reconnectDelayMs * 2 ** Math.min(failures, 20), Math.max(s.maxReconnectDelayMs, s.reconnectDelayMs));
}

/**
 * How the call handler follows calls. Doctor mode and the Next Visitor switch answer calls
 * themselves, so they need calls followed (handshake) even with answering off.
 */
export function callHandlerMode(s: Settings): Settings['answerMode'] {
  const follows = s.doctorMode !== 'off' || s.nextVisitorSwitch || (s.camera && (s.recording || s.liveViewWithoutRing));
  return s.answerMode === 'off' && follows ? 'handshake' : s.answerMode;
}

/** Settings that don't work together, as log warnings. */
export function settingsWarnings(s: Settings): string[] {
  const w: string[] = [...s.invalid];
  if (s.doctorMode !== 'off' && !s.enableNotifications) {
    w.push("doctorMode needs 'Listen for rings' (enableNotifications); without rings it never opens.");
  }
  if (s.recording && !s.camera) {
    w.push("Recording (HomeKit Secure Video) needs the doorbell camera ('camera'); it is off.");
  }
  if (s.recording && s.camera && !s.enableNotifications) {
    w.push("Recording (HomeKit Secure Video) needs 'Listen for rings' (enableNotifications); without rings nothing is recorded.");
  }
  if (s.recordAfterOpen && !(s.recording && s.camera)) {
    w.push("'Recording: keep going after the door opens' (recordAfterOpen) needs 'Record rings' (recording) and the doorbell camera; it does nothing without them.");
  }
  if (s.recordAfterOpen && s.recording && s.camera && s.doctorMode === 'off' && !s.nextVisitorSwitch && (s.answerMode === 'off' || s.answerMode === 'handshake')) {
    w.push("'Recording: keep going after the door opens' (recordAfterOpen) only applies when the door opens inside a ring: the lock does that with 'Answer the ring' at answer-on-open or answer-on-view, and doctor mode and Next Visitor always do; with neither, it does nothing.");
  }
  if (s.recordReconnect && !(s.recording && s.camera && s.liveViewWithoutRing && s.reconnectMs > 0 && s.answerMode === 'answer-on-view')) {
    w.push("'Recording: include the reconnected live view' (recordReconnect) needs 'Record rings' (recording), the doorbell camera, 'Live view without a ring' (liveViewWithoutRing), 'Answer the ring' at answer-on-view and 'Reconnect live views' (reconnectSeconds) above 0; it does nothing without them.");
  }
  if (s.explicitReconnect && s.reconnectMs > 0 && s.camera && s.liveViewWithoutRing && s.answerMode !== 'answer-on-view') {
    w.push("'Reconnect live views' (reconnectSeconds) only works with 'Answer the ring' at answer-on-view (in the other modes a live view never shares the ring's call); it does nothing now. Switch 'Answer the ring' to answer-on-view, or remove reconnectSeconds in the plugin's JSON config (the settings page hides it in this mode).");
  }
  if (s.doctorModeSensor && s.doctorMode !== 'switch') {
    w.push("The Doctor Mode sensor (doctorModeSensor) needs doctorMode 'switch'; it is not added.");
  }
  if (s.nextVisitorSensor && !s.nextVisitorSwitch) {
    w.push('The Next Visitor sensor (nextVisitorSensor) needs the Next Visitor switch (nextVisitorSwitch); it is not added.');
  }
  if (s.nextVisitorSwitch && !s.enableNotifications) {
    w.push("The Next Visitor switch needs 'Listen for rings' (enableNotifications); without rings it never opens.");
  }
  if (!s.enableNotifications && s.ringWindowMs > 0) {
    w.push(
      "'Listen for rings' (enableNotifications) is off, so no ring is ever seen and the lock refuses to open. " +
        "To use only the lock, set 'Unlock allowed for' (ringWindowSeconds) to 0.",
    );
  }
  if (s.answerMode === 'answer-on-view' && !s.camera) {
    w.push("answerMode 'answer-on-view' needs the doorbell camera (camera: true); without it nothing answers the ring.");
  }
  if (s.liveViewWithoutRing && !s.camera) {
    w.push("'Live view without a ring' (liveViewWithoutRing) needs the doorbell camera (camera: true); it is off.");
  }
  if (s.liveViewSound !== 'off' && !s.liveViewWithoutRing) {
    w.push("'Sound in live view without a ring' (liveViewSound) needs 'Live view without a ring' (liveViewWithoutRing); it is off.");
  }
  if (s.liveViewSound === 'talk' && s.liveViewWithoutRing && !s.talkBack) {
    w.push("'Sound in live view without a ring: when you talk' needs 'Talk-back' (talkBack): without it the Home app has no microphone to turn it on.");
  }
  if (s.liveViewWithoutRing && s.camera && !s.enableNotifications) {
    w.push("'Live view without a ring' (liveViewWithoutRing) needs 'Listen for rings' (enableNotifications): the call to the panel uses that connection.");
  }
  if (s.camera && s.doorbellTriggerUrl) {
    w.push('The doorbell camera rings in HomeKit by itself; with doorbellTriggerUrl set as well, each ring gives two notifications. Clear the trigger URL once the camera works.');
  }
  return w;
}
