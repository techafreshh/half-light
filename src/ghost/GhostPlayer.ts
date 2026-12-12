import {
  AdditiveBlending,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
} from 'three';
import type { Palette } from '../render/Palette.ts';
import { PALETTES } from '../render/Palette.ts';
import type { GameMode } from '../sim/types.ts';
import type { GhostData, SaveStore } from '../storage/SaveStore.ts';
import {
  GHOST_FRAME_STRIDE,
  ghostModeFromValue,
  quantizeGhostCoord,
} from './GhostRecorder.ts';

export interface GhostFrame {
  /** Frame index in the ghost recording. */
  index: number;
  /** Fixed simulation tick this frame represents. */
  tick: number;
  x: number;
  y: number;
  mode: GameMode;
}

export interface GhostPlayerOptions {
  ghost?: GhostData | null;
  enabled?: boolean;
}

export type GhostTickSource =
  | number
  | { tick: number }
  | { tickCount: number }
  | { state: { tick: number } };

function resolveTick(source: GhostTickSource | unknown): number {
  if (typeof source === 'number' && Number.isFinite(source)) {
    return Math.max(0, Math.floor(source));
  }
  if (typeof source === 'object' && source !== null) {
    const record = source as {
      tick?: unknown;
      tickCount?: unknown;
      state?: { tick?: unknown };
    };
    if (typeof record.tick === 'number' && Number.isFinite(record.tick)) {
      return Math.max(0, Math.floor(record.tick));
    }
    if (
      typeof record.tickCount === 'number' &&
      Number.isFinite(record.tickCount)
    ) {
      return Math.max(0, Math.floor(record.tickCount));
    }
    if (
      typeof record.state?.tick === 'number' &&
      Number.isFinite(record.state.tick)
    ) {
      return Math.max(0, Math.floor(record.state.tick));
    }
  }
  return 0;
}

function isSaveStore(value: unknown): value is SaveStore {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SaveStore).loadGhost === 'function'
  );
}

function normalizeMode(value: unknown): GameMode {
  return ghostModeFromValue(value);
}

/**
 * Tick-driven PB replay. The player never reads wall time: seeking to the
 * current simulation tick is the only way it moves, so a paused sim leaves
 * the ghost frozen and an assist run advances in exact sim ticks.
 */
export class GhostPlayer {
  /** Translucent wisp visual; the renderer adds this group to its scene. */
  readonly group = new Group();

  private ghostData: GhostData | null = null;
  private tickValue = 0;
  private ghostEnabled = true;
  private currentModeValue: GameMode = 'day';
  private palette: Palette = PALETTES.day;
  private readonly glowMaterial: MeshBasicMaterial;
  private readonly ringMaterial: MeshBasicMaterial;
  private readonly coreMaterial: MeshBasicMaterial;

