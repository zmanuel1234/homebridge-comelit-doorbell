// Shared fakes and frames captured from a real 6741W (model MSVU, firmware 2.1.0).

import type { API, Logging } from 'homebridge';
import type { Channel } from '../src/channels.js';
import type { IconaBridgeClient } from '../src/client.js';
import type { DoorbellCamera } from '../src/camera.js';
import { resolveSettings, type ActuatorType, type ComelitPlatformConfig, type Settings } from '../src/config.js';
import type { Door, IntercomEvent, OpenResult } from '../src/models.js';
import { parseFrame, type CtpFrame } from '../src/ctp.js';
import type { EventEmitter } from 'node:events';
import assert from 'node:assert';
import { ComelitIntercomPlatform } from '../src/platform.js';
import type { VipEventListener } from '../src/vipListener.js';

const hex = (s: string): Buffer => Buffer.from(s.replace(/\s/g, ''), 'hex');

const frames = {
  // 14:01:57 incoming call (INVITE) from SB100001 to SB000002, addressed to our SB0000023
  invite: hex('c018 3696 b4d7 0028 0001 5342 3130 3030 3031 0000 5342 3030 3030 3032 0000 0100 c035 a838 5342 3130 3030 3031 0000 5050 ffff ffff 5342 3030 3030 3032 0000 5342 3030 3030 3032 3300'),
  // 14:01:57 the caller's capabilities on the same call
  capabilities: hex('4018 3696 b5d7 0008 0003 5003 3b00 0000 ffff ffff 5342 3030 3030 3032 0000 5342 3030 3030 3032 3300'),
  // 14:02:19 RELEASE cause 8 (busy) answering our open request on connection 07d4
  busyRelease: hex('6018 87d4 90f2 0003 000e 0800 ffff ffff 5342 3130 3030 3031 0000 5342 3030 3030 3032 3300'),
  // 14:02:12 our open request (connection 07d4, seq f1, ack 90)
  openRequest: hex('c018 07d4 f190 000d 002d 5342 3130 3030 3031 0000 0100 0000 ffff ffff 5342 3030 3030 3032 3300 5342 3130 3030 3031 0000'),
  // 14:02:44 our in-place registration
  register: hex('c018 d475 ef6a 0011 0040 d475 5342 3030 3030 3032 3300 100e 0000 0000 ffff ffff 5342 3030 3030 3032 3300 5342 3030 3030 3032 0000'),
};

/** Casts a hand-built fake to the type the code under test expects. */
function fake<T>(value: unknown): T {
  return value as T;
}

/** A value's private members, as a test reaches into them. */
const internals: <T>(value: unknown) => T = fake;

/** A client that records what is sent on the CTPP channel. */
interface FakeClient {
  sent: Buffer[];
  channel: Channel;
  getChannel(): Channel;
  removeChannel(): void;
  sendBinary(channel: Channel, data: Buffer): Promise<void>;
}

function fakeClient(): FakeClient & IconaBridgeClient {
  const sent: Buffer[] = [];
  const channel = fake<Channel>({ name: 'CTPP', isOpen: true, serverChannelId: 1, responseQueue: { clear() {}, dequeue: () => new Promise(() => {}) } });
  return fake<FakeClient & IconaBridgeClient>({
    sent,
    channel,
    getChannel: () => channel,
    removeChannel() {},
    sendBinary: async (_ch: Channel, b: Buffer) => { sent.push(Buffer.from(b)); },
  });
}

/** A Homebridge log that keeps its lines, each prefixed with its level (I, W, E or D). */
type QuietLog = Logging & { lines: string[] };

function quietLog(): QuietLog {
  const lines: string[] = [];
  const add = (level: string) => (m: unknown) => lines.push(`${level} ${String(m)}`);
  return fake<QuietLog>({ lines, info: add('I'), warn: add('W'), error: add('E'), debug: add('D') });
}

/** A characteristic of the fake API: its handlers and the last value and status it got. */
interface FakeCharacteristic {
  value?: unknown;
  statusCode?: number;
  events?: number;
  /** The handlers the code under test registered (undefined until it does, as in JavaScript). */
  get: () => unknown;
  set: (value: unknown) => unknown;
  onGet(f: () => unknown): FakeCharacteristic;
  onSet(f: (value: unknown) => unknown): FakeCharacteristic;
  updateValue(v: unknown): FakeCharacteristic;
}

