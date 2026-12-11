export const PAUSE_ACTIONS = [
  'resume',
  'restart',
  'ghost',
  'assist',
  'postfx',
  'quit',
] as const;

export type PauseAction = (typeof PAUSE_ACTIONS)[number];

export const PAUSE_LABELS: Readonly<Record<PauseAction, string>> = {
  resume: 'Resume',
  restart: 'Restart',
  ghost: 'Ghost',
  assist: 'Assist',
  postfx: 'Post FX',
  quit: 'Quit',
};

export interface PauseState {
  ghost: boolean;
  assist: boolean;
  postFx: boolean;
}

export interface PauseOptions {
  root?: HTMLElement | null;
  document?: Document | null;
  state?: Partial<PauseState>;
}

export interface PauseLabels {
  ghost: string;
  assist: string;
  postFx: string;
  [key: string]: string;
}

function toggleLabel(label: string, enabled: boolean): string {
  return `${label}: ${enabled ? 'On' : 'Off'}`;
}

export function pauseButtonLabel(
  action: PauseAction,
  state: Partial<PauseState> = {},
): string {
  switch (action) {
    case 'ghost':
      return toggleLabel(PAUSE_LABELS.ghost, state.ghost === true);
    case 'assist':
      return toggleLabel(PAUSE_LABELS.assist, state.assist === true);
    case 'postfx':
      return toggleLabel(PAUSE_LABELS.postfx, state.postFx === true);
    default:
      return PAUSE_LABELS[action];
  }
}

export function pauseLabels(state: Partial<PauseState> = {}): PauseLabels {
  const labels: PauseLabels = {
    ghost: pauseButtonLabel('ghost', state),
    assist: pauseButtonLabel('assist', state),
    postFx: pauseButtonLabel('postfx', state),
  };
  for (const action of PAUSE_ACTIONS) {
    labels[action] = pauseButtonLabel(action, state);
  }
  return labels;
}

export function renderPauseMarkup(state: Partial<PauseState> = {}): string {
  const labels = pauseLabels(state);
  return [
    '<section id="screen-pause" class="screen overlay pause-screen" data-screen="paused" role="dialog" aria-modal="true" aria-labelledby="pause-heading" hidden>',
    '<div class="pause-panel">',
    '<p class="title-kicker">Half-Light</p>',
    '<h2 id="pause-heading">Paused</h2>',
    '<div class="screen-actions column">',
    `<button type="button" class="button" data-game-action="resume" data-pause-action="resume">${labels.resume}</button>`,
    `<button type="button" class="button button-quiet" data-game-action="restart" data-pause-action="restart">${labels.restart}</button>`,
    `<button type="button" class="button button-quiet" data-game-action="ghost" data-pause-action="ghost" aria-pressed="${state.ghost === true}">${labels.ghost}</button>`,
    `<button type="button" class="button button-quiet" data-game-action="assist" data-pause-action="assist" aria-pressed="${state.assist === true}">${labels.assist}</button>`,
    `<button type="button" class="button button-quiet" data-game-action="postfx" data-pause-action="postfx" data-postfx-toggle="true" aria-pressed="${state.postFx === true}">${labels.postFx}</button>`,
    `<button type="button" class="button button-quiet" data-game-action="quit" data-pause-action="quit">${labels.quit}</button>`,
    '</div>',
    '</div>',
    '</section>',
  ].join('');
}

function resolveDocument(options: PauseOptions): Document | null {
  if (options.document) return options.document;
  if (options.root?.ownerDocument) return options.root.ownerDocument;
  return typeof document === 'undefined' ? null : document;
}

/**
 * Pause owns only the toggles' labels and pressed state. The shell state
 * machine still decides when Paused is visible and main handles the click
 * actions, keeping Resume/Restart/Quit on the same transition path.
 */
export class Pause {
  readonly root: HTMLElement | null;
  state: PauseState;

  private readonly document: Document | null;

  constructor(options: PauseOptions = {}) {
    this.document = resolveDocument(options);
    this.root =
      options.root ??
      this.document?.getElementById('screen-pause') ??
      this.document?.querySelector<HTMLElement>('#screen-pause') ??
      null;
    this.state = {
      ghost: options.state?.ghost === true,
      assist: options.state?.assist === true,
      postFx: options.state?.postFx === true,
    };
    this.render();
  }

  update(state: Partial<PauseState> = {}): PauseState {
    this.state = {
      ghost: state.ghost ?? this.state.ghost,
      assist: state.assist ?? this.state.assist,
      postFx: state.postFx ?? this.state.postFx,
    };
    this.render();
    return this.getState();
  }

  getState(): PauseState {
    return { ...this.state };
  }

  render(): this {
    if (!this.root) return this;
    const labels = pauseLabels(this.state);
    for (const action of PAUSE_ACTIONS) {
      const button =
        this.root.querySelector<HTMLElement>(
          `[data-pause-action="${action}"]`,
        ) ??
        this.root.querySelector<HTMLElement>(
          `[data-game-action="${action}"]`,
        );
      if (!button) continue;
      button.textContent = labels[action];
      button.dataset.pauseAction = action;
      if (action === 'ghost' || action === 'assist' || action === 'postfx') {
        button.setAttribute(
          'aria-pressed',
          String(this.state[action === 'postfx' ? 'postFx' : action]),
        );
        button.dataset.pauseState = this.state[
          action === 'postfx' ? 'postFx' : action
        ]
          ? 'on'
          : 'off';
      }
    }
    this.root.dataset.ghost = String(this.state.ghost);
    this.root.dataset.assist = String(this.state.assist);
    this.root.dataset.postfx = String(this.state.postFx);
    return this;
  }

  setVisible(visible: boolean): this {
    if (this.root) this.root.hidden = !visible;
    return this;
  }
}

export const renderPauseScreen = renderPauseMarkup;
export const createPause = (options?: PauseOptions): Pause => new Pause(options);

export default Pause;