  constructor(
    ghostOrOptions: GhostData | GhostPlayerOptions | SaveStore | null = null,
    enabled: boolean | string = true,
  ) {
    this.group.name = 'ghost-wisp';
    this.group.userData.kind = 'ghost';
    this.glowMaterial = new MeshBasicMaterial({
      color: this.palette.wispGlow,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.ringMaterial = new MeshBasicMaterial({
      color: this.palette.accent,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    this.coreMaterial = new MeshBasicMaterial({
      color: this.palette.wispCore,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const glow = new Mesh(new CircleGeometry(0.64, 40), this.glowMaterial);
    const ring = new Mesh(
      new RingGeometry(0.27, 0.35, 40),
      this.ringMaterial,
    );
    const core = new Mesh(new CircleGeometry(0.18, 28), this.coreMaterial);
    glow.position.z = -0.01;
    ring.position.z = 0.01;
    core.position.z = 0.02;
    glow.renderOrder = 1;
    ring.renderOrder = 2;
    core.renderOrder = 3;
    this.group.add(glow, ring, core);

    if (isSaveStore(ghostOrOptions)) {
      this.ghostEnabled = enabled !== false;
      if (typeof enabled === 'string') {
        this.load(ghostOrOptions.loadGhost(enabled));
      }
    } else if (ghostOrOptions && 'frames' in ghostOrOptions) {
      this.ghostEnabled = enabled !== false;
      this.load(ghostOrOptions);
    } else if (
      ghostOrOptions &&
      ('ghost' in ghostOrOptions || 'enabled' in ghostOrOptions)
    ) {
      this.ghostEnabled = ghostOrOptions.enabled !== false && enabled !== false;
      this.load(ghostOrOptions.ghost ?? null);
    } else {
      this.ghostEnabled = enabled !== false;
    }
    this.syncVisual();
  }

  get ghost(): GhostData | null {
    return this.ghostData;
  }

  get data(): GhostData | null {
    return this.ghostData;
  }

  get levelId(): string | null {
    return this.ghostData?.levelId ?? null;
  }

  get timeMs(): number {
    return this.ghostData?.timeMs ?? 0;
  }

  get assist(): boolean {
    return this.ghostData?.assist === true;
  }

  get frames(): number[] {
    return this.ghostData?.frames ?? [];
  }

  get modes(): number[] {
    return this.ghostData?.modes ?? [];
  }

  get hasGhost(): boolean {
    return this.frames.length >= GHOST_FRAME_STRIDE;
  }

  get hasFrames(): boolean {
    return this.hasGhost;
  }

  /** Number of recorded ticks in the ghost. */
  get length(): number {
    return Math.floor(this.frames.length / GHOST_FRAME_STRIDE);
  }

  get frameCount(): number {
    return this.length;
  }

  get durationTicks(): number {
    return this.length;
  }

  /** Current requested simulation tick. */
  get tick(): number {
    return this.tickValue;
  }

  get currentTick(): number {
    return this.tickValue;
  }

  /** Alias probed as "ghost index"; it is the sim tick, never wall time. */
  get index(): number {
    return this.tickValue;
  }

  /** Clamped index of the frame currently sampled. */
  get frameIndex(): number {
    if (this.length <= 0) return 0;
    return Math.min(this.length - 1, this.currentTick);
  }

  get isFinished(): boolean {
    return this.hasGhost && this.currentTick >= this.length;
  }

  get finished(): boolean {
    return this.isFinished;
  }

  get atEnd(): boolean {
    return this.isFinished;
  }

  get enabled(): boolean {
    return this.ghostEnabled;
  }

  set enabled(value: boolean) {
    this.setEnabled(value);
  }

  get enabledValue(): boolean {
    return this.ghostEnabled;
  }

  get isEnabled(): boolean {
    return this.ghostEnabled;
  }

  get visible(): boolean {
    return this.group.visible;
  }

  set visible(value: boolean) {
    this.setEnabled(value);
  }

  getFrames(): number[] {
    return this.frames.slice();
  }

  getModes(): number[] {
    return this.modes.slice();
  }

  get position(): { x: number; y: number } | null {
    const frame = this.frame;
    return frame ? { x: frame.x, y: frame.y } : null;
  }

  get x(): number {
    return this.frame?.x ?? 0;
  }

  get y(): number {
    return this.frame?.y ?? 0;
  }

  get mode(): GameMode {
    return this.frame?.mode ?? this.currentModeValue;
  }

  get currentMode(): GameMode {
    return this.currentModeValue;
  }

  get frame(): GhostFrame | null {
    return this.frameAt(this.currentTick);
  }

  get currentFrame(): GhostFrame | null {
    return this.frame;
  }

  get current(): GhostFrame | null {
    return this.frame;
  }

  get currentIndex(): number {
    return this.tickValue;
  }

  load(
    ghost: GhostData | SaveStore | null | undefined,
    levelId?: string,
  ): this {
    if (isSaveStore(ghost)) {
      return this.load(levelId ? ghost.loadGhost(levelId) : null);
    }
    if (!ghost || !Array.isArray(ghost.frames)) {
      this.ghostData = null;
    } else {
      const frames: number[] = [];
      for (const value of ghost.frames) {
        if (typeof value === 'number' && Number.isFinite(value)) {
          frames.push(quantizeGhostCoord(value));
        }
      }
      // A coordinate pair is the recording unit; an odd trailing value cannot
      // be sampled and is dropped rather than shifting every later frame.
      if (frames.length % GHOST_FRAME_STRIDE !== 0) frames.pop();
      const modes = Array.isArray(ghost.modes)
        ? ghost.modes.map((value) => (normalizeMode(value) === 'night' ? 1 : 0))
        : [];
      this.ghostData = {
        levelId: String(ghost.levelId ?? 'level'),
        timeMs:
          typeof ghost.timeMs === 'number' && Number.isFinite(ghost.timeMs)
            ? Math.max(0, Math.round(ghost.timeMs))
            : 0,
        assist: ghost.assist === true,
        frames,
        ...(modes.length > 0 ? { modes } : {}),
      };
    }
    // A freshly loaded ghost starts at tick 0 regardless of the previous
    // level's replay position; the shell seeks it to the live sim tick.
    this.tickValue = 0;
    this.syncVisual();
    return this;
  }

  setGhost(ghost: GhostData | null | undefined): this {
    return this.load(ghost);
  }

  clear(): this {
    this.ghostData = null;
    this.tickValue = 0;
    this.syncVisual();
    return this;
  }

  setEnabled(enabled: boolean): boolean {
    this.ghostEnabled = Boolean(enabled);
    this.syncVisual();
    return this.ghostEnabled;
  }

  setVisible(visible: boolean): boolean {
    return this.setEnabled(visible);
  }

  show(): boolean {
    return this.setEnabled(true);
  }

  hide(): boolean {
    return this.setEnabled(false);
  }

  enable(): boolean {
    return this.setEnabled(true);
  }

  disable(): boolean {
    return this.setEnabled(false);
  }

  toggle(): boolean {
    return this.setEnabled(!this.ghostEnabled);
  }

  /** Seek to a simulation tick; returns the frame at that tick. */
  seek(tick: GhostTickSource): GhostFrame | null {
    this.tickValue = resolveTick(tick);
    this.syncVisual();
    return this.frame;
  }

  update(tick: GhostTickSource): GhostFrame | null {
    return this.seek(tick);
  }

  setTick(tick: GhostTickSource): GhostFrame | null {
    return this.seek(tick);
  }

  sync(tick: GhostTickSource): GhostFrame | null {
    return this.seek(tick);
  }

  step(ticks: number = 1): GhostFrame | null {
    const amount = Number.isFinite(ticks) ? Math.trunc(ticks) : 0;
    return this.seek(this.tickValue + amount);
  }

  advance(ticks: number = 1): GhostFrame | null {
    return this.step(ticks);
  }

  at(tick: number): GhostFrame | null {
    return this.frameAt(tick);
  }

  sample(tick: number = this.currentTick): GhostFrame | null {
    return this.frameAt(tick);
  }

  sampleAt(tick: number): GhostFrame | null {
    return this.frameAt(tick);
  }

  getFrame(tick: number = this.currentTick): GhostFrame | null {
    return this.frameAt(tick);
  }

  getIndex(): number {
    return this.tickValue;
  }

  getFrameIndex(): number {
    return this.frameIndex;
  }

  positionAt(tick: number): { x: number; y: number } | null {
    const frame = this.frameAt(tick);
    return frame ? { x: frame.x, y: frame.y } : null;
  }

  frameForTick(tick: number): GhostFrame | null {
    return this.frameAt(tick);
  }

  frameAt(tick: number): GhostFrame | null {
    const count = this.length;
    if (count <= 0) return null;
    const safe = Number.isFinite(tick) ? Math.max(0, Math.floor(tick)) : 0;
    const index = Math.min(count - 1, safe);
    const at = index * GHOST_FRAME_STRIDE;
    const frame: GhostFrame = {
      index,
      tick: safe,
      x: this.frames[at] ?? 0,
      y: this.frames[at + 1] ?? 0,
      mode: this.modeAt(index),
    };
    return frame;
  }

  modeAt(tick: number): GameMode {
    const modes = this.ghostData?.modes;
    if (!modes || modes.length === 0) return 'day';
    const safe = Number.isFinite(tick) ? Math.max(0, Math.floor(tick)) : 0;
    const index = Math.min(modes.length - 1, safe);
    return normalizeMode(modes[index]);
  }

  /** Recolour the translucent wisp for the current run's palette. */
  setMode(mode: GameMode, palette: Palette = PALETTES[mode]): this {
    this.currentModeValue = mode;
    this.palette = palette;
    this.glowMaterial.color.set(palette.wispGlow);
    this.ringMaterial.color.set(palette.accent);
    this.coreMaterial.color.set(palette.wispCore);
    return this;
  }

  updateVisual(mode?: GameMode, palette?: Palette): this {
    if (mode) this.setMode(mode, palette);
    this.syncVisual();
    return this;
  }

  static fromStore(
    store: SaveStore,
    levelId: string,
    enabled: boolean = true,
  ): GhostPlayer {
    const player = new GhostPlayer(store, levelId);
    player.setEnabled(enabled);
    return player;
  }

  getOpacity(): number {
    return this.ringMaterial.opacity;
  }

  get materials(): readonly MeshBasicMaterial[] {
    return [this.glowMaterial, this.ringMaterial, this.coreMaterial];
  }

  dispose(): void {
    for (const child of this.group.children) {
      if (child instanceof Mesh) child.geometry.dispose();
    }
    for (const material of this.materials) material.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }

  private syncVisual(): void {
    const frame = this.frame;
    this.group.visible =
      this.ghostEnabled && this.hasGhost && !this.isFinished && frame !== null;
    if (frame) this.group.position.set(frame.x, frame.y, 0.38);
  }
}

export function ghostFrameAt(
  ghost: GhostData | null | undefined,
  tick: number,
): GhostFrame | null {
  return new GhostPlayer(ghost).frameAt(tick);
}

export function ghostPositionAt(
  ghost: GhostData | null | undefined,
  tick: number,
): { x: number; y: number } | null {
  const frame = ghostFrameAt(ghost, tick);
  return frame ? { x: frame.x, y: frame.y } : null;
}

export const createGhostPlayer = (
  ghostOrOptions?: GhostData | GhostPlayerOptions | SaveStore | null,
  enabled?: boolean | string,
): GhostPlayer => new GhostPlayer(ghostOrOptions, enabled);

export default GhostPlayer;
