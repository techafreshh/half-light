import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
} from 'three';
import type { Palette } from './Palette';
import type { GameMode, SimState } from '../sim/types';

/** Seconds the death burst stays on screen after a death. */
export const DEATH_BURST_SECONDS = 0.35;
const DEATH_BURST_SHARDS = 8;
const DEATH_BURST_SPEED = 3.2;

/** Velocity-to-stretch mapping, kept pure so it is testable without WebGL. */
export function wispStretchFor(velocityY: number, grounded: boolean): number {
  if (grounded || !Number.isFinite(velocityY)) return 0;
  const normalized = Math.max(-1, Math.min(1, velocityY / 14));
  return normalized;
}

export interface WispScale {
  x: number;
  y: number;
}

export function wispScaleFor(stretch: number): WispScale {
  const amount = Number.isFinite(stretch)
    ? Math.max(-1, Math.min(1, stretch))
    : 0;
  return {
    x: 1 - amount * 0.16,
    y: 1 + amount * 0.2,
  };
}

export class Wisp {
  readonly group = new Group();
  /** World-anchored death burst; stays at the death spot while the wisp respawns. */
  readonly burstGroup = new Group();

  private readonly glowMaterial: MeshBasicMaterial;
  private readonly ringMaterial: MeshBasicMaterial;
  private readonly coreMaterial: MeshBasicMaterial;
  private readonly outlineMaterial: MeshBasicMaterial;
  private readonly glow: Mesh;
  private readonly ring: Mesh;
  private readonly core: Mesh;
  private readonly coreOutline: Mesh;
  private stretch = 0;
  private landPulse = 0;
  private mode: GameMode = 'day';
  private accentMix = 1;
  private fromGlow = new Color();
  private toGlow = new Color();
  private fromCore = new Color();
  private toCore = new Color();
  private fromRing = new Color();
  private toRing = new Color();
  private fromOutline = new Color();
  private toOutline = new Color();
  private wasGrounded = true;
  private lastTick = -1;
  private readonly burstRing: Mesh;
  private readonly burstRingMaterial: MeshBasicMaterial;
  private readonly burstShardMaterial: MeshBasicMaterial;
  private readonly burstShards: Mesh[] = [];
  private burstAge = DEATH_BURST_SECONDS + 1;
  private wasDead = false;

