import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const script = readFileSync(new URL("../services/router-core-sim/public/app.js", import.meta.url), "utf8");
function fn(name: string) { const start = script.indexOf(`function ${name}(`); return script.slice(start, script.indexOf("\n}", start) + 2); }
function el(): any { const nodes = new Map(); return { textContent: "", value: "", disabled: false, dataset: {}, attrs: {}, classes: new Set(),
  setAttribute(key: string, value: string) { this.attrs[key] = value; }, classList: { toggle() {} }, style: { setProperty() {} }, querySelector(key: string) { if (!nodes.has(key)) nodes.set(key, el()); return nodes.get(key); }, remove() {} }; }
test("MIX Bus DSP values/GR and post-master OUT meter update on existing DOM; LIMITER is SETUP-only", () => {
  const refs = Object.fromEntries(["node", "label", "scope", "meter", "fader", "number", "cue", "mute", "comp", "compGr", "limiter", "limiterGr"].map(key => [key, el()]));
  const bus = { id: "bus", label: "Synthetic", masterDb: -6, mute: true, compressorPreset: "STRONG", compressorGainReductionDb: 7.25, limiterEnabled: true, limiterGainReductionDb: 2.75, meter: { peak: 0 }, inputMeter: { peak: .8 } };
  let meter: any; const context: any = { masterRefs: new Map([[bus.id, refs]]), elements: { masterPanel: {} }, activeFaders: new Set(), pendingFaders: new Map(), mixBots: () => [], selectedMixBotProfileId: null, socket: { readyState: 1 }, WebSocket: { OPEN: 1 }, physicalMonitorReady: () => true, updateMeter: (_node: any, _value: any, value: any) => meter = value, syncFader() {} };
  runInNewContext(fn("renderMasters"), context); context.renderMasters({ state: "SETUP", buses: [bus] });
  assert.equal(meter, bus.meter); assert.equal(meter.peak, 0); assert.equal(refs.comp.value, "STRONG");
  assert.equal(refs.compGr.textContent, "COMP GR 7.3 dB"); assert.equal(refs.limiterGr.textContent, "LIMITER GR 2.8 dB"); assert.equal(refs.limiter.disabled, false);
  context.renderMasters({ state: "ON_AIR", buses: [bus] }); assert.equal(refs.limiter.disabled, true); assert.equal(refs.comp.disabled, false);
  bus.compressorPreset = "CUSTOM"; context.renderMasters({ state: "READY", buses: [bus] }); assert.equal(refs.comp.value, "CUSTOM");
  assert.equal(refs.scope.textContent, "VC Bus");
  (bus as any).groupSourceIds = []; context.renderMasters({ state: "READY", buses: [bus] }); assert.equal(refs.scope.textContent, "GROUP");
  (bus as any).selector = {}; context.renderMasters({ state: "READY", buses: [bus] }); assert.equal(refs.scope.textContent, "SELECTOR");
});
test("participant detail summary shows HPF/COMP and GR, including custom values", () => {
  const refs = Object.fromEntries(["node", "number", "name", "scope", "approval", "allow", "cue", "busSendToggle", "busSendFader", "busSendNumber", "inputFill", "inputValue", "hpf", "comp", "compGr", "dspSummary"].map(key => [key, el()]));
  const channel: any = { id: "channel", hpfEnabled: true, hpfCutoffHz: 80, compressorPreset: "MEDIUM", compressorGainReductionDb: 4.5, approvalGateOpen: true, meter: { peak: .5 } };
  const context: any = { socket: { readyState: 1 }, WebSocket: { OPEN: 1 }, selectedChannelId: null, participantSession: () => ({ sessionApproval: "APPROVED" }), participantDisplayName: () => "Synthetic", participantBot: () => null, physicalMonitorReady: () => true, updateMeter() {}, syncFader() {} };
  runInNewContext(fn("renderParticipant"), context); context.renderParticipant(channel, refs, 0, { state: "SETUP" }, null, false);
  assert.equal(refs.dspSummary.textContent, "HPF ON · COMP 中"); assert.equal(refs.hpf.attrs["aria-pressed"], "true"); assert.equal(refs.compGr.textContent, "COMP GR 4.5 dB");
  channel.hpfEnabled = false; channel.compressorPreset = "CUSTOM"; context.renderParticipant(channel, refs, 0, { state: "ON_AIR" }, null, false);
  assert.equal(refs.dspSummary.textContent, "HPF OFF · COMP カスタム"); assert.equal(refs.comp.disabled, false);
  const html = readFileSync(new URL("../services/router-core-sim/public/index.html", import.meta.url), "utf8");
  assert.match(html, /OUT · MASTER後/); assert.match(html, /CUE（PFL）はMASTER前/); assert.match(html, /VC Busの録音はMASTER前/);
});
