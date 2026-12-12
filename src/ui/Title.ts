export const TITLE_LOGO = 'Half-Light';
export const TITLE_PITCH = 'Day runs forward. Night runs backward.';
export const TITLE_CONTROLS =
  'MOVE ←/→ or A/D · JUMP SPACE/↑ · SWAP SHIFT / X · PAUSE ESC · RESTART R';
export const TITLE_BUTTONS = ['Continue', 'Grid'] as const;

export type TitleAction = 'continue' | 'grid';

export interface TitleOptions {
  root?: ParentNode;
  onAction?: (action: TitleAction) => void;
  flicker?: boolean;
  flickerIntervalMs?: number;
}

export interface TitleActionEvent {
  action: TitleAction;
}

/**
 * Static markup is also used by index.html's no-JS state so a plain GET /
 * already carries the pitch line and the controls. Title only upgrades the
 * existing nodes in place.
 */
export function renderTitleMarkup(): string {
  return [
    '<section id="screen-title" class="screen title-screen" data-screen="title" aria-labelledby="title-logo">',
    '<p class="title-kicker">The last light of a small lamp</p>',
    `<h1 id="title-logo" class="title-logo" aria-label="${TITLE_LOGO}">${TITLE_LOGO}</h1>`,
    `<p class="title-pitch">${TITLE_PITCH}</p>`,
    `<p class="title-controls">${TITLE_CONTROLS}</p>`,
    '<div class="title-actions">',
    '<button type="button" class="button" data-title-action="continue">Continue</button>',
    '<button type="button" class="button button-quiet" data-title-action="grid">Grid</button>',
    '<button type="button" id="title-post-fx" class="button button-quiet" data-game-action="postfx" data-postfx-toggle="true" aria-pressed="true">Post FX: On</button>',
    '</div>',
    '</section>',
  ].join('');
}

export const titleMarkup = renderTitleMarkup;

function canQuery(root: ParentNode | null): root is ParentNode {
  return root !== null && typeof root.querySelector === 'function';
}

/**
 * Owns the title DOM: its flickering "i", its buttons, and its visibility.
 * A Title instance can be constructed without a DOM and is then simply inert,
 * which keeps the module importable by the headless tests.
 */
export class Title {
  element: HTMLElement | null = null;
  logo: HTMLElement | null = null;
  logoI: HTMLElement | null = null;
  readonly actions: readonly TitleAction[] = ['continue', 'grid'];

  private readonly onAction?: (action: TitleAction) => void;
  private flickerTimer: ReturnType<typeof setInterval> | null = null;
  private flickerFrame = 0;
  private flickerEnabled: boolean;
  private flickerIntervalMs = 520;

  private readonly handleClick = (event: Event): void => {
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== 'function') return;
    const button = target.closest<HTMLElement>('[data-title-action]');
    if (!button || !this.element?.contains(button)) return;
    const action = button.dataset.titleAction;
    if (action === 'continue' || action === 'grid') {
      this.onAction?.(action);
    }
  };

  constructor(options: TitleOptions = {}) {
    this.onAction = options.onAction;
    this.flickerEnabled = options.flicker !== false;
    const root =
      options.root ??
      (typeof document !== 'undefined' ? (document as ParentNode) : null);
    this.resolveElements(root);
    this.bindActions();
    if (this.flickerEnabled) {
      this.startFlicker(options.flickerIntervalMs);
    }
  }

  /** Render the title markup into a root when it did not ship with it. */
  mount(root: ParentNode): this {
    if (!canQuery(root)) return this;
    if (!root.querySelector('#screen-title')) {
      const host =
        (root as Document).body ?? (root as unknown as HTMLElement | null);
      host?.insertAdjacentHTML('beforeend', renderTitleMarkup());
    }
    this.resolveElements(root);
    this.bindActions();
    if (this.flickerEnabled) {
      this.startFlicker(this.flickerIntervalMs);
    }
    return this;
  }

  show(): this {
    if (this.element) this.element.hidden = false;
    if (this.flickerEnabled && this.flickerTimer === null) {
      this.startFlicker(this.flickerIntervalMs);
    }
    return this;
  }

  hide(): this {
    if (this.element) this.element.hidden = true;
    this.clearFlickerTimer();
    return this;
  }

  setVisible(visible: boolean): this {
    return visible ? this.show() : this.hide();
  }

  get isVisible(): boolean {
    return this.element !== null && !this.element.hidden;
  }

  startFlicker(intervalMs = 520): this {
    this.flickerEnabled = true;
    this.clearFlickerTimer();
    const period = Math.max(80, Math.trunc(intervalMs));
    this.flickerIntervalMs = period;
    if (!this.logoI || !this.isVisible) return this;
    this.flickerFrame = 0;
    this.applyFlickerFrame();
    this.flickerTimer = setInterval(() => {
      this.flickerFrame = this.flickerFrame === 0 ? 1 : 0;
      this.applyFlickerFrame();
    }, period);
    return this;
  }

  stopFlicker(): this {
    this.flickerEnabled = false;
    this.clearFlickerTimer();
    return this;
  }

  destroy(): this {
    this.stopFlicker();
    this.element?.removeEventListener('click', this.handleClick);
    return this;
  }

  private clearFlickerTimer(): void {
    if (this.flickerTimer !== null) {
      clearInterval(this.flickerTimer);
      this.flickerTimer = null;
    }
  }

  private resolveElements(root: ParentNode | null): void {
    this.element = canQuery(root)
      ? root.querySelector<HTMLElement>('#screen-title')
      : null;
    this.logo = this.element?.querySelector<HTMLElement>('#title-logo') ?? null;
    this.logoI = this.prepareLogo();
  }

  private prepareLogo(): HTMLElement | null {
    const logo = this.logo;
    if (!logo) return null;
    const existing = logo.querySelector<HTMLElement>('.title-logo-i');
    if (existing) return existing;

    const text = (logo.textContent || TITLE_LOGO).trim();
    const index = text.indexOf('i');
    if (index < 0 || typeof logo.ownerDocument === 'undefined') return null;

    const before = logo.ownerDocument.createElement('span');
    before.className = 'title-logo-part';
    before.textContent = text.slice(0, index);
    const flicker = logo.ownerDocument.createElement('span');
    flicker.className = 'title-logo-i';
    flicker.dataset.letter = 'I';
    flicker.textContent = text.slice(index, index + 1);
    const after = logo.ownerDocument.createElement('span');
    after.className = 'title-logo-part';
    after.textContent = text.slice(index + 1);
    logo.replaceChildren(before, flicker, after);
    logo.dataset.word = TITLE_LOGO;
    return flicker;
  }

  private applyFlickerFrame(): void {
    if (!this.logoI) return;
    this.logoI.dataset.frame = String(this.flickerFrame);
    this.logoI.classList.toggle('is-flicker', this.flickerFrame === 1);
  }

  private bindActions(): void {
    if (!this.element) return;
    this.element.removeEventListener('click', this.handleClick);
    this.element.addEventListener('click', this.handleClick);
  }
}

export const TitleScreen = Title;
export const TitleView = Title;
export const createTitle = (options?: TitleOptions): Title => new Title(options);
export const createTitleScreen = createTitle;
export const renderTitle = renderTitleMarkup;
export const TITLE_PITCH_LINE = TITLE_PITCH;
export const TITLE_CONTROLS_LINE = TITLE_CONTROLS;
export const LOGO_TEXT = TITLE_LOGO;

export default Title;
