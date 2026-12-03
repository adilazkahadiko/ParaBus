import assert from "node:assert/strict";
import { mock } from "node:test";
import { AudioChannel, SineSource } from "../../services/router-core-sim/src/audio-engine.ts";
import { ControlPlane } from "../../services/router-core-sim/src/control-plane.ts";
/** Screenshot-only synthetic sessions. No Discord Adapter, Bot or physical device. */
class DemoControlPlane extends ControlPlane {
  constructor(...args: ConstructorParameters<typeof ControlPlane>) {
    super(...args); assert.ok(this.userSessions); assert.ok(this.engine.buses.has("interview"));
    for (let n = 1; n <= 8; n++) {
      const id = String(910000000000000000n + BigInt(n));
      const channel = new AudioChannel(`demo-participant:${n}`, `Demo ${String(n).padStart(2, "0")}`, "DiscordUser", new SineSource(220 + n * 27, -8), this.engine.blockSize, this.engine.sampleRate);
      channel.vcSends.set("interview", { gainDb: -12, mute: false });
      this.userSessions.join(channel, id, "920000000000000001", channel.label); this.engine.addChannel(channel);
      const session = this.userSessions.sessions.get(id)!;
      this.execute({ type: "SET_PARTICIPANT_APPROVAL", channelId: channel.id, discordUserId: id, approved: true, expectedSessionGeneration: session.sessionGeneration, expectedApprovalRevision: session.approvalRevision });
    }
    const group = this.execute({ type: "CREATE_VC_BUS", name: "Demo Group", groupSourceIds: ["interview"] }); assert.equal(group.ok, true);
    const selector = this.execute({ type: "CREATE_OUTPUT_SELECTOR", name: "Director Demo", output: 60, outputMode: "MONO", mode: "SWITCH", fadeMs: 300, sourceBusIds: ["interview"] }); assert.equal(selector.ok, true);
    this.execute({ type: "SELECT_OUTPUT_SELECTOR", selectorId: (selector.data as { selectorId: string }).selectorId, busId: "interview", operation: "SWITCH" });
  }
}
mock.module("../../services/router-core-sim/src/control-plane.ts", { namedExports: { ControlPlane: DemoControlPlane } });
await import("./server-without-rust.ts");
