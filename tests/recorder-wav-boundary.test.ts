import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, type WriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { AudioEngine } from "../services/router-core-sim/src/audio-engine.ts";
import { ControlPlane } from "../services/router-core-sim/src/control-plane.ts";
import { RecorderManager } from "../services/router-core-sim/src/recorder.ts";

const wavDataLimit = 0xffff_ff00;
const testOptions = { timeout: 5_000 };

async function until(predicate: () => boolean, message: string): Promise<void> {
  const deadline = performance.now() + 2_000;
  while (!predicate()) {
    assert.ok(performance.now() < deadline, message);
    await delay(1);
  }
}

async function session(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "parabus-pb01-"));
  const engine = AudioEngine.createDemo(1);
  const recorder = new RecorderManager(engine, folder);
  const releasePending: Array<() => void> = [];
  t.after(async () => {
    releasePending.forEach((release) => release());
    await recorder.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const options = {
    matrixOutput: 0,
    includeUsers: false,
    includeBuses: false,
    selection: { outputs: [0, 1], busIds: [], channelIds: [] },
  };
  recorder.start(options);
  engine.outputs[0].fill(0.25);
  engine.outputs[1].fill(-0.25);
  const writers = recorder.tracks.map((track) => track.writer);
  // Wait for the real header write before intercepting the first PCM write.
  await Promise.all(writers.map(({ stream }) => new Promise<void>((resolve, reject) => {
    stream.write(Buffer.alloc(0), (error) => error ? reject(error) : resolve());
  })));
  const blockBytes = engine.blockSize * 4;
  const fullBytes = Math.floor(wavDataLimit / blockBytes) * blockBytes;

  function holdWrite(stream: WriteStream) {
    const write = stream._write.bind(stream);
    let held: ((error?: Error) => void) | undefined;
    let intercepted = false;
    const release = (error?: Error) => {
      const complete = held;
      held = undefined;
      complete?.(error);
    };
    releasePending.push(release);
    t.mock.method(stream, "_write", (chunk: Buffer, encoding: BufferEncoding, callback: (error?: Error | null) => void) => {
      if (intercepted) return write(chunk, encoding, callback);
      intercepted = true;
      held = (error) => {
        if (error) callback(error);
        else write(chunk, encoding, callback);
      };
    });
    return { release, entered: () => intercepted };
  }

  return { engine, recorder, options, writers, blockBytes, fullBytes, holdWrite };
}

function assertWav(path: string, logicalBytes: number, physicalBytes: number): Buffer {
  const wav = readFileSync(path);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(4), logicalBytes + 36);
  assert.equal(wav.readUInt32LE(40), logicalBytes);
  assert.equal(wav.length, 44 + physicalBytes, "only synthetic blocks were written");
  return wav.subarray(44);
}

test("PB-01 rejects a block past the WAV limit while both tracks are writing", testOptions, async (t) => {
  const { recorder, writers, blockBytes, fullBytes, holdWrite } = await session(t);
  writers.forEach((writer) => { writer.dataBytes = fullBytes - blockBytes; });
  const gates = writers.map(({ stream }) => holdWrite(stream));
  recorder.captureBlock();
  await until(() => gates.every((gate) => gate.entered()), "both WAV writes must be in flight");
  assert.equal(recorder.snapshot().queuedBlocks, 0);
  assert.deepEqual(recorder.snapshot().tracks.map((track) => track.dataBytes), [fullBytes - blockBytes, fullBytes - blockBytes]);

  recorder.captureBlock();
  const decision = recorder.snapshot();
  gates.forEach((gate) => gate.release());
  if (decision.state === "RECORDING") recorder.stop();
  await recorder.waitForIdle();

  const committed = recorder.snapshot().tracks.map((track) => track.dataBytes);
  const headers = writers.map(({ path }) => {
    const wav = readFileSync(path);
    return { riff: wav.readUInt32LE(4), data: wav.readUInt32LE(40), physicalBytes: wav.length };
  });
  assert.equal(decision.state, "FAULT", JSON.stringify({
    admittedQueuedBlocks: decision.queuedBlocks,
    blockBytes, wavDataLimit, fullBytes, committed, headers,
  }));
  assert.equal(decision.queuedBlocks, 0);
  assert.equal(decision.droppedBlocks, 0);
  assert.deepEqual(committed, [fullBytes, fullBytes]);
  for (const { path } of writers) assertWav(path, fullBytes, blockBytes);
});

