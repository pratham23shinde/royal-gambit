import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GameView, MoveView, PieceView, Side } from './chess.models';
import { BOARD_THEMES, BoardTheme, BoardThemeName, PIECE_LIGHT, PieceFinish, boardTexture } from './board-themes';
import { PieceBuild, PieceSetName, buildPiece } from './pieces';

/** Length of the camera's swoop when a game starts, in milliseconds. */
const INTRO_MS = 2000;
const INTRO_FROM = new THREE.Vector3(0, 24, 15);

/** A soft cone of light: brightest at the lamp, fading toward the board and at the edges. */
const BEAM_VERT = `
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vY;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    vY = position.y;
    gl_Position = projectionMatrix * mv;
  }
`;
const BEAM_FRAG = `
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vY;
  void main() {
    float edge = pow(abs(dot(normalize(vNormal), normalize(vView))), 1.6);
    float height = smoothstep(-6.5, 6.5, vY);
    float alpha = mix(0.03, 0.16, height) * (0.25 + 0.75 * edge);
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** A piece on the board. The square key is the logical square, not where the mesh is mid-animation. */
interface Actor {
  group: THREE.Group;
  build: PieceBuild;
  type: string;
  color: Side;
  set: PieceSetName;
  square: string;
  /** True while a move animation owns this piece's transform. */
  locked: boolean;
  lift: number;
  phase: number;
  /** Soft contact shadow on the board, which follows the piece. */
  shadow: THREE.Mesh;
}

interface Tween {
  start: number;
  end: number;
  step: (p: number) => void;
}

interface Queued {
  view: GameView;
  moves: MoveView[];
}

/** Travel time in milliseconds and arc height per piece type. Knights hop higher. */
const TRAVEL_MS: Record<string, number> = { p: 680, n: 860, b: 780, r: 780, q: 820, k: 740 };
const ARC: Record<string, number> = { p: 0.32, n: 0.9, b: 0.5, r: 0.28, q: 0.5, k: 0.26 };
/** Pause before the computer's reply, in milliseconds. */
const COMPUTER_THINK_MS = 650;

const PARTICLE = 0xffe2a0;

let blobCache: THREE.CanvasTexture | null = null;

/** Soft radial shadow used under every piece. Cached: all pieces share it. */
function blobTexture(): THREE.CanvasTexture {
  if (blobCache) {
    return blobCache;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(0,0,0,0.85)');
  gradient.addColorStop(0.55, 'rgba(0,0,0,0.42)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  blobCache = new THREE.CanvasTexture(canvas);
  return blobCache;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeBackOut = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const linear = (t: number) => t;

/** Board coordinates: a1 is bottom-left from White's side. White sits close to the camera. */
function squarePosition(square: string): THREE.Vector3 {
  const file = square.charCodeAt(0) - 97;
  const rank = square.charCodeAt(1) - 49;
  return new THREE.Vector3(file - 3.5, 0, 3.5 - rank);
}

export class BoardScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly boardMat = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 0.8 });
  private readonly frameMat = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1 });
  private readonly overlays = new Map<string, THREE.Mesh>();
  private readonly hintGroup = new THREE.Group();
  private readonly pieceRoot = new THREE.Group();
  private readonly actors = new Map<string, Actor>();
  private readonly graveyard: Actor[] = [];
  private readonly tweens: Tween[] = [];
  private readonly queue: Queued[] = [];
  private readonly resizeObserver: ResizeObserver;
  private readonly blobGeo = new THREE.PlaneGeometry(1.1, 1.1);
  private readonly blobMat = new THREE.MeshBasicMaterial({
    map: blobTexture(),
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  private readonly sparkGeo = new THREE.SphereGeometry(0.035, 6, 6);
  private trail: THREE.Mesh | null = null;
  private trailKey = '';
  private readonly halo = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.5, 56),
    new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
  );

  private theme: BoardTheme = BOARD_THEMES[0];
  private pieceSet: PieceSetName = 'ivory';
  private tableMat!: THREE.MeshStandardMaterial;
  private poolMat!: THREE.MeshBasicMaterial;
  private beamMat!: THREE.ShaderMaterial;
  private dustMat!: THREE.PointsMaterial;
  private dustGeo!: THREE.BufferGeometry;
  private dustBase = new Float32Array(0);
  private dustPhase = new Float32Array(0);
  private readonly homeCamera = new THREE.Vector3(0, 12.2, 9.6);
  /** When the camera swoop started, or -1 when it is not running. */
  private introStart = -1;
  /** A hinted move, drawn in blue until the next move. */
  private hint: { from: string; to: string } | null = null;
  private gameId: string | null = null;
  private appliedLength = 0;
  private current: GameView | null = null;
  /** The state the board is showing right now. It trails `current` while a move is animating. */
  private shown: GameView | null = null;
  private busy = false;
  private animEnd = 0;
  private selected: string | null = null;
  private hovered: string | null = null;
  private shake = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onSquare: (square: string) => void,
    /** Called with a state once the board is showing it, so the UI never runs ahead of the pieces. */
    private readonly onSettled: (view: GameView) => void = () => undefined,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Studio reflections make the glossy pieces and board look expensive.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.scene.fog = new THREE.Fog(0x120c09, 22, 46);

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    this.camera.position.set(0, 12.2, 9.6);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0, 0.2);
    this.controls.minDistance = 8;
    this.controls.maxDistance = 22;
    this.controls.maxPolarAngle = Math.PI * 0.45;
    this.controls.update();

    this.addLights();
    this.buildBoard();
    this.buildStudio();
    this.setTheme('walnut');
    this.scene.add(this.hintGroup, this.pieceRoot);
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.visible = false;
    this.scene.add(this.halo);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.resize();

    this.renderer.setAnimationLoop(this.tick);
  }

  isBusy(): boolean {
    return this.busy;
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.controls.dispose();
    this.renderer.dispose();
  }

  /** Switches the board finish (walnut, marble, ebony, emerald). */
  setTheme(name: BoardThemeName): void {
    this.theme = BOARD_THEMES.find((t) => t.name === name) ?? BOARD_THEMES[0];
    this.boardMat.map?.dispose();
    this.boardMat.map = boardTexture(this.theme);
    this.boardMat.roughness = this.theme.roughness;
    this.boardMat.clearcoat = this.theme.clearcoat;
    this.boardMat.needsUpdate = true;
    this.frameMat.color.set(this.theme.frame);
    this.applyRoom();
  }

  /**
   * Switches the piece finish (ivory & ebony, marble & gold). Pieces are rebuilt
   * straight away when idle, or once the current move finishes.
   */
  setPieceSet(name: PieceSetName): void {
    this.pieceSet = name;
    this.applyRoom();
    if (!this.busy) {
      this.reconcile(this.current);
      this.drawHighlights();
    }
  }

  /**
   * Shows a new server state. When the view carries the moves that produced it,
   * each move is animated in order; otherwise the board snaps to the new state.
   */
  applyView(view: GameView): void {
    if (view.id !== this.gameId) {
      this.gameId = view.id;
      this.introStart = performance.now();
      this.appliedLength = view.history.length;
      this.queue.length = 0;
      this.current = view;
      this.reconcile(view);
      this.drawHighlights();
      this.onSettled(view);
      return;
    }
    // A state older than one already queued is out of date: ignore it.
    if (view.history.length < this.appliedLength) {
      return;
    }
    const count = view.history.length - this.appliedLength;
    this.appliedLength = view.history.length;
    // Every state goes through the queue, even one without new moves (a pause or speed change),
    // so it cannot overtake a move that is still animating.
    const moves = count > 0 && view.playedMoves.length === count ? view.playedMoves : [];
    this.queue.push({ view, moves });
    this.pump();
  }

  /** Jumps straight to a state without animating, for example after a take back. */
  snap(view: GameView): void {
    this.gameId = view.id;
    this.appliedLength = view.history.length;
    this.queue.length = 0;
    this.current = view;
    this.reconcile(view);
    this.drawHighlights();
    this.onSettled(view);
  }

  /** Marks a suggested move in blue, or clears it with null. */
  setHint(hint: { from: string; to: string } | null): void {
    this.hint = hint;
    this.drawHighlights();
  }

  /** Updates the selected square and the legal-target hints. */
  setSelection(square: string | null): void {
    this.selected = square;
    this.drawHighlights();
  }

  private pump(): void {
    if (this.busy || this.queue.length === 0) {
      return;
    }
    const next = this.queue.shift()!;
    this.current = next.view;
    if (next.moves.length === 0) {
      // Nothing to animate: the state is shown straight away.
      this.onSettled(next.view);
      this.reconcile(next.view);
      this.drawHighlights();
      return;
    }

    this.busy = true;
    let at = performance.now();
    next.moves.forEach((move, index) => {
      // The computer pauses briefly before its reply, so the player can follow what happened.
      const thinking = next.view.mode === 'HUMAN_VS_AI' && index > 0 ? COMPUTER_THINK_MS : 0;
      at = this.animateMove(move, at, thinking);
    });
    if (next.view.status === 'CHECKMATE') {
      this.celebrate(next.view, at);
    }
    this.animEnd = Math.max(this.animEnd, at + 60);
    // The board keeps showing the previous state (and its trail) until this batch lands.
    this.drawHighlights();
  }

  // ---------------------------------------------------------------------------
  // Move animation
  // ---------------------------------------------------------------------------

  /** Schedules one move and returns the time at which it finishes. */
  private animateMove(m: MoveView, t0: number, lead = 0): number {
    const mover = this.actors.get(m.from);
    if (!mover) {
      return t0;
    }
    const from = squarePosition(m.from);
    const to = squarePosition(m.to);
    const duration = TRAVEL_MS[m.piece] ?? 700;
    const arc = ARC[m.piece] ?? 0.3;
    const start = t0 + 200 + lead;
    const end = start + duration;

    // Take the victim out of the logical map before the mover lands on its square. For a normal
    // capture the victim sits on m.to, so looking it up after the move would find the attacker.
    const victimSquare = m.capturedSquare;
    const victim = victimSquare ? this.actors.get(victimSquare) : undefined;
    if (victim && victimSquare) {
      this.actors.delete(victimSquare);
      victim.locked = true;
      this.graveyard.push(victim);
    }

    // The logical map moves ahead of the visuals: later moves look up pieces by their target square.
    this.actors.delete(m.from);
    mover.locked = true;
    mover.square = m.to;
    mover.group.userData['square'] = m.to;
    this.actors.set(m.to, mover);

    // Castling moves the rook alongside the king.
    if (m.castle) {
      const rank = m.to[1];
      const kingside = m.to[0] === 'g';
      const rookFrom = (kingside ? 'h' : 'a') + rank;
      const rookTo = (kingside ? 'f' : 'd') + rank;
      const rook = this.actors.get(rookFrom);
      if (rook) {
        this.actors.delete(rookFrom);
        rook.locked = true;
        rook.square = rookTo;
        rook.group.userData['square'] = rookTo;
        this.actors.set(rookTo, rook);
        this.travel(rook, squarePosition(rookFrom), squarePosition(rookTo), 0.12, start, duration);
      }
    }

    // Windup: the piece settles down slightly before it lifts.
    this.schedule(t0, 200, (p) => {
      const crouch = Math.sin(p * Math.PI) * 0.05;
      mover.group.scale.set(1 + crouch, 1 - crouch, 1 + crouch);
    }, easeOut);

    this.travel(mover, from, to, arc, start, duration);

    if (victim && victimSquare) {
      const victimPos = squarePosition(victimSquare);
      this.pullIn(victimSquare, 0.22, start + duration * 0.5);
      // The victim breaks apart halfway across, so the attacker never reaches a standing piece.
      this.at(start + duration * 0.5, () => {
        victim.group.visible = false;
        this.shatter(victimPos, victim.build.body, victim.type);
        this.shake = Math.max(this.shake, 0.14);
      });
    }

    // The attacker stays standing on the square: a firm, springy landing.
    this.schedule(end, 320, (p) => {
      const squash = Math.sin(p * Math.PI) * (victimSquare ? 0.1 : 0.05);
      mover.group.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);
    }, easeOut);

    if (!victimSquare) {
      // A puff of dust when the piece sets down on an empty square.
      this.at(end, () => this.particles(squarePosition(m.to), 9, 0xeadcc0, 0.7, 520));
    }

    let finish = end + 320;
    if (m.promotion) {
      finish = this.promote(mover, m, end + 200);
    }
    return finish;
  }

  /**
   * The piece breaks into shards that scatter across the board, fall, and fade.
   * The shards use the victim's own finish so they read as the same piece.
   */
  private shatter(origin: THREE.Vector3, body: THREE.Material, type: string): void {
    const big = type === 'k' || type === 'q';
    const count = big ? 34 : 26;
    const now = performance.now();
    const spread = big ? 1.4 : 1.0;
    for (let i = 0; i < count; i++) {
      const size = 0.05 + Math.random() * 0.1;
      const geo = new THREE.DodecahedronGeometry(size, 0);
      const mat = body.clone() as THREE.MeshPhysicalMaterial;
      mat.transparent = true;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;

      const px = origin.x + (Math.random() - 0.5) * 0.35;
      const py = 0.15 + Math.random() * 0.8;
      const pz = origin.z + (Math.random() - 0.5) * 0.35;
      mesh.position.set(px, py, pz);
      this.scene.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const speed = (1.0 + Math.random() * 1.6) * spread;
      const vx = Math.cos(angle) * speed;
      const vz = Math.sin(angle) * speed;
      const vy = 1.4 + Math.random() * 2.2;
      const spin = [(Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14];
      const life = 1700;

      this.schedule(now, life, (p) => {
        const t = p * (life / 1000);
        const x = px + vx * t;
        const z = pz + vz * t;
        let y = py + vy * t - 4.9 * t * t;
        if (y < size * 0.5) {
          y = size * 0.5;
        }
        mesh.position.set(x, y, z);
        mesh.rotation.set(spin[0] * t, spin[1] * t, spin[2] * t);
        mat.opacity = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
        if (p >= 1) {
          this.scene.remove(mesh);
          geo.dispose();
          mat.dispose();
        }
      }, linear);
    }
    this.burstRing(origin, now);
    this.particles(new THREE.Vector3(origin.x, 0.8, origin.z), 16, PARTICLE, 2.2, 700);
  }

  /** Small sparks or dust that fly out from a point and fall back down. */
  private particles(origin: THREE.Vector3, count: number, color: number, speed: number, life: number): void {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(origin);
      this.scene.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const s = speed * (0.5 + Math.random() * 0.7);
      const vx = Math.cos(angle) * s;
      const vz = Math.sin(angle) * s;
      const vy = (0.6 + Math.random() * 1.4) * speed * 0.6;
      this.schedule(now, life, (p) => {
        const t = (p * life) / 1000;
        mesh.position.set(
          origin.x + vx * t,
          Math.max(0.02, origin.y + vy * t - 4.9 * t * t),
          origin.z + vz * t,
        );
        mat.opacity = 1 - p;
        if (p >= 1) {
          this.scene.remove(mesh);
          mat.dispose();
        }
      }, linear);
    }
  }

  /** Winning side's pieces hop in turn, with gold sparks around the winning king. */
  private celebrate(view: GameView, start: number): void {
    const winner: Side = view.turn === 'WHITE' ? 'BLACK' : 'WHITE';
    let i = 0;
    for (const actor of this.actors.values()) {
      if (actor.color !== winner) {
        continue;
      }
      actor.locked = true;
      const group = actor.group;
      this.schedule(start + i * 70, 800, (p) => {
        group.position.y = Math.sin(p * Math.PI) * 0.22;
      }, easeOut);
      i++;
    }
    const king = view.pieces.find((p) => p.type === 'k' && p.color === winner);
    if (king) {
      this.pullIn(king.square, 0.3, start);
      const pos = squarePosition(king.square);
      this.at(start, () => this.particles(new THREE.Vector3(pos.x, 1.2, pos.z), 40, 0xffd27a, 2.8, 1600));
    }
  }

  /** A soft ring of light spreading from the impact point. */
  private burstRing(origin: THREE.Vector3, start: number): void {
    const geo = new THREE.RingGeometry(0.2, 0.26, 48);
    const mat = new THREE.MeshBasicMaterial({ color: PARTICLE, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(geo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(origin.x, 0.03, origin.z);
    this.scene.add(ring);
    this.schedule(start, 600, (p) => {
      ring.scale.setScalar(1 + p * 2.2);
      mat.opacity = 0.8 * (1 - p);
      if (p >= 1) {
        this.scene.remove(ring);
        geo.dispose();
        mat.dispose();
      }
    }, easeOut);
  }

  /** Arc from one square to another. */
  private travel(actor: Actor, from: THREE.Vector3, to: THREE.Vector3, arc: number, start: number, duration: number): void {
    this.schedule(start, duration, (p) => {
      const x = from.x + (to.x - from.x) * p;
      const z = from.z + (to.z - from.z) * p;
      const y = Math.sin(p * Math.PI) * arc;
      actor.group.position.set(x, y, z);
    }, easeInOut);
  }

  /** The pawn reaching the last rank shrinks away and the new piece rises in its place. */
  private promote(pawn: Actor, m: MoveView, at: number): number {
    const promoted = this.createActor(m.to, m.promotion!, pawn.color);
    this.actors.set(m.to, promoted);
    pawn.locked = true;
    this.graveyard.push(pawn);
    promoted.locked = true;
    promoted.group.scale.setScalar(0.01);

    this.schedule(at, 260, (p) => {
      pawn.group.scale.setScalar(Math.max(0.01, 1 - p));
    }, easeInOut);
    this.schedule(at + 120, 520, (p) => {
      promoted.group.scale.setScalar(Math.max(0.01, easeBackOut(p)));
    }, easeOut);
    return at + 640;
  }

  /** Runs a callback at an absolute time. */
  private at(time: number, fn: () => void): void {
    this.schedule(time, 1, (p) => {
      if (p >= 1) {
        fn();
      }
    }, linear);
  }

  /** Schedules a step over an absolute time window. The easing is applied to the progress. */
  private schedule(start: number, duration: number, step: (p: number) => void, ease: (t: number) => number): void {
    const end = start + duration;
    this.animEnd = Math.max(this.animEnd, end);
    this.tweens.push({ start, end, step: (t) => step(ease(t)) });
  }

  // ---------------------------------------------------------------------------
  // Pieces and board state
  // ---------------------------------------------------------------------------

  private createActor(square: string, type: string, color: Side): Actor {
    const build = buildPiece(type, color, this.pieceSet);
    const group = build.group;
    group.userData['square'] = square;
    group.position.copy(squarePosition(square));
    this.pieceRoot.add(group);
    const shadow = new THREE.Mesh(this.blobGeo, this.blobMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(squarePosition(square).x, 0.004, squarePosition(square).z);
    this.scene.add(shadow);
    return {
      group,
      shadow,
      build,
      type,
      color,
      set: this.pieceSet,
      square,
      locked: false,
      lift: 0,
      phase: Math.random() * Math.PI * 2,
    };
  }

  private removeActor(actor: Actor): void {
    this.pieceRoot.remove(actor.group);
    this.scene.remove(actor.shadow);
    // Geometry and materials are cached and shared between pieces, so they are not disposed here.
  }

  /** Brings the 3D pieces in line with the server state. */
  private reconcile(view: GameView | null): void {
    this.shown = view;
    const target = new Map<string, PieceView>((view?.pieces ?? []).map((p) => [p.square, p]));

    for (const [square, actor] of [...this.actors]) {
      const t = target.get(square);
      if (!t || t.type !== actor.type || t.color !== actor.color || actor.set !== this.pieceSet) {
        this.removeActor(actor);
        this.actors.delete(square);
      }
    }
    for (const p of target.values()) {
      if (!this.actors.has(p.square)) {
        this.actors.set(p.square, this.createActor(p.square, p.type, p.color));
      }
    }
    for (const actor of this.graveyard) {
      this.removeActor(actor);
    }
    this.graveyard.length = 0;

    // Safety net: remove any piece group that is no longer in the logical map, so nothing can linger.
    const mapped = new Set([...this.actors.values()].map((a) => a.group));
    for (const child of [...this.pieceRoot.children]) {
      if (!mapped.has(child as THREE.Group)) {
        this.pieceRoot.remove(child);
      }
    }

    for (const [square, actor] of this.actors) {
      actor.locked = false;
      actor.square = square;
      actor.group.userData['square'] = square;
      actor.group.visible = true;
      actor.group.position.copy(squarePosition(square));
      actor.group.scale.setScalar(1);
    }
    this.animEnd = 0;
    this.busy = false;
    this.pump();
  }

  private drawHighlights(): void {
    for (const overlay of this.overlays.values()) {
      (overlay.material as THREE.MeshBasicMaterial).opacity = 0;
    }
    this.hintGroup.clear();
    const view = this.shown;
    if (!view) {
      return;
    }

    this.updateTrail(view.lastMove);
    if (view.lastMove) {
      this.tint(view.lastMove.from, 0xd9b44a, 0.3);
      this.tint(view.lastMove.to, 0xd9b44a, 0.4);
    }
    if (this.hint) {
      this.tint(this.hint.from, 0x6fb8ff, 0.35);
      this.tint(this.hint.to, 0x6fb8ff, 0.55);
    }
    if (view.inCheck) {
      const king = view.pieces.find((p) => p.type === 'k' && p.color === view.turn);
      if (king) {
        this.tint(king.square, 0xe04a3c, 0.6);
      }
    }
    if (this.selected) {
      this.tint(this.selected, 0x7fd18b, 0.45);
      const targets = view.legalMoves.filter((m) => m.startsWith(this.selected!));
      for (const uci of targets) {
        const to = uci.slice(2, 4);
        const pos = squarePosition(to);
        const isCapture = view.pieces.some((p) => p.square === to);
        const geo = isCapture ? new THREE.RingGeometry(0.34, 0.44, 40) : new THREE.CircleGeometry(0.18, 32);
        const mat = new THREE.MeshBasicMaterial({
          color: 0x2fd46a,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(pos.x, 0.03, pos.z);
        this.hintGroup.add(mesh);
      }
    }
  }

  /** A glowing arc from the last move's start to its end, so the move is easy to follow. */
  private updateTrail(move: MoveView | null): void {
    const key = move ? `${move.uci}|${this.gameId}` : '';
    if (key === this.trailKey) {
      return;
    }
    this.trailKey = key;
    if (this.trail) {
      this.scene.remove(this.trail);
      this.trail.geometry.dispose();
      (this.trail.material as THREE.Material).dispose();
      this.trail = null;
    }
    if (!move) {
      return;
    }
    const from = squarePosition(move.from);
    const to = squarePosition(move.to);
    const mid = new THREE.Vector3((from.x + to.x) / 2, 0.7, (from.z + to.z) / 2);
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(from.x, 0.08, from.z),
      mid,
      new THREE.Vector3(to.x, 0.08, to.z),
    );
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.55, depthWrite: false });
    this.trail = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.035, 6, false), mat);
    this.scene.add(this.trail);
  }

  /** Eases the orbit target toward a square and back, for a moment of emphasis on a capture or checkmate. */
  private pullIn(square: string, amount: number, start: number): void {
    const home = this.controls.target.clone();
    const dest = home.clone().lerp(squarePosition(square), amount);
    this.schedule(start, 520, (p) => {
      this.controls.target.lerpVectors(home, dest, Math.sin(p * Math.PI));
    }, linear);
  }

  private tint(square: string, color: number, opacity: number): void {
    let overlay = this.overlays.get(square);
    if (!overlay) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
      overlay = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      overlay.rotation.x = -Math.PI / 2;
      overlay.position.copy(squarePosition(square)).setY(0.01);
      this.scene.add(overlay);
      this.overlays.set(square, overlay);
    }
    const mat = overlay.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = opacity;
  }

  // ---------------------------------------------------------------------------
  // Scene setup, input and frame loop
  // ---------------------------------------------------------------------------

  private addLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xfff4e6, 0x2a1d14, 0.5));

    const key = new THREE.DirectionalLight(0xfff1dc, 2.0);
    key.position.set(5, 12, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -7;
    key.shadow.bias = -0.0004;
    key.shadow.radius = 4;
    this.scene.add(key);

    // Cool rim light from behind, separating the pieces from the dark background.
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.1);
    rim.position.set(-6, 7, -8);
    this.scene.add(rim);

  }

  /**
   * The room around the board: a warm backdrop, a polished table that runs out
   * under the fog, and a soft pool of light, so the board never floats in black.
   */
  private buildStudio(): void {
    this.tableMat = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0 });
    const table = new THREE.Mesh(new THREE.CircleGeometry(40, 96), this.tableMat);
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.4;
    table.receiveShadow = true;
    this.scene.add(table);

    this.poolMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), this.poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = -0.39;
    this.scene.add(pool);

    // A cone of light falling on the board from above. Its colour follows the piece finish.
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#ffe2b0') } },
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 5.4, 13, 48, 1, true), this.beamMat);
    beam.position.y = 6.5;
    this.scene.add(beam);

    // Dust motes drifting through the light.
    const count = 150;
    const positions = new Float32Array(count * 3);
    this.dustBase = new Float32Array(count * 3);
    this.dustPhase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 13;
      const y = 0.5 + Math.random() * 8;
      const z = (Math.random() - 0.5) * 11;
      this.dustBase.set([x, y, z], i * 3);
      positions.set([x, y, z], i * 3);
      this.dustPhase[i] = Math.random() * Math.PI * 2;
    }
    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dustMat = new THREE.PointsMaterial({
      size: 0.06,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.scene.add(new THREE.Points(this.dustGeo, this.dustMat));
  }

  /**
   * Repaints the room for the board finish (backdrop, table and light pool) and the
   * piece finish (beam and dust). Called whenever either one changes.
   */
  private applyRoom(): void {
    const room = this.theme.room;
    const light = PIECE_LIGHT[this.pieceSet as PieceFinish] ?? PIECE_LIGHT.ivory;

    const oldBackground = this.scene.background;
    if (oldBackground instanceof THREE.Texture) {
      oldBackground.dispose();
    }
    this.scene.background = this.radialTexture([
      [0, room.backA],
      [0.4, room.backB],
      [1, room.backC],
    ]);

    this.tableMat.map?.dispose();
    this.tableMat.map = this.radialTexture([
      [0, room.tableA],
      [0.5, room.tableB],
      [1, room.tableC],
    ]);
    this.tableMat.needsUpdate = true;

    this.poolMat.map?.dispose();
    this.poolMat.map = this.radialTexture([
      [0, withAlpha(room.pool, 0.9)],
      [0.5, withAlpha(room.pool, 0.25)],
      [1, withAlpha(room.pool, 0)],
    ]);
    this.poolMat.needsUpdate = true;

    this.beamMat.uniforms['uColor'].value.set(light.beam);
    this.dustMat.color.set(light.dust);
  }

  private radialTexture(stops: Array<[number, string]>): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [offset, color] of stops) {
      gradient.addColorStop(offset, color);
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildBoard(): void {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), this.boardMat);
    plane.rotation.x = -Math.PI / 2;
    plane.receiveShadow = true;
    this.scene.add(plane);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(8.7, 0.34, 8.7), this.frameMat);
    frame.position.y = -0.18;
    frame.castShadow = true;
    frame.receiveShadow = true;
    this.scene.add(frame);
  }

  /**
   * Which square is under the pointer. A click on a visible piece selects that
   * piece. Any other click maps to the board square the pointer points at.
   */
  private squareUnder(event: PointerEvent): string | null {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const pieceHits = this.raycaster.intersectObjects(this.pieceRoot.children, true);
    for (const hit of pieceHits) {
      let node: THREE.Object3D | null = hit.object;
      while (node && !node.userData['square']) {
        node = node.parent;
      }
      if (node) {
        return node.userData['square'] as string;
      }
    }

    const point = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.boardPlane, point)) {
      return null;
    }
    const file = Math.round(point.x + 3.5);
    const rank = Math.round(3.5 - point.z);
    if (file < 0 || file > 7 || rank < 0 || rank > 7) {
      return null;
    }
    return String.fromCharCode(97 + file) + (rank + 1);
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (this.busy) {
      return;
    }
    const square = this.squareUnder(event);
    if (square) {
      this.onSquare(square);
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const square = this.squareUnder(event);
    this.hovered = square;
    this.canvas.style.cursor = square && !this.busy ? 'pointer' : 'default';
  };

  private resize(): void {
    const parent = this.canvas.parentElement ?? this.canvas;
    const width = Math.max(1, parent.clientWidth);
    const height = Math.max(1, parent.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private readonly tick = (): void => {
    const now = performance.now();

    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tween = this.tweens[i];
      if (now < tween.start) {
        continue;
      }
      const p = Math.min(1, (now - tween.start) / Math.max(1, tween.end - tween.start));
      tween.step(p);
      if (p >= 1) {
        this.tweens.splice(i, 1);
      }
    }

    if (this.busy && this.tweens.length === 0 && now >= this.animEnd) {
      // The batch has landed. Report it before reconciling, so the UI and the board stay in order.
      // reconcile() clears `busy` and starts the next queued batch, if there is one.
      const landed = this.current;
      if (landed) {
        this.onSettled(landed);
        this.reconcile(landed);
        this.drawHighlights();
      } else {
        this.busy = false;
      }
    }

    // Idle pieces ease up when hovered or selected, with a faint breathing bob.
    const t = now / 1000;
    for (const actor of this.actors.values()) {
      if (actor.locked) {
        continue;
      }
      const hoverTarget =
        actor.square === this.selected ? 0.22 : actor.square === this.hovered && !this.busy ? 0.08 : 0;
      actor.lift += (hoverTarget - actor.lift) * 0.14;
      actor.group.position.y = actor.lift + Math.sin(t * 1.5 + actor.phase) * 0.006;
    }

    // Contact shadows follow their pieces and shrink as they lift; the halo pulses under the selection.
    for (const actor of this.actors.values()) {
      actor.shadow.position.x = actor.group.position.x;
      actor.shadow.position.z = actor.group.position.z;
      actor.shadow.scale.setScalar(1 + 0.3 * Math.min(1, Math.max(0, actor.group.position.y)));
    }
    const selectedActor = this.selected ? this.actors.get(this.selected) : undefined;
    if (selectedActor && !this.busy) {
      this.halo.visible = true;
      this.halo.position.set(selectedActor.group.position.x, 0.02, selectedActor.group.position.z);
      this.halo.scale.setScalar(1 + 0.06 * Math.sin(now / 180));
    } else {
      this.halo.visible = false;
    }

    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.12;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.12;
      this.shake = Math.max(0, this.shake - 0.012);
    }

    // Camera swoop: from high above down to the playing angle when a game starts.
    if (this.introStart >= 0) {
      const p = Math.min(1, (now - this.introStart) / INTRO_MS);
      const eased = 1 - Math.pow(1 - p, 3);
      this.camera.position.lerpVectors(INTRO_FROM, this.homeCamera, eased);
      if (p >= 1) {
        this.introStart = -1;
      }
    }

    // Dust motes drift slowly through the light.
    if (this.dustGeo) {
      const attr = this.dustGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < this.dustPhase.length; i++) {
        const k = i * 3;
        arr[k] = this.dustBase[k] + Math.sin(now / 2600 + this.dustPhase[i]) * 0.35;
        arr[k + 1] = this.dustBase[k + 1] + Math.sin(now / 1700 + this.dustPhase[i] * 1.7) * 0.25;
        arr[k + 2] = this.dustBase[k + 2] + Math.cos(now / 3100 + this.dustPhase[i]) * 0.35;
      }
      attr.needsUpdate = true;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };
}
