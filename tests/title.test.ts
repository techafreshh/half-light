import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Title, {
  TITLE_BUTTONS,
  TITLE_CONTROLS,
  TITLE_LOGO,
  TITLE_PITCH,
  TitleScreen,
  createTitle,
  renderTitleMarkup,
  titleMarkup,
} from '../src/ui/Title.ts';

test('title copy carries the acceptance strings verbatim', () => {
  assert.equal(TITLE_LOGO, 'Half-Light');
  assert.equal(TITLE_PITCH, 'Day runs forward. Night runs backward.');
  assert.ok(TITLE_CONTROLS.includes('SHIFT / X'));
  assert.ok(TITLE_CONTROLS.includes('MOVE ←/→ or A/D'));
  assert.ok(TITLE_CONTROLS.includes('JUMP SPACE/↑'));
  assert.ok(TITLE_CONTROLS.includes('PAUSE ESC'));
  assert.ok(TITLE_CONTROLS.includes('RESTART R'));
  assert.deepEqual([...TITLE_BUTTONS], ['Continue', 'Grid']);
});

test('title markup renders the logo, pitch, controls, and both buttons', () => {
  const markup = renderTitleMarkup();
  assert.equal(titleMarkup, renderTitleMarkup);
  assert.ok(markup.includes('>Half-Light</h1>'));
  assert.ok(markup.includes('Day runs forward. Night runs backward.'));
  assert.ok(markup.includes('SHIFT / X'));
  assert.ok(markup.includes('data-title-action="continue">Continue</button>'));
  assert.ok(markup.includes('data-title-action="grid">Grid</button>'));
});

test('the shipped index.html body is readable without JavaScript', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('Day runs forward. Night runs backward'));
  assert.ok(html.includes('SHIFT / X'));
  assert.ok(html.includes('Half-Light'));
  assert.ok(html.includes('data-title-action="continue">Continue</button>'));
  assert.ok(html.includes('data-title-action="grid">Grid</button>'));
  assert.ok(html.includes('data-game-action="resume">Resume</button>'));
  assert.ok(html.includes('data-screen="paused"'));
});

test('Title is importable without a DOM and stays inert', () => {
  const title = new Title({ flicker: false });
  assert.equal(TitleScreen, Title);
  assert.equal(title.element, null);
  assert.equal(title.logo, null);
  assert.equal(title.isVisible, false);
  assert.doesNotThrow(() => title.show().hide().setVisible(true));
  assert.doesNotThrow(() => title.startFlicker(10).stopFlicker().destroy());
  assert.equal(createTitle({ flicker: false }).actions.length, 2);
});

function fakeTitleRoot(): {
  root: ParentNode;
  section: { hidden: boolean };
  logoI: {
    dataset: Record<string, string>;
    classList: {
      toggle(name: string, force?: boolean): boolean;
      contains(name: string): boolean;
    };
  };
} {
  const classes = new Set<string>();
  const logoI = {
    dataset: {} as Record<string, string>,
    classList: {
      toggle(name: string, force?: boolean): boolean {
        const enabled = force ?? !classes.has(name);
        if (enabled) classes.add(name);
        else classes.delete(name);
        return enabled;
      },
      contains(name: string): boolean {
        return classes.has(name);
      },
    },
  };
  const logo = {
    querySelector: (selector: string) =>
      selector === '.title-logo-i' ? logoI : null,
  };
  const section = {
    hidden: false,
    dataset: {} as Record<string, string>,
    querySelector: (selector: string) =>
      selector === '#title-logo' ? logo : null,
    addEventListener: () => {},
    removeEventListener: () => {},
    contains: () => false,
  };
  const root = {
    querySelector: (selector: string) =>
      selector === '#screen-title' ? section : null,
  };
  return { root: root as unknown as ParentNode, section, logoI };
}

test('hide stops the title flicker timer and show resumes it', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.after(() => t.mock.timers.reset());
  const { root, section, logoI } = fakeTitleRoot();
  const title = new Title({ root, flickerIntervalMs: 520 });

  try {
    assert.equal(title.isVisible, true);
    assert.equal(logoI.dataset.frame, '0');
    t.mock.timers.tick(520);
    assert.equal(logoI.dataset.frame, '1');
    assert.equal(logoI.classList.contains('is-flicker'), true);

    title.hide();
    assert.equal(section.hidden, true);
    assert.equal(title.isVisible, false);
    const hiddenFrame = logoI.dataset.frame;
    const hiddenClass = logoI.classList.contains('is-flicker');
    t.mock.timers.tick(520 * 3);
    assert.equal(logoI.dataset.frame, hiddenFrame, 'hidden title must not tick');
    assert.equal(
      logoI.classList.contains('is-flicker'),
      hiddenClass,
      'hidden title must not toggle classes',
    );

    title.show();
    assert.equal(section.hidden, false);
    assert.equal(title.isVisible, true);
    assert.equal(logoI.dataset.frame, '0', 'show restarts the flicker');
    t.mock.timers.tick(520);
    assert.equal(logoI.dataset.frame, '1');
    assert.equal(logoI.classList.contains('is-flicker'), true);
  } finally {
    title.destroy();
  }
});