/** A service of the fake API; its type and characteristics are plain keys. */
class FakeService {
  readonly chars = new Map<unknown, FakeCharacteristic>();
  constructor(readonly UUID: string, readonly subtype?: string) {}
  getCharacteristic(k: unknown): FakeCharacteristic {
    let c = this.chars.get(k);
    if (!c) {
      const made = fake<FakeCharacteristic>({
        onGet(f: () => unknown) { made.get = f; return made; },
        onSet(f: (value: unknown) => unknown) { made.set = f; return made; },
        updateValue(v: unknown) { made.value = v; return made; },
      });
      c = made;
      this.chars.set(k, c);
    }
    return c;
  }
  testCharacteristic(k: unknown): boolean { return this.chars.has(k); }
  addOptionalCharacteristic(k: unknown): void { this.getCharacteristic(k); }
  setCharacteristic(k: unknown, v: unknown): this { this.getCharacteristic(k).value = v; return this; }
  // As HAP-NodeJS: an error only sets the status (no value change, nothing sent to Home).
  updateCharacteristic(k: unknown, v: unknown): this {
    const c = this.getCharacteristic(k);
    if (v instanceof Error) { c.statusCode = (v as Error & { hapStatus?: number }).hapStatus; } else { c.value = v; c.statusCode = 0; c.events = (c.events ?? 0) + 1; }
    return this;
  }
}

/** What the plugin keeps in an accessory's context, as the tests read and set it. */
interface AccessoryContext {
  door?: Partial<Door>;
  camera?: unknown;
  intercomName?: string;
  on?: boolean;
  /** Set by a mode switch; undefined until then. */
  until: number;
  [key: string]: unknown;
}

/** An accessory of the fake API; `s` holds its services by type. */
class FakeAccessory {
  displayName: string;
  readonly UUID: string;
  context = fake<AccessoryContext>({});
  readonly s: Record<string, FakeService> = { info: new FakeService('info') };
  constructor(name: string, uuid: string) { this.displayName = name; this.UUID = uuid; }
  updateDisplayName(name: string): void { this.displayName = name; }
  /** Typed as present: a test that reads a service the plugin did not add fails at once, as before. */
  getService(t: string): FakeService { return fake<FakeService>(this.s[t]); }
  addService(t: string, _name?: string, subtype?: string): FakeService { return (this.s[t] = new FakeService(t, subtype)); }
  removeService(svc: FakeService): void { for (const k of Object.keys(this.s)) if (this.s[k] === svc) delete this.s[k]; }
}

class HapStatusError extends Error {
  readonly hapStatus: number;
  constructor(status: number) { super(String(status)); this.hapStatus = status; }
}

/** The fake API as the tests use it: the accessories registered, and how often one was registered twice. */
interface FakeApiState {
  registered: Set<string>;
  duplicates: number;
  platformAccessory: typeof FakeAccessory;
  user?: { storagePath(): string };
  registerPlatformAccessories(plugin: string, platform: string, accessories: FakeAccessory[]): void;
}

/** The fake API, typed as Homebridge's where the two agree. */
type FakeApi = Omit<API, keyof FakeApiState> & FakeApiState;

/** A fake Homebridge API: services and characteristics as plain objects, accessories as registered. */
function fakeApi(): FakeApi {
  const registered = new Set<string>();
  const api = {
    registered,
    duplicates: 0,
    hap: {
      Service: { AccessoryInformation: 'info', LockMechanism: 'lock', MotionSensor: 'motion', Doorbell: 'db', Speaker: 'sp', Switch: 'sw', ContactSensor: 'cs', Lightbulb: 'lb' },
      Characteristic: { LockCurrentState: { SECURED: 1, UNSECURED: 0 }, LockTargetState: { SECURED: 1, UNSECURED: 0 }, MotionDetected: 'md', Manufacturer: 'm', Model: 'mo', FirmwareRevision: 'fw', ConfiguredName: 'cn', SerialNumber: 's', Name: 'n', On: 'on', ContactSensorState: Object.assign('css', { CONTACT_DETECTED: 0, CONTACT_NOT_DETECTED: 1 }) },
      uuid: { generate: (s: string) => `uuid:${s}` },
      HapStatusError,
      HAPStatus: { NOT_ALLOWED_IN_CURRENT_STATE: -70412, SERVICE_COMMUNICATION_FAILURE: -70402 },
    },
    on() {},
    platformAccessory: FakeAccessory,
    registerPlatformAccessories(_p: string, _n: string, accs: FakeAccessory[]) {
      for (const a of accs) {
        if (registered.has(a.UUID)) { api.duplicates++; throw new Error('Cannot add a bridged Accessory with the same UUID'); }
        registered.add(a.UUID);
      }
    },
    updatePlatformAccessories() {},
    unregisterPlatformAccessories(_p: string, _n: string, accs: FakeAccessory[]) { for (const a of accs) registered.delete(a.UUID); },
  };
  return fake<FakeApi>(api);
}

