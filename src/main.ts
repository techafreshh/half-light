import * as THREE from 'three';
import { startLoop } from './game/Loop';

const PALETTE = {
  cream: '#f7ecd2',
  coral: '#ef7d65',
  amber: '#f0b44e',
  ink: '#22304a',
  mint: '#9fe8cd',
} as const;

const VIEW_HEIGHT = 10;
const TITLE_CANVAS_WIDTH = 1024;
const TITLE_CANVAS_HEIGHT = 288;
const TITLE_FONT_STACK = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * The title is drawn into a texture at runtime so the build ships no font or
 * image assets and still renders a readable title with zero network requests.
 */
function createTitleCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TITLE_CANVAS_WIDTH;
  canvas.height = TITLE_CANVAS_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas context is unavailable');

  context.textAlign = 'center';
  context.textBaseline = 'middle';

  context.fillStyle = PALETTE.ink;
  context.font = `600 150px ${TITLE_FONT_STACK}`;
  context.fillText('Half-Light', TITLE_CANVAS_WIDTH / 2, TITLE_CANVAS_HEIGHT * 0.4);

  context.fillStyle = PALETTE.coral;
  context.font = `400 30px ${TITLE_FONT_STACK}`;
  context.fillText(
    'Day runs forward. Night runs backward.',
    TITLE_CANVAS_WIDTH / 2,
    TITLE_CANVAS_HEIGHT * 0.82,
  );

  return canvas;
}

function startTitleScene(canvas: HTMLCanvasElement): void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.cream);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.position.z = 10;

  const titleTexture = new THREE.CanvasTexture(createTitleCanvas());
  titleTexture.colorSpace = THREE.SRGBColorSpace;
  const title = new THREE.Mesh(
    new THREE.PlaneGeometry(
      8.5,
      8.5 * (TITLE_CANVAS_HEIGHT / TITLE_CANVAS_WIDTH),
    ),
    new THREE.MeshBasicMaterial({ map: titleTexture, transparent: true }),
  );
  title.position.set(0, 2.3, 0.2);
  scene.add(title);

  const coral = new THREE.MeshBasicMaterial({ color: PALETTE.coral });
  const amber = new THREE.MeshBasicMaterial({ color: PALETTE.amber });

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.7), coral);
  ground.position.set(0, -2.4, 0);
  scene.add(ground);

  const ledge = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.45), amber);
  ledge.position.set(-2.6, -1.2, 0.1);
  scene.add(ledge);

  const block = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.4), coral);
  block.position.set(3.1, -0.8, 0.1);
  scene.add(block);

  const wisp = new THREE.Group();
  wisp.position.set(3.6, 0.5, 0.3);
  const halo = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 32),
    new THREE.MeshBasicMaterial({
      color: PALETTE.mint,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    }),
  );
  const core = new THREE.Mesh(
    new THREE.CircleGeometry(0.26, 32),
    new THREE.MeshBasicMaterial({ color: '#eafff6' }),
  );
  wisp.add(halo, core);
  scene.add(wisp);

  startLoop(canvas, {
    tick: () => {
      // The deterministic Day/Night simulation plugs in here in the next lap.
    },
    render: () => renderer.render(scene, camera),
    resize: (width, height, pixelRatio) => {
      const halfHeight = VIEW_HEIGHT / 2;
      const halfWidth = halfHeight * (width / height);
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
    },
  });
}

/**
 * WebGL can be unavailable on locked-down or software-rendered browsers.
 * Boot must still show the title, so redraw the placeholder screen in 2D.
 */
function drawTitleFallback(canvas: HTMLCanvasElement): void {
  const replacement = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.replaceWith(replacement);

  const width = Math.max(1, replacement.clientWidth || window.innerWidth);
  const height = Math.max(1, replacement.clientHeight || window.innerHeight);
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  replacement.width = Math.round(width * scale);
  replacement.height = Math.round(height * scale);

  const context = replacement.getContext('2d');
  if (!context) throw new Error('2D canvas context is unavailable');
  context.scale(scale, scale);

  context.fillStyle = PALETTE.cream;
  context.fillRect(0, 0, width, height);

  const titleWidth = Math.min(width * 0.82, height * 1.45);
  const titleHeight = titleWidth * (TITLE_CANVAS_HEIGHT / TITLE_CANVAS_WIDTH);
  context.drawImage(
    createTitleCanvas(),
    (width - titleWidth) / 2,
    height * 0.2,
    titleWidth,
    titleHeight,
  );

  context.fillStyle = PALETTE.coral;
  context.fillRect(width * 0.08, height * 0.72, width * 0.84, height * 0.03);
  context.fillStyle = PALETTE.amber;
  context.fillRect(width * 0.2, height * 0.66, width * 0.24, height * 0.018);
  context.beginPath();
  context.arc(
    width * 0.8,
    height * 0.57,
    Math.min(width, height) * 0.022,
    0,
    Math.PI * 2,
  );
  context.fillStyle = PALETTE.mint;
  context.fill();
}

function canUseWebGL(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('#game canvas is missing from index.html');
  if (canUseWebGL()) {
    try {
      startTitleScene(canvas);
      return;
    } catch {
      // Fall through: boot must still produce a title screen.
    }
  }
  drawTitleFallback(canvas);
}

boot();
