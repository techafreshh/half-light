import test from 'node:test';
import assert from 'node:assert/strict';
import AudioEngine, {
  DAY_RETURN_PITCH,
  SFX_NAMES,
  SIM_EVENT_SFX,
  createAudioEngine,
  renderSfxClip,
  reverseLoopData,
  renderSynthLoop,
  type AudioBufferLike,
  type AudioBufferSourceLike,
  type AudioContextLike,
  type AudioNodeLike,
  type AudioParamLike,
  type GainNodeLike,
} from '../src/audio/AudioEngine.ts';
import { getEmbeddedStems, hasEmbeddedStems } from '../src/audio/stems.ts';
import {
  SAVE_KEYS,
  SaveStore,
  createMemoryStorage,
} from '../src/storage/SaveStore.ts';

class FakeParam implements AudioParamLike {
  value: number;
  readonly events: Array<{ kind: string; value: number; time: number }> = [];

  constructor(value = 0) {
    this.value = value;
  }

  setValueAtTime(value: number, time: number): AudioParamLike {
    this.value = value;
    this.events.push({ kind: 'set', value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): AudioParamLike {
    this.value = value;
    this.events.push({ kind: 'ramp', value, time });
    return this;
  }

  cancelScheduledValues(time: number): AudioParamLike {
    this.events.push({ kind: 'cancel', value: 0, time });
    return this;
  }
}

class FakeNode implements AudioNodeLike {
  readonly connections: AudioNodeLike[] = [];

  connect(destination: AudioNodeLike): AudioNodeLike {
    this.connections.push(destination);
    return destination;
  }

  disconnect(): void {
    this.connections.length = 0;
  }
}

class FakeGain extends FakeNode implements GainNodeLike {
  readonly gain = new FakeParam(1);
}

class FakeBuffer implements AudioBufferLike {
  readonly sampleRate: number;
  readonly data: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.sampleRate = sampleRate;
    this.data = Array.from(
      { length: Math.max(1, numberOfChannels) },
      () => new Float32Array(length),
    );
  }

  get length(): number {
    return this.data[0]?.length ?? 0;
  }

  get numberOfChannels(): number {
    return this.data.length;
  }

  get duration(): number {
    return this.length / this.sampleRate;
  }

  getChannelData(channel: number): Float32Array {
    const data = this.data[channel];
    if (!data) throw new RangeError(`No channel ${channel}`);
    return data;
  }
}

class FakeSource extends FakeNode implements AudioBufferSourceLike {
  buffer: AudioBufferLike | null = null;
  readonly playbackRate = new FakeParam(1);
  loop = false;
  started = false;
  startArgs: [number?, number?] | null = null;
  stoppedAt: number | null = null;

  start(when?: number, offset?: number): void {
    this.started = true;
    this.startArgs = [when, offset];
  }

  stop(when?: number): void {
    this.stoppedAt = when ?? 0;
  }
}

class FakeContext implements AudioContextLike {
  currentTime = 0;
  state = 'suspended';
  readonly sampleRate: number;
  readonly destination = new FakeNode();
  readonly buffers: FakeBuffer[] = [];
  readonly sources: FakeSource[] = [];
  readonly gains: FakeGain[] = [];

  constructor(sampleRate = 8000) {
    this.sampleRate = sampleRate;
  }

