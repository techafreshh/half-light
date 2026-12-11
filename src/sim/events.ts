/**
 * Events are the only channel from the render-free simulation to presentation
 * systems (renderer, audio, UI). Keeping the list as data makes it possible to
 * exhaustively switch on an event and to validate emitted values.
 */
export const SIM_EVENT_TYPES = [
  'Jumped',
  'Landed',
  'SwappedDay',
  'SwappedNight',
  'Died',
  'SparkCollected',
  'DoorOpened',
  'Checkpoint',
  'GoalReached',
  'ChaserCaught',
  'ChaserEscaped',
] as const;

export type SimEvent = (typeof SIM_EVENT_TYPES)[number];

export type SimEventType = SimEvent;

export function isSimEvent(value: unknown): value is SimEvent {
  return (
    typeof value === 'string' &&
    (SIM_EVENT_TYPES as readonly string[]).includes(value)
  );
}

/** Runtime mirror for validators and JS probes; the union stays canonical. */
export const SimEvent = {
  types: SIM_EVENT_TYPES,
  is: isSimEvent,
} as const;
