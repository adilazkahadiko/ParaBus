import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AudioChannel, AudioEngine, SineSource, VcBus } from "../services/router-core-sim/src/audio-engine.ts";
import { ControlPlane } from "../services/router-core-sim/src/control-plane.ts";
import { MixerStateStore } from "../services/router-core-sim/src/mixer-state-store.ts";
import { DiscordIngestServer } from "../services/router-core-sim/src/discord-ingest.ts";
const recovery = { now: () => new Date("2026-12-04T00:00:00Z"), protect() {}, rename: renameSync };
function fixture(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), "parabus-mixer-state-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const engine = new AudioEngine(), control = new ControlPlane(engine), warnings: string[] = [];
  const store = new MixerStateStore(root, m => warnings.push(m), undefined, recovery); store.restore(engine); store.attach(control);
  t.after(() => store.close());
  return { root, engine, control, warnings, store };
}
test("mixer restores late stable VC identity, groups, DSP and routes without selector/state/safety/recording data", async t => {
  const f = fixture(t), a = new VcBus("discord-vc:11:22", "Team", 480);
  a.linkedDiscordGuildId = "11"; a.linkedDiscordVoiceChannelId = "22"; f.engine.addBus(a);
  const run = (command: any) => assert.equal(f.control.execute(command).ok, true);
  run({ type: "SET_BUS_MASTER", busId: a.id, db: -7 }); run({ type: "SET_BUS_MUTE", busId: a.id, mute: true });
  run({ type: "SET_BUS_COMPRESSOR", busId: a.id, enabled: false, thresholdDb: -30, ratio: 4 });
  run({ type: "SET_LIMITER", busId: a.id, enabled: false }); run({ type: "SET_BUS_OUTPUT", busId: a.id, output: 3, mode: "DUAL_MONO" });
  const created = f.control.execute({ type: "CREATE_VC_BUS", name: "Group", groupSourceIds: [a.id] });
  const groupId = (created.data as any).busId; run({ type: "SET_BUS_MASTER", busId: groupId, db: -9 });
  run({ type: "CREATE_OUTPUT_SELECTOR", name: "Director", sourceBusIds: [a.id], mode: "SWITCH", outputMode: "MONO", output: 8 });
  f.control.state = "ON_AIR"; f.engine.emergencyMuted = true; await f.store.save();
  const data = JSON.parse(readFileSync(f.store.path, "utf8"));
  assert.equal(data.buses.length, 2); assert.equal(data.routes.length, 2);
  for (const key of ["state", "emergencyMuted", "recorder", "selectors", "fault"]) assert.equal(Object.hasOwn(data, key), false);
  const engine = new AudioEngine(), control = new ControlPlane(engine), restored = new MixerStateStore(f.root, undefined, undefined, recovery);
  restored.restore(engine); restored.attach(control); t.after(() => restored.close());
  assert.equal(control.state, "SETUP"); assert.equal(engine.emergencyMuted, false);
  assert.equal(engine.buses.has(a.id), false, "ordinary VC waits for Bot metadata instead of phantom creation");
  assert.deepEqual(engine.buses.get(groupId)?.groupSourceIds, [a.id]); assert.equal(engine.buses.get(groupId)?.masterDb, -9);
  const late = new VcBus(a.id, "Team", 480); late.linkedDiscordGuildId = "11"; late.linkedDiscordVoiceChannelId = "22"; engine.addBus(late);
  assert.equal(late.masterDb, -7); assert.equal(late.mute, true); assert.equal(late.compressorEnabled, false);
  assert.equal(late.compressor.thresholdDb, -30); assert.equal(late.compressor.ratio, 4); assert.equal(late.limiter.enabled, false);
  assert.deepEqual([...engine.matrixRoutes.values()].map(r => r.output), [3, 4]);
  const scene = control.execute({ type: "SAVE_SCENE", name: "Saved" });
  control.execute({ type: "SET_BUS_MASTER", busId: late.id, db: -2 });
  control.execute({ type: "RECALL_SCENE", sceneId: (scene.data as any).id, confirmed: true }); assert.equal(late.masterDb, -7);
  control.execute({ type: "REMOVE_VC_BUS", busId: groupId, confirmed: true }); await restored.save();
  assert.equal(JSON.parse(readFileSync(restored.path, "utf8")).buses.some((b: any) => b.id === groupId), false);
});
test("local Direct Out waits for input creation; Discord Direct Out stays in the existing user profile store", async t => {
  const f = fixture(t), ch = new AudioChannel("local-input:1", "Input", "LocalMonoInput", new SineSource(440), 480, 48000); f.engine.addChannel(ch);
  f.control.execute({ type: "SET_DIRECT_OUTPUT", channelId: ch.id, output: 5, tap: "POST", gainDb: -4, mute: true }); await f.store.save();
  const next = new AudioEngine(), store = new MixerStateStore(f.root); store.restore(next); t.after(() => store.close());
  const late = new AudioChannel(ch.id, "Input", "LocalMonoInput", new SineSource(440), 480, 48000); next.addChannel(late);
  assert.deepEqual(late.directOutput, { output: 5, tap: "POST", gainDb: -4, mute: true });
});
for (const scenario of ["json", "validation", "oversize", "reference conflict"] as const) test("invalid mixer settings never abort startup: " + scenario, async t => {
  const f = fixture(t); f.engine.addBus(new VcBus("a", "Team", 480)); await f.store.save();
  const valid = JSON.parse(readFileSync(f.store.path, "utf8"));
  const bad = scenario === "json" ? "{invalid" : scenario === "validation" ? '{"version":2}' : scenario === "oversize" ? " ".repeat(1048577) : JSON.stringify(valid);
  writeFileSync(f.store.path, bad); const next = new AudioEngine(); if (scenario === "reference conflict") { const b = new VcBus("a", "Group", 480); b.groupSourceIds = []; next.addBus(b); }
  const warnings: string[] = [], store = new MixerStateStore(f.root, m => warnings.push(m), undefined, recovery);
  assert.doesNotThrow(() => store.restore(next)); assert.equal(readdirSync(f.root).filter(p => p.includes(".invalid-")).length, 1);
  assert.match(warnings[0], /保存した状態なしで起動/); await store.close();
});
test("rename failure blocks overwriting corrupt private data", async t => {
  const f = fixture(t); writeFileSync(f.store.path, "broken");
  const store = new MixerStateStore(f.root, () => {}, undefined, { ...recovery, rename() { throw Error(); } }); store.restore(new AudioEngine());
  await store.close(); assert.equal(readFileSync(f.store.path, "utf8"), "broken");
});
test("coalesced writes are asynchronous and a blocked writer never blocks processBlock or controls", async t => {
  const f = fixture(t); let writes = 0, finish!: () => void;
  const store = new MixerStateStore(f.root, () => {}, async () => { writes++; await new Promise<void>(resolve => { finish = resolve; }); }); store.restore(f.engine); store.attach(f.control);
  const bus = new VcBus("a", "Team", 480); f.engine.addBus(bus);
  for (let db = -20; db < 0; db++) f.control.execute({ type: "SET_BUS_MASTER", busId: bus.id, db });
  assert.equal(writes, 0); for (let n = 0; n < 20; n++) f.engine.processBlock(); assert.equal(writes, 0);
  const saving = store.save(); await new Promise(resolve => setImmediate(resolve)); assert.equal(writes, 1);
  f.engine.processBlock(); assert.equal(f.control.execute({ type: "SET_BUS_MUTE", busId: bus.id, mute: true }).ok, true);
  finish(); await saving;
  const close = store.close(); await new Promise(resolve => setImmediate(resolve)); finish(); await close;
});
test("TX master levels can be restored before Bot/stem creation without restoring transmission", async () => {
  const ingest = new DiscordIngestServer(new AudioEngine());
  ingest.restoreTxMasterLevels({ TX01: -12, TX02: -90 });
  assert.deepEqual(ingest.txMasterLevels(), { TX01: -12, TX02: -90 });
  // Invoke the stem constructor with synthetic metadata; no Bot socket or device exists.
  const stem = (ingest as any).txStem({ profileId: "TX01", txSubtype: "CUSTOM", txAudioMode: "MONO" });
  assert.equal(stem.masterDb, -12); assert.equal(stem.gain, 10 ** (-12 / 20)); assert.equal(stem.framesSent, 0);
  assert.equal((ingest as any).txStem({ profileId: "TX02", txAudioMode: "MONO" }).gain, 0); await ingest.close();
});

test("TX master map is persisted in the private mixer file and restored without a connected Bot", async t => {
  const f = fixture(t); let levels: Record<string, number> = {};
  const tx = { restoreTxMasterLevels(saved: Record<string, number>) { levels = { ...saved }; }, txMasterLevels() { return levels; } };
  const store = new MixerStateStore(f.root); store.restore(f.engine, tx); levels = { TX01: -8, TX02: -90 }; await store.save();
  assert.deepEqual(JSON.parse(readFileSync(store.path, "utf8")).txMasters, levels);
  let restored: Record<string, number> = {};
  const next = new MixerStateStore(f.root); next.restore(new AudioEngine(), { restoreTxMasterLevels(saved) { restored = saved; }, txMasterLevels() { return restored; } });
  assert.deepEqual(restored, levels); await store.close(); await next.close();
});
