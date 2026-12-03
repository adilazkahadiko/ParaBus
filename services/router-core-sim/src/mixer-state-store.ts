import { existsSync, readFileSync, renameSync, statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, join } from "node:path";
import { AudioChannel, AudioEngine, VcBus, type DirectRoute, type MatrixRoute } from "./audio-engine.ts";
import type { ControlPlane } from "./control-plane.ts";
import { PrivateFileSaveQueue, protectPrivateFileSync, writePrivateFile } from "./private-files.ts";

interface BusState {
  id: string; label: string; guildId?: string; voiceChannelId?: string; groupSourceIds: string[] | null;
  masterDb: number; mute: boolean; limiterEnabled: boolean; limiterCeilingDb: number; limiterReleaseMs: number;
  compressor: { enabled: boolean; thresholdDb: number; ratio: number; attackMs: number; releaseMs: number; makeupDb: number };
}
interface MixerState { version: 1; buses: BusState[]; routes: MatrixRoute[]; txMasters: Record<string, number>; localDirect: Record<string, DirectRoute> }
export interface MixerTxLevels { restoreTxMasterLevels(levels: Record<string, number>): void; txMasterLevels(): Record<string, number> }
const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 256 && !/[\x00-\x1f\x7f]/.test(v);
const range = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const record = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const route = (v: unknown): v is DirectRoute => record(v) && Number.isInteger(v.output) && range(v.output, 0, 63) && range(v.gainDb, -90, 12) && typeof v.mute === "boolean" && ["PRE", "POST"].includes(v.tap);
function valid(s: MixerState): boolean {
  if (!record(s) || s.version !== 1 || !Array.isArray(s.buses) || s.buses.length > 32 || !Array.isArray(s.routes) || s.routes.length > 2048 || !record(s.txMasters) || Object.keys(s.txMasters).length > 24 || !record(s.localDirect) || Object.keys(s.localDirect).length > 8) return false;
  const seen = new Set<string>();
  for (const b of s.buses) {
    if (!record(b) || !id(b.id) || b.id.startsWith("selector-") || seen.has(b.id) || typeof b.label !== "string" || b.label.length > 80
      || !range(b.masterDb, -90, 12) || typeof b.mute !== "boolean" || typeof b.limiterEnabled !== "boolean" || !range(b.limiterCeilingDb, -24, 0) || !range(b.limiterReleaseMs, 10, 2000)
      || b.guildId !== undefined && !/^\d{1,20}$/.test(b.guildId) || b.voiceChannelId !== undefined && !/^\d{1,20}$/.test(b.voiceChannelId)
      || b.groupSourceIds !== null && (!Array.isArray(b.groupSourceIds) || b.groupSourceIds.length > 32 || !b.groupSourceIds.every(id) || new Set(b.groupSourceIds).size !== b.groupSourceIds.length)) return false;
    const c = b.compressor;
    if (!record(c) || typeof c.enabled !== "boolean" || !range(c.thresholdDb, -60, 0) || !range(c.ratio, 1, 20) || !range(c.attackMs, .1, 200) || !range(c.releaseMs, 10, 2000) || !range(c.makeupDb, -12, 24)) return false;
    seen.add(b.id);
  }
  const ordinary = new Set(s.buses.filter(b => b.groupSourceIds === null).map(b => b.id));
  if (s.buses.some(b => b.groupSourceIds?.some(source => !ordinary.has(source)))) return false;
  const routes = new Set<string>();
  for (const r of s.routes) { if (!route(r) || !id(r.id) || !seen.has(r.sourceId) || routes.has(r.id)) return false; routes.add(r.id); }
  return Object.entries(s.txMasters).every(([key, db]) => /^[A-Za-z0-9_-]{1,32}$/.test(key) && range(db, -90, 12))
    && Object.entries(s.localDirect).every(([key, value]) => /^local-input:[1-8]$/.test(key) && route(value));
}