  constructor(palette: Palette) {
    this.glowMaterial = new MeshBasicMaterial({
      color: palette.wispGlow,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    // Ring, core and outline render at full opacity after the additive glow
    // (see renderOrder below): the wisp's accent inversion must read as the
    // exact palette accent at a sampled pixel, not a blend over whatever
    // happens to sit behind the wisp. The glow itself stays translucent.
    this.ringMaterial = new MeshBasicMaterial({
      color: palette.accent,
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    this.coreMaterial = new MeshBasicMaterial({
      color: palette.wispCore,
      transparent: true,
      opacity: 1,
    });
    this.outlineMaterial = new MeshBasicMaterial({
      color: palette.outline,
      transparent: true,
      opacity: 1,
    });

    this.glow = new Mesh(new CircleGeometry(0.74, 48), this.glowMaterial);
    this.ring = new Mesh(new RingGeometry(0.3, 0.38, 48), this.ringMaterial);
    this.coreOutline = new Mesh(new CircleGeometry(0.255, 40), this.outlineMaterial);
    this.core = new Mesh(new CircleGeometry(0.215, 40), this.coreMaterial);
    this.glow.position.z = -0.02;
    this.ring.position.z = 0.01;
    this.coreOutline.position.z = 0.02;
    this.core.position.z = 0.03;
    // Transparent objects paint back-to-front; pin the glow first so its
    // additive wash never tints the ring or core drawn over it.
    this.glow.renderOrder = 0;
    this.ring.renderOrder = 2;
    this.coreOutline.renderOrder = 2;
    this.core.renderOrder = 3;
    this.group.add(this.glow, this.ring, this.coreOutline, this.core);

    // Death burst: an expanding accent ring plus shards, anchored in world
    // space so the burst stays at the death spot while the respawned wisp
    // appears at the checkpoint. Hidden until the first death.
    this.burstRingMaterial = new MeshBasicMaterial({
      color: palette.accent,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.burstRing = new Mesh(
      new RingGeometry(0.3, 0.42, 40),
      this.burstRingMaterial,
    );
    this.burstRing.renderOrder = 4;
    this.burstGroup.add(this.burstRing);
    this.burstShardMaterial = new MeshBasicMaterial({
      color: palette.wispCore,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    for (let index = 0; index < DEATH_BURST_SHARDS; index += 1) {
      const shard = new Mesh(
        new CircleGeometry(0.075, 10),
        this.burstShardMaterial,
      );
      shard.renderOrder = 4;
      this.burstShards.push(shard);
      this.burstGroup.add(shard);
    }
    this.burstGroup.visible = false;
    this.setMode('day', palette, true);
  }

  setMode(mode: GameMode, palette: Palette, instant = false): void {
    this.mode = mode;
    this.fromGlow.copy(this.glowMaterial.color);
    this.toGlow.set(palette.wispGlow);
    this.fromCore.copy(this.coreMaterial.color);
    this.toCore.set(palette.wispCore);
    this.fromRing.copy(this.ringMaterial.color);
    this.toRing.set(palette.accent);
    this.fromOutline.copy(this.outlineMaterial.color);
    this.toOutline.set(palette.outline);
    this.accentMix = instant ? 1 : 0;
    if (instant) this.applyAccent(1);
  }

  update(state: SimState, deltaSeconds: number): void {
    const player = state.persistent?.player;
    const x = Number.isFinite(player?.x) ? (player?.x as number) : 0;
    const y = Number.isFinite(player?.y) ? (player?.y as number) : 0;
    const vx = Number.isFinite(player?.vx) ? (player?.vx as number) : 0;
    const vy = Number.isFinite(player?.vy) ? (player?.vy as number) : 0;
    const grounded = Boolean(player?.grounded);
    const dt =
      Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
    this.group.position.set(x, y, 0.4);

    // The freeze-frame hides the wisp and pops a burst at the death spot;
    // the burst is world-anchored, so it stays behind after the respawn.
    const dead = state.status === 'dead';
    if (dead && !this.wasDead) this.triggerDeathBurst(x, y);
    this.wasDead = dead;
    this.group.visible = !dead;
    this.advanceDeathBurst(dt);

    if (state.tick !== this.lastTick) {
      if (grounded && !this.wasGrounded) this.landPulse = -0.55;
      this.wasGrounded = grounded;
      this.lastTick = state.tick;
    }

    this.landPulse += (0 - this.landPulse) * (1 - Math.exp(-11 * dt));
    const target = wispStretchFor(vy, grounded) + this.landPulse;
    this.stretch += (target - this.stretch) * (1 - Math.exp(-15 * dt));
    const scale = wispScaleFor(this.stretch);
    this.group.scale.set(scale.x, scale.y, 1);

    const mixStep = 1 - Math.exp(-13 * dt);
    this.accentMix = Math.min(1, this.accentMix + mixStep);
    this.applyAccent(this.accentMix);

    const glowPulse = 1 + Math.min(1, Math.abs(vx) / 9) * 0.08;
    this.glow.scale.setScalar(glowPulse);
  }

  private triggerDeathBurst(x: number, y: number): void {
    this.burstGroup.position.set(x, y, 0.45);
    this.burstRingMaterial.color.copy(this.ringMaterial.color);
    this.burstShardMaterial.color.copy(this.coreMaterial.color);
    this.burstAge = 0;
    this.burstGroup.visible = true;
    this.advanceDeathBurst(0);
  }

  private advanceDeathBurst(dt: number): void {
    if (this.burstAge >= DEATH_BURST_SECONDS) {
      this.burstGroup.visible = false;
      return;
    }
    this.burstAge += dt;
    if (this.burstAge >= DEATH_BURST_SECONDS) {
      this.burstGroup.visible = false;
      return;
    }
    const t = this.burstAge / DEATH_BURST_SECONDS;
    const distance = DEATH_BURST_SPEED * this.burstAge;
    this.burstRing.scale.setScalar(1 + t * 3);
    this.burstRingMaterial.opacity = (1 - t) * 0.9;
    this.burstShardMaterial.opacity = 1 - t;
    this.burstShards.forEach((shard, index) => {
      const angle = (index / DEATH_BURST_SHARDS) * Math.PI * 2 + 0.3;
      shard.position.set(
        Math.cos(angle) * distance,
        Math.sin(angle) * distance - 2 * this.burstAge * this.burstAge,
        0,
      );
      shard.scale.setScalar(1 - t * 0.5);
    });
  }

  /** True while the death burst is still expanding. */
  get isBursting(): boolean {
    return this.burstAge < DEATH_BURST_SECONDS;
  }

  get burstAgeSeconds(): number {
    return this.burstAge;
  }

  private applyAccent(amount: number): void {
    this.glowMaterial.color.lerpColors(this.fromGlow, this.toGlow, amount);
    this.coreMaterial.color.lerpColors(this.fromCore, this.toCore, amount);
    this.ringMaterial.color.lerpColors(this.fromRing, this.toRing, amount);
    this.outlineMaterial.color.lerpColors(
      this.fromOutline,
      this.toOutline,
      amount,
    );
  }

  get currentMode(): GameMode {
    return this.mode;
  }

  get squashStretch(): number {
    return this.stretch;
  }

  get accentProgress(): number {
    return this.accentMix;
  }

  dispose(): void {
    this.group.traverse((child) => {
      if (child instanceof Mesh) {
        child.geometry.dispose();
        if (child.material instanceof MeshBasicMaterial) child.material.dispose();
      }
    });
    this.burstGroup.traverse((child) => {
      if (child instanceof Mesh) {
        child.geometry.dispose();
        if (child.material instanceof MeshBasicMaterial) child.material.dispose();
      }
    });
    this.group.removeFromParent();
    this.burstGroup.removeFromParent();
  }
}