/** A lock accessory's private parts, on the fake API. */
interface LockInternals {
  service: FakeService;
  lockState: number;
  opening: boolean;
  triggerOpen(): Promise<void>;
  refresh(): void;
  showOpened(repeat?: boolean): void;
  checkReachable(): void;
  [member: string]: unknown;
}

/** A mode switch's (doctor mode, next visitor) private parts, on the fake API. */
interface SwitchInternals {
  accessory: FakeAccessory;
  service: FakeService;
  on: boolean;
  timer?: NodeJS.Timeout;
  dispose(): void;
  [member: string]: unknown;
}

/**
 * The platform's call handler as the tests set it: a hand-made one with only the methods a test
 * needs, or the real one with some of them replaced.
 */
interface CallHandlerFake {
  ringingCall?: () => object | undefined;
  activeCall?: () => object | undefined;
  openInCall?: (door: Door, force?: boolean, stillWanted?: () => boolean) => Promise<OpenResult | null>;
  openWithLiveViewPaused?: (open: () => Promise<OpenResult>) => Promise<OpenResult | null>;
  liveViewShowing?: () => boolean;
  liveViewEndedAt?: number;
  [member: string]: unknown;
}

/** A device configuration as the tests write it: only the fields a test needs. */
interface TestDeviceConfig {
  aptAddress?: string;
  aptSubaddress?: number;
  doors: Array<Partial<Door>>;
  cameras: unknown[];
  [field: string]: unknown;
}

/** An event as the tests report it to the platform (the time is optional). */
type TestEvent = Pick<IntercomEvent, 'eventType' | 'aptAddress'> & Partial<IntercomEvent>;

/**
 * The platform's private parts, as the tests set them up, replace or read them. The accessories
 * a test reads are typed as present: the test fails at once if one was not made, as before.
 */
interface PlatformInternals {
  client?: IconaBridgeClient;
  deviceConfig: TestDeviceConfig;
  vipListener?: VipEventListener | { takeRenewalChecks(): number; stop(): Promise<unknown> };
  callHandler: CallHandlerFake;
  camera?: DoorbellCamera | { recorder: object };
  log: Logging;
  accessories: Omit<Map<string, FakeAccessory>, 'get'> & { get(uuid: string): FakeAccessory };
  lockAccessories: Map<string, LockInternals>;
  doorbellAccessory: { sensor: FakeService; [member: string]: unknown };
  cameraAccessories: Array<{ service: FakeService; [member: string]: unknown }>;
  offlineSensor: { service: FakeService; refresh(): void; [member: string]: unknown };
  doctorSwitch: SwitchInternals;
  nextVisitor: SwitchInternals;
  firmware?: string;
  firmwareTries: number;
  builtFrom?: string;
  downSince: number | undefined;
  lastRingAt: number;
  offlineTimer?: NodeJS.Timeout;
  reconnectTimer?: NodeJS.Timeout;
  discoverAccessories(config: TestDeviceConfig): void;
  onEvent(event: TestEvent): void;
  setupDevice(): Promise<void>;
  teardown(): void;
  openOnce(door: Partial<Door>, retryBusy?: boolean): Promise<OpenResult>;
  openDoor(door: Partial<Door>): Promise<OpenResult>;
  reregister(client: object): Promise<void>;
  actuatorType(door: Partial<Door>): ActuatorType;
  pressActuator(door: Partial<Door>): Promise<OpenResult>;
  readFirmware(client: IconaBridgeClient): Promise<void>;
  scheduleReconnect(why: 'planned' | 'dropped' | true): void;
  onClientDisconnect(planned: boolean): void;
  restoreCached(): void;
  configureAccessory(accessory: FakeAccessory): void;
  markDown(): void;
  watchDown(): void;
  clearDownTimers(): void;
  refreshReachability(): void;
  unreachable(): boolean;
}

