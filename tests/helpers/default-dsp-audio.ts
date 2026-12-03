import { createHash } from "node:crypto";
import { AudioChannel, AudioEngine, VcBus } from "../../services/router-core-sim/src/audio-engine.ts";
import { OutputSelector } from "../../services/router-core-sim/src/output-selector.ts";
export function defaultDspFingerprint(kind: "participant" | "vc" | "group" | "selector"): string {
  const engine = new AudioEngine(48000, 48, 2); let sample = 0;
  const input = new AudioChannel("input", "Synthetic", "TestTone", { fill(target) { for (let n = 0; n < target.length; n++) target[n] = ((sample++ % 19) - 9) / 12; return true; } }, 48, 48000);
  if (kind === "participant") input.directOutput = { output: 0, tap: "POST", gainDb: 0, mute: false };
  else {
    input.hpfEnabled = input.compressorEnabled = false; input.vcSends.set("vc", { gainDb: 0, mute: false });
    const bus = new VcBus("vc", "Synthetic VC", 48); engine.addBus(bus);
    let sourceId = "vc";
    if (kind === "group" || kind === "selector") {
      const downstream = new VcBus(kind, "Synthetic downstream", 48); downstream.compressorEnabled = false;
      if (kind === "group") downstream.groupSourceIds = ["vc"];
      else downstream.selector = new OutputSelector("SWITCH", 0, ["vc"], ["vc"]);
      engine.addBus(downstream); sourceId = kind;
    }
    engine.addMatrixRoute({ id: "output", sourceId, output: 0, gainDb: 0, mute: false, tap: "POST" });
  }
  engine.addChannel(input); const hash = createHash("sha256");
  for (let block = 0; block < 30; block++) { engine.processBlock(); hash.update(new Uint8Array(engine.outputs[0].buffer)); }
  return hash.digest("hex");
}