test("PB-01 accepts exactly the remaining two blocks with unequal track completion times", testOptions, async (t) => {
  const { recorder, writers, blockBytes, fullBytes, holdWrite } = await session(t);
  writers.forEach((writer) => { writer.dataBytes = fullBytes - 2 * blockBytes; });
  const gate = holdWrite(writers[1].stream);
  recorder.captureBlock();
  await until(() => gate.entered() && writers[0].dataBytes === fullBytes - blockBytes, "fast track must finish first");
  assert.equal(writers[1].dataBytes, fullBytes - 2 * blockBytes);
  recorder.captureBlock();
  assert.equal(recorder.snapshot().queuedBlocks, 1);
  recorder.stop();
  assert.equal(recorder.state, "STOPPING");
  gate.release();
  await recorder.waitForIdle();
  assert.equal(recorder.state, "IDLE");
  for (const { path } of writers) assertWav(path, fullBytes, 2 * blockBytes);
});

test("PB-01 emergency mute frees queued capacity while an in-flight write completes", testOptions, async (t) => {
  const { engine, recorder, writers, blockBytes, fullBytes, holdWrite } = await session(t);
  const control = new ControlPlane(engine, undefined, undefined, undefined, recorder);
  writers.forEach((writer) => { writer.dataBytes = fullBytes - 2 * blockBytes; });
  const gates = writers.map(({ stream }) => holdWrite(stream));
  recorder.captureBlock();
  await until(() => gates.every((gate) => gate.entered()), "both pre-mute writes must be in flight");
  recorder.captureBlock();
  assert.equal(recorder.snapshot().queuedBlocks, 1);
  assert.equal(control.execute({ type: "EMERGENCY_MUTE", active: true }).ok, true);
  assert.equal(recorder.snapshot().queuedBlocks, 0);
  recorder.captureBlock();
  recorder.stop();
  gates.forEach((gate) => gate.release());
  await recorder.waitForIdle();
  assert.equal(recorder.state, "IDLE");
  for (const [index, { path }] of writers.entries()) {
    const pcm = assertWav(path, fullBytes, 2 * blockBytes);
    const sample = index === 0 ? 0.25 : -0.25;
    for (let offset = 0; offset < blockBytes; offset += 4) {
      assert.equal(pcm.readFloatLE(offset), sample);
      assert.equal(pcm.readFloatLE(blockBytes + offset), 0);
    }
  }
});

test("PB-01 a write error does not commit failed bytes and restart gets fresh counters", testOptions, async (t) => {
  const { recorder, options, writers, blockBytes, fullBytes, holdWrite } = await session(t);
  writers.forEach((writer) => { writer.dataBytes = fullBytes - 2 * blockBytes; });
  const gates = writers.map(({ stream }) => holdWrite(stream));
  recorder.captureBlock();
  await until(() => gates.every((gate) => gate.entered()), "both writes must be in flight before the error");
  recorder.captureBlock();
  assert.equal(recorder.snapshot().queuedBlocks, 1);
  gates[0].release(new Error("injected synthetic disk write failure"));
  await until(() => recorder.state === "FAULT", "write failure must fault the session");
  assert.throws(() => recorder.start(options), { code: "LOCKED" });
  assert.equal(writers[0].dataBytes, fullBytes - 2 * blockBytes);
  assert.equal(writers[1].dataBytes, fullBytes - 2 * blockBytes);
  gates[1].release();
  await recorder.waitForIdle();
  assert.equal(recorder.state, "FAULT");
  assert.equal(recorder.snapshot().queuedBlocks, 0);
  assert.equal(writers[0].dataBytes, fullBytes - 2 * blockBytes);
  assertWav(writers[1].path, fullBytes, 2 * blockBytes);

  recorder.start(options);
  assert.deepEqual(recorder.snapshot().tracks.map((track) => track.dataBytes), [0, 0]);
  recorder.captureBlock();
  recorder.stop();
  await recorder.waitForIdle();
  assert.equal(recorder.state, "IDLE");
  for (const { writer } of recorder.tracks) assertWav(writer.path, blockBytes, blockBytes);
});