/** A platform as the tests see it: its public members, and the private ones above. */
type TestPlatform = Omit<ComelitIntercomPlatform, keyof PlatformInternals> & PlatformInternals;

/** A platform on the fake API, with its private parts reachable. */
function testPlatform(log: object, config: Record<string, unknown>, api: FakeApi): TestPlatform {
  return internals<TestPlatform>(new ComelitIntercomPlatform(fake<Logging>(log), fake<ComelitPlatformConfig>(config), fake<API>(api)));
}

/** A frame as read from the intercom (the test fails if it can't be read). */
function frameOf(raw: Buffer | undefined): CtpFrame {
  const f = raw && parseFrame(raw);
  assert.ok(f, 'a readable frame');
  return f;
}

/** A frame from the intercom, written out by hand. */
const incoming = (fields: object) => fake<CtpFrame>(fields);

/** A door as the tests give one: only the fields the open needs. */
const doorOf = (fields: object) => fake<Door>(fields);

/** A media handler: an RTP packet for one channel handle. */
type Handler = (data: Buffer) => void;

/** The fake connection: the channels opened and closed, their handlers, and the media sent. */
interface FakeMediaClient extends EventEmitter {
  opened: Array<[string, string, number]>;
  closed: number[];
  handlers: Map<number, Handler>;
  media: Array<[number, Buffer]>;
  openChannel(name: string, type?: unknown, extra?: unknown, trailing?: unknown, wire?: string): Promise<{ serverChannelId: number }>;
  closeHandle(name: string, h: number): Promise<void>;
  binaryHandlerFor(h: number): Handler | undefined;
  setBinaryHandler(h: number, fn?: Handler): unknown;
  sendOnHandle(h: number, data: Buffer): Promise<unknown>;
}

/** The handler a channel handle has now (the test fails if it has none). */
function handlerOf(client: FakeMediaClient, h: number): Handler {
  const fn = client.handlers.get(h);
  assert.ok(fn, `a handler for 0x${h.toString(16)}`);
  return fn;
}

/** The call handler's and media session's logs, which the tests replace. */
const setLog = (target: object, log: Logging) => { internals<{ log: Logging }>(target).log = log; };

/** The settings for a configuration as written in config.json (any value, as a user may write it). */
function settingsFrom(config: Record<string, unknown>): Settings {
  return resolveSettings(fake<ComelitPlatformConfig>(config));
}

/** A setting in config.schema.json. */
interface SchemaField {
  type?: string;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  properties?: Record<string, SchemaField>;
  [key: string]: unknown;
}

/** An entry of the settings form's layout: a setting's key, or a section with its own items. */
type LayoutItem = string | { key?: string; items?: LayoutItem[]; [key: string]: unknown };

/** config.schema.json, as the tests read it. */
interface PluginSchema {
  pluginAlias: string;
  customUiPath?: string;
  schema: { properties: Record<string, SchemaField> };
  layout: Array<Exclude<LayoutItem, string>>;
  [key: string]: unknown;
}

/** A client's private parts, as the tests set them up or read them. */
interface ClientInternals {
  socket: unknown;
  channels: Map<string, Channel>;
  pendingCallbacks: Map<unknown, unknown>;
  onData(data: Buffer): void;
}

const clientInternals = (client: IconaBridgeClient): ClientInternals => internals<ClientInternals>(client);

/** The settings page server's answer to a request, over Homebridge's UI IPC. */
interface UiReply<T = unknown> {
  requestId?: number;
  success?: boolean;
  data: T;
}

/** A message from the settings page server: `ready`, or a `response` carrying a reply. */
interface UiMessage {
  action?: string;
  payload: UiReply;
}

const uiMessage = (m: unknown): UiMessage => m as UiMessage;

export { hex, frames, fake, internals, fakeClient, quietLog, fakeApi, FakeService, FakeAccessory, uiMessage, clientInternals, testPlatform, settingsFrom, frameOf, incoming, doorOf, handlerOf, setLog };
export type { FakeClient, QuietLog, FakeCharacteristic, FakeApiState, FakeApi, SchemaField, LayoutItem, PluginSchema, UiReply, UiMessage, ClientInternals, PlatformInternals, TestPlatform, LockInternals, SwitchInternals, CallHandlerFake, TestDeviceConfig, TestEvent, Handler, FakeMediaClient, AccessoryContext };