/** No disk access in audio callbacks. Snapshots and coalesced writes run on control/timer paths. */
export class MixerStateStore {
  readonly path: string;
  readonly #queue: PrivateFileSaveQueue;
  readonly #warn: (message: string) => void;
  readonly #recovery: { rename: typeof renameSync; protect: typeof protectPrivateFileSync; now: () => Date };
  #blocked = false;
  #buses = new Map<string, BusState>(); #routes = new Map<string, MatrixRoute>();
  #localDirect: Record<string, DirectRoute> = {}; #txMasters: Record<string, number> = {};
  #engine?: AudioEngine; #tx?: MixerTxLevels; #timer?: NodeJS.Timeout; #unsubscribe?: () => void;
  constructor(root: string, warn: (message: string) => void = () => {}, write = writePrivateFile,
    recovery = { rename: renameSync, protect: protectPrivateFileSync, now: () => new Date() }) {
    this.path = join(root, "mixer-state.json"); this.#warn = warn; this.#recovery = recovery;
    this.#queue = new PrivateFileSaveQueue(this.path, warn, "前回のミックス状態を保存できませんでした。保存先の権限を確認してください。", write);
  }
  restore(engine: AudioEngine, tx?: MixerTxLevels): void {
    this.#engine = engine; this.#tx = tx;
    if (existsSync(this.path)) {
      try {
        if (statSync(this.path).size > 1_048_576) throw Error();
        const text = readFileSync(this.path, "utf8"); if (Buffer.byteLength(text) > 1_048_576) throw Error();
        const data = JSON.parse(text) as MixerState;
        if (!valid(data)) throw Error();
        if (data.buses.some(b => engine.channels.has(b.id) || engine.buses.get(b.id)?.selector || engine.buses.has(b.id) && (engine.buses.get(b.id)!.groupSourceIds !== null) !== (b.groupSourceIds !== null))
          || data.buses.some(b => { const live = engine.buses.get(b.id); return live && (live.linkedDiscordGuildId !== b.guildId || live.linkedDiscordVoiceChannelId !== b.voiceChannelId); })
          || data.routes.some(r => r.output >= engine.outputChannelCount || engine.matrixRoutes.has(r.id))
          || data.buses.filter(b => b.groupSourceIds !== null && !engine.buses.has(b.id)).length + [...engine.buses.values()].filter(b => !b.selector).length > 32) throw Error();
        this.#buses = new Map(data.buses.map(b => [b.id, b])); this.#routes = new Map(data.routes.map(r => [r.id, r]));
        this.#localDirect = data.localDirect; this.#txMasters = data.txMasters;
      } catch { this.invalid(); }
    }
    tx?.restoreTxMasterLevels(this.#txMasters);
    const apply = (source: AudioChannel | VcBus) => this.apply(source);
    this.#unsubscribe = engine.onSourceAdded(apply);
    for (const source of [...engine.buses.values(), ...engine.channels.values()]) apply(source);
    for (const saved of this.#buses.values()) if (saved.groupSourceIds !== null && !engine.buses.has(saved.id)) {
      const group = new VcBus(saved.id, saved.label, engine.blockSize, engine.sampleRate);
      group.groupSourceIds = Object.freeze([...saved.groupSourceIds]); engine.addBus(group);
    }
  }
  private invalid(): void {
    let message = "前回のミックス状態を読み込めなかったため、保存した状態なしで起動しました。";
    try {
      const stamp = this.#recovery.now().toISOString().replace(/:/g, "-");
      let path = `${this.path}.invalid-${stamp}`; while (existsSync(path)) path = `${this.path}.invalid-${stamp}-${randomUUID()}`;
      this.#recovery.protect(this.path); this.#recovery.rename(this.path, path); message += `元のファイルは${basename(path)}に残しています。`;
    } catch { this.#blocked = true; message += "元のファイルの保護または名前の変更に失敗しました。この起動中は上書き保存しません。"; }
    try { this.#warn(message); } catch { /* Warning delivery cannot stop startup. */ }
  }
  private apply(source: AudioChannel | VcBus): void {
    const engine = this.#engine!;
    if (source instanceof VcBus) {
      const saved = this.#buses.get(source.id); if (!saved || source.selector) return;
      if (saved.guildId !== source.linkedDiscordGuildId || saved.voiceChannelId !== source.linkedDiscordVoiceChannelId) {
        this.#warn("前回のミックス状態のBus参照が一致しないため、そのBusには適用しませんでした。"); return;
      }
      source.masterDb = saved.masterDb; source.mute = saved.mute; source.compressorEnabled = saved.compressor.enabled;
      const { enabled, ...parameters } = saved.compressor;
      Object.assign(source.compressor, parameters); source.limiter.enabled = saved.limiterEnabled;
      source.limiter.ceilingDb = saved.limiterCeilingDb; source.limiter.releaseMs = saved.limiterReleaseMs;
      if (saved.groupSourceIds !== null) source.groupSourceIds = Object.freeze([...saved.groupSourceIds]);
      for (const r of this.#routes.values()) if (r.sourceId === source.id && !engine.matrixRoutes.has(r.id)) engine.addMatrixRoute({ ...r });
    } else if (this.#localDirect[source.id]) source.directOutput = { ...this.#localDirect[source.id] };
  }
  attach(control: ControlPlane): () => void {
    const types = new Set(["SET_BUS_MASTER", "SET_BUS_MUTE", "SET_BUS_COMPRESSOR", "SET_BUS_COMPRESSOR_PRESET", "SET_LIMITER", "SET_BUS_OUTPUT", "CLEAR_BUS_OUTPUT", "SET_BUS_BINDING", "CREATE_VC_BUS", "REMOVE_VC_BUS", "SET_GROUP_BUS_SOURCES", "SET_TX_MASTER", "SET_DIRECT_OUTPUT", "CLEAR_DIRECT_OUTPUT", "RECALL_SCENE"]);
    return control.onCommand(command => {
      if (!types.has(command.type)) return;
      if (command.type === "REMOVE_VC_BUS") { this.#buses.delete(command.busId); for (const [id, r] of this.#routes) if (r.sourceId === command.busId) this.#routes.delete(id); }
      this.capture(); // Copies bounded settings only, never writes a file here.
      if (!this.#timer) { this.#timer = setTimeout(() => { this.#timer = undefined; void this.save(); }, 1000); this.#timer.unref(); }
    });
  }
  private capture(): void {
    const engine = this.#engine; if (!engine) return;
    for (const b of engine.buses.values()) if (!b.selector) {
      const c = b.compressor;
      this.#buses.set(b.id, { id: b.id, label: b.label, guildId: b.linkedDiscordGuildId, voiceChannelId: b.linkedDiscordVoiceChannelId,
        groupSourceIds: b.groupSourceIds === null ? null : [...b.groupSourceIds], masterDb: b.masterDb, mute: b.mute,
        limiterEnabled: b.limiter.enabled, limiterCeilingDb: b.limiter.ceilingDb, limiterReleaseMs: b.limiter.releaseMs,
        compressor: { enabled: b.compressorEnabled, thresholdDb: c.thresholdDb, ratio: c.ratio, attackMs: c.attackMs, releaseMs: c.releaseMs, makeupDb: c.makeupDb } });
      for (const [id, r] of this.#routes) if (r.sourceId === b.id) this.#routes.delete(id);
      for (const r of engine.matrixRoutes.values()) if (r.sourceId === b.id) this.#routes.set(r.id, { ...r });
    }
    for (const ch of engine.channels.values()) if (/^local-input:[1-8]$/.test(ch.id)) {
      if (ch.directOutput) this.#localDirect[ch.id] = { ...ch.directOutput }; else delete this.#localDirect[ch.id];
    }
    this.#txMasters = this.#tx?.txMasterLevels() ?? this.#txMasters;
  }
  async save(): Promise<void> {
    if (this.#blocked) return;
    this.capture();
    const data: MixerState = { version: 1, buses: [...this.#buses.values()], routes: [...this.#routes.values()], txMasters: this.#txMasters, localDirect: this.#localDirect };
    if (!valid(data)) { this.#warn("ミックス状態の保存内容を検証できませんでした。現在の音声は継続します。"); return; }
    await this.#queue.save(JSON.stringify(data, null, 2) + "\n");
  }
  async close(): Promise<void> {
    clearTimeout(this.#timer); this.#timer = undefined; this.#unsubscribe?.(); await this.save(); await this.#queue.flush();
  }
}