  createBuffer(
    numberOfChannels: number,
    length: number,
    sampleRate: number,
  ): AudioBufferLike {
    const buffer = new FakeBuffer(numberOfChannels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  createBufferSource(): AudioBufferSourceLike {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }

  createGain(): GainNodeLike {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}

function createEngine(sampleRate = 8000): {
  engine: AudioEngine;
  context: FakeContext;
} {
  const context = new FakeContext(sampleRate);
  return {
    engine: new AudioEngine({ context }),
    context,
  };
}

test('Night buffer is the sample-exact reverse of the Day buffer', () => {
  const { engine } = createEngine();
  const day = engine.dayBuffer;
  const night = engine.nightBuffer;
  assert.ok(day);
  assert.ok(night);
  assert.equal(day.numberOfChannels, night.numberOfChannels);
  assert.equal(day.length, night.length);

  for (let channel = 0; channel < day.numberOfChannels; channel += 1) {
    const dayData: Float32Array = day.getChannelData(channel);
    const nightData: Float32Array = night.getChannelData(channel);
    for (let index = 0; index < 1000; index += 1) {
      assert.equal(
        nightData[index],
        dayData[dayData.length - 1 - index],
        `channel ${channel} sample ${index}`,
      );
    }
  }

  assert.deepEqual(
    engine.nightSamples,
    Array.from(engine.dayLoopData.channels[0]!.slice(-1000)).reverse(),
  );
});

test('pure loop reversal preserves every sample in reverse order', () => {
  const loop = renderSynthLoop(8000, { beats: 4 });
  const reversed = reverseLoopData(loop);
  assert.equal(reversed.length, loop.length);
  for (let channel = 0; channel < loop.channels.length; channel += 1) {
    const source = loop.channels[channel];
    const target = reversed.channels[channel];
    for (let index = 0; index < source.length; index += 1) {
      assert.equal(target[index], source[source.length - 1 - index]);
    }
  }
});

test('swap SFX starts on the audio clock within 50ms and never fetches', () => {
  const { engine, context } = createEngine();
  engine.unlock();
  engine.start();
  context.currentTime = 12.5;

  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (() => {
    fetchCalls += 1;
    return Promise.reject(new Error('audio must not fetch'));
  }) as typeof fetch;

  try {
    const trigger = engine.play('swap');
    assert.ok(trigger);
    assert.ok(trigger.latencyMs <= 50);
    assert.equal(trigger.requestedAt, 12.5);
    assert.equal(trigger.startedAt, 12.5);

    const swapBuffer = engine.getSfxBuffer('swap');
    assert.ok(swapBuffer);
    const source = context.sources.find(
      (candidate) => candidate.buffer === swapBuffer && candidate.started,
    );
    assert.ok(source, 'swap buffer source was started');
    assert.equal(source.startArgs?.[0], 12.5);
    assert.equal(fetchCalls, 0);

    engine.handleSimEvent('SwappedNight');
    assert.equal(engine.mode, 'night');
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Night plays the reversed buffer and Day return pitch-slips to unity', () => {
  const { engine, context } = createEngine();
  engine.unlock();
  engine.start();
  const daySource = engine.currentLoopSource;
  const nightBuffer = engine.nightBuffer;
  assert.ok(daySource);
  assert.equal(daySource.buffer, engine.dayBuffer);

  context.currentTime = 1;
  engine.setMode('night', { playSfx: false });
  const nightSource = engine.currentLoopSource;
  assert.ok(nightSource);
  assert.equal(nightSource.buffer, nightBuffer);
  assert.equal((daySource as FakeSource).stoppedAt, 1);
  assert.equal(engine.nightBuffer, nightBuffer, 'reversed buffer is not rebuilt');

  context.currentTime = 2;
  engine.setMode('day', { playSfx: false });
  const returned = engine.currentLoopSource;
  assert.ok(returned);
  assert.equal(returned.buffer, engine.dayBuffer);
  const rateEvents = (returned.playbackRate as FakeParam).events;
  assert.equal(rateEvents[0]?.kind, 'set');
  assert.equal(rateEvents[0]?.value, DAY_RETURN_PITCH);
  assert.equal(rateEvents.at(-1)?.kind, 'ramp');
  assert.equal(rateEvents.at(-1)?.value, 1);
});

test('mute and volume persist and no source starts before a gesture', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);
  const first = new AudioEngine({ context: new FakeContext(), storage: store });
  first.setMuted(true);
  first.setVolume(0.35);

  const saved = JSON.parse(storage.getItem(SAVE_KEYS.settings) ?? '{}') as {
    muted?: boolean;
    volume?: number;
  };
  assert.equal(saved.muted, true);
  assert.equal(saved.volume, 0.35);

  const secondContext = new FakeContext();
  const second = new AudioEngine({
    context: secondContext,
    storage: new SaveStore(storage),
  });
  assert.equal(second.muted, true);
  assert.equal(second.volume, 0.35);
  assert.equal(secondContext.sources.length, 0);

  second.unlock();
  second.start();
  assert.equal(second.loopStarted, false);
  assert.equal(second.sourceStarts, 0);
  assert.equal(secondContext.sources.length, 0);

  second.setMuted(false);
  assert.equal(second.loopStarted, true);
  assert.ok(second.sourceStarts > 0);

  const thirdContext = new FakeContext();
  const third = new AudioEngine({ context: thirdContext });
  third.start();
  assert.equal(thirdContext.sources.length, 0, 'start alone cannot unlock autoplay');
  third.unlock();
  assert.equal(third.loopStarted, true);
});

test('an explicit-undefined settings override keeps the stored audio settings', () => {
  const storage = createMemoryStorage();
  new SaveStore(storage).saveSettings({ muted: true, volume: 0.5 });

  const engine = new AudioEngine({
    context: new FakeContext(),
    storage: new SaveStore(storage),
    settings: { volume: undefined },
  });
  assert.equal(engine.volume, 0.5);
  assert.equal(engine.muted, true);
  assert.equal(typeof engine.muted, 'boolean');
});

test('unlock alone starts the loop and the debug surface exposes reversed samples', () => {
  const { engine } = createEngine();
  engine.unlock();
  assert.equal(engine.loopStarted, true, 'unlock marks audio as wanted');
  assert.equal(engine.currentLoopSource?.buffer, engine.dayBuffer);

  const state = engine.debugState();
  assert.equal(state.daySamples.length, 1000);
  assert.equal(state.nightSamples.length, 1000);
  const day = engine.dayLoopData.channels[0]!;
  for (let index = 0; index < 1000; index += 1) {
    assert.equal(state.daySamples[index], day[index]);
    assert.equal(
      state.nightSamples[index],
      day[day.length - 1 - index],
      `debug sample ${index}`,
    );
  }
});

test('every synth SFX exists and sim events route to the right clip', () => {
  const { engine } = createEngine();
  engine.unlock();
  engine.start();

  assert.deepEqual([...SFX_NAMES], [
    'jump',
    'land',
    'swap',
    'death',
    'spark',
    'door',
    'checkpoint',
    'goal',
  ]);
  for (const name of SFX_NAMES) {
    assert.ok(engine.getSfxBuffer(name), `${name} buffer exists`);
    assert.ok(renderSfxClip(name, 8000).length > 0, `${name} renders samples`);
  }

  for (const [event, name] of Object.entries(SIM_EVENT_SFX)) {
    engine.handleSimEvent(event);
    assert.equal(engine.lastSfx[name]?.name, name, `${event} -> ${name}`);
  }

  engine.handleSimEvent('SwappedNight');
  assert.equal(engine.mode, 'night');
  const swap = engine.lastSfx.swap;
  assert.ok(swap);
  assert.ok(swap.latencyMs <= 50);
  assert.equal(engine.debugState().lastSwapLatencyMs, swap.latencyMs);
});

test('the embedded stem layer is an empty, importable stub', () => {
  assert.equal(hasEmbeddedStems(), false);
  assert.deepEqual(getEmbeddedStems(), []);
  assert.equal(createAudioEngine({ context: new FakeContext() }).mode, 'day');
});
