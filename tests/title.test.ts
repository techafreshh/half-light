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
