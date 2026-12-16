import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { BoardScene } from './board-scene';
import { launchConfetti } from './confetti';
import { BOARD_THEMES, BoardThemeName, PIECE_LIGHT, PieceFinish } from './board-themes';
import { PIECE_SETS, PieceSetName } from './pieces';
import { BotDifficulty, CapturedPiece, GameView, Hint, Side } from './chess.models';
import { GameMode, GameService } from './game.service';

/** Ratings offered for bots, from beginner to master. */
export const BOT_RATINGS = [600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600];
export const BOT_DIFFICULTIES: { value: BotDifficulty; label: string }[] = [
  { value: 'EASY', label: 'Easy' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HARD', label: 'Hard' },
];
export const BOT_SPEEDS = [
  { label: 'Slow', ms: 1600 },
  { label: 'Normal', ms: 900 },
  { label: 'Fast', ms: 400 },
];
/** Levels for a game against the computer. */
export const AI_LEVELS: { value: BotDifficulty; label: string; hint: string }[] = [
  { value: 'EASY', label: 'Easy', hint: 'Makes mistakes' },
  { value: 'MEDIUM', label: 'Medium', hint: 'Club player' },
  { value: 'HARD', label: 'Hard', hint: 'Searches deepest' },
];

interface TimeControl {
  /** Minutes and increment, such as "3+2". */
  label: string;
  name: string;
  minutes: number;
  increment: number;
}

export const TIME_CONTROLS: TimeControl[] = [
  { label: 'No clock', name: 'Relaxed', minutes: 0, increment: 0 },
  { label: '1+0', name: 'Bullet', minutes: 1, increment: 0 },
  { label: '3+2', name: 'Blitz', minutes: 3, increment: 2 },
  { label: '10+0', name: 'Rapid', minutes: 10, increment: 0 },
];

const MAX_HINTS = 3;
const STATS_KEY = 'royal-gambit.stats';
const UNLOCK_KEY = 'royal-gambit.achievements';

interface Achievement {
  id: string;
  title: string;
  text: string;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-blood', title: 'First blood', text: 'Capture a piece.' },
  { id: 'check', title: 'Check!', text: 'Give check.' },
  { id: 'castle', title: 'Safe king', text: 'Castle.' },
  { id: 'promote', title: 'Crowned', text: 'Promote a pawn.' },
  { id: 'first-win', title: 'First victory', text: 'Win a game against the computer.' },
  { id: 'beat-medium', title: 'Club champion', text: 'Beat the Medium computer or stronger.' },
  { id: 'beat-hard', title: 'Grandmaster', text: 'Beat the Hard computer.' },
  { id: 'mate', title: 'Checkmate', text: 'Win by checkmate.' },
  { id: 'clock', title: 'Against the clock', text: 'Win a timed game.' },
  { id: 'streak3', title: 'On a roll', text: 'Win three games in a row.' },
];

interface Stats {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  bestStreak: number;
}

interface ClockAnchor {
  white: number;
  black: number;
  running: Side | null;
  /** performance.now() when the server state arrived. */
  at: number;
}

interface Toast {
  id: number;
  title: string;
  body: string;
}

interface MoveRow {
  number: number;
  white: string;
  black: string;
}

const EMPTY_STATS: Stats = { played: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0 };

function loadStats(): Stats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    return raw ? { ...EMPTY_STATS, ...JSON.parse(raw) } : { ...EMPTY_STATS };
  } catch {
    return { ...EMPTY_STATS };
  }
}

function loadUnlocked(): string[] {
  try {
    const raw = localStorage.getItem(UNLOCK_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing can refuse storage. The game still works without it.
  }
}

function isOver(v: GameView | null | undefined): boolean {
  return (
    !!v &&
    (v.status === 'CHECKMATE' ||
      v.status === 'STALEMATE' ||
      v.status === 'DRAW_FIFTY_MOVE' ||
      v.status === 'RESIGNED' ||
      v.status === 'TIMEOUT')
  );
}

function levelName(computerLevel: string | null): string {
  return computerLevel?.split(' · ').pop() ?? '';
}

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnDestroy {
  @ViewChild('stage', { static: true }) private stage!: ElementRef<HTMLCanvasElement>;

  private readonly games = inject(GameService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private scene: BoardScene | null = null;
  private socket: WebSocket | null = null;
  private socketGameId: string | null = null;
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private resignTimer: ReturnType<typeof setTimeout> | null = null;
  /** The game whose result has already been counted in the record. */
  private recordedFor = '';
  private nextToastId = 1;

  readonly view = signal<GameView | null>(null);
  readonly selected = signal<string | null>(null);
  readonly mode = signal<GameMode>('HUMAN_VS_AI');
  readonly error = signal<string | null>(null);
  readonly live = signal(false);
  readonly copied = signal(false);
  readonly boardTheme = signal<BoardThemeName>('walnut');
  readonly boardThemes = BOARD_THEMES;
  readonly botPanelOpen = signal(false);
  /** A pending promotion: the from and to squares and the legal promotion moves. */
  readonly promotion = signal<{ from: string; to: string; options: { uci: string; piece: string }[] } | null>(null);
  readonly promotionNames: Record<string, string> = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };
  readonly whiteRating = signal(1000);
  readonly whiteDifficulty = signal<BotDifficulty>('EASY');
  readonly blackRating = signal(1800);
  readonly blackDifficulty = signal<BotDifficulty>('HARD');
  readonly botSpeed = signal(900);
  readonly ratings = BOT_RATINGS;
  readonly difficulties = BOT_DIFFICULTIES;
  readonly speeds = BOT_SPEEDS;
  readonly isBotGame = computed(() => this.view()?.mode === 'BOT_VS_BOT');
  readonly pieceSet = signal<PieceSetName>('ivory');
  readonly pieceSets = PIECE_SETS;
  /** How strong the computer is in a game against one human. */
  readonly aiDifficulty = signal<BotDifficulty>('MEDIUM');
  readonly aiLevels = AI_LEVELS;
  readonly timeControls = TIME_CONTROLS;
  readonly timeControl = signal<TimeControl>(TIME_CONTROLS[0]);
  /** True from the moment a move is sent until the computer's reply has landed on the board. */
  readonly thinking = signal(false);
  readonly hintsLeft = signal(MAX_HINTS);
  readonly resignArmed = signal(false);
  readonly clockNow = signal(performance.now());
  readonly clockAnchor = signal<ClockAnchor | null>(null);
  readonly stats = signal<Stats>(loadStats());
  readonly unlocked = signal<string[]>(loadUnlocked());
  readonly toasts = signal<Toast[]>([]);

  readonly achievementList = computed(() =>
    ACHIEVEMENTS.map((a) => ({ ...a, unlocked: this.unlocked().includes(a.id) })),
  );
  readonly unlockedCount = computed(() => this.achievementList().filter((a) => a.unlocked).length);
  readonly winRate = computed(() => {
    const s = this.stats();
    const games = s.wins + s.losses + s.draws;
    return games === 0 ? 0 : Math.round((100 * s.wins) / games);
  });

  readonly gameOver = computed(() => isOver(this.view()));
  readonly canTakeBack = computed(() => !!this.view()?.canTakeBack && !this.thinking());
  readonly canResign = computed(() => {
    const v = this.view();
    return !!v && v.mode !== 'BOT_VS_BOT' && !isOver(v);
  });
  readonly canHint = computed(() => {
    const v = this.view();
    return !!v && v.mode !== 'BOT_VS_BOT' && !isOver(v) && this.hintsLeft() > 0 && !this.thinking();
  });

  readonly clockLive = computed(() => this.clockAnchor() !== null);
  readonly clockRunning = computed(() => this.clockAnchor()?.running ?? null);
  readonly whiteLeft = computed(() => this.timeLeft('WHITE'));
  readonly blackLeft = computed(() => this.timeLeft('BLACK'));

  readonly statusText = computed(() => {
    const v = this.view();
    if (!v) {
      return 'Loading…';
    }
    const side = v.turn === 'WHITE' ? 'White' : 'Black';
    switch (v.status) {
      case 'CHECKMATE':
        return `Checkmate. ${this.winLine(v)}.`;
      case 'STALEMATE':
        return 'Stalemate. Draw.';
      case 'DRAW_FIFTY_MOVE':
        return 'Draw by the fifty-move rule.';
      case 'RESIGNED':
        return `${this.winLine(v)} by resignation.`;
      case 'TIMEOUT':
        return `${this.winLine(v)} on time.`;
      case 'CHECK':
        return `${side} is in check.`;
      default:
        return `${side} to move.`;
    }
  });

  readonly moveRows = computed<MoveRow[]>(() => {
    const history = this.view()?.history ?? [];
    const rows: MoveRow[] = [];
    for (let i = 0; i < history.length; i += 2) {
      rows.push({ number: i / 2 + 1, white: history[i], black: history[i + 1] ?? '' });
    }
    return rows;
  });

  /** Pieces each side has taken, and the material count. Positive `lead` means White is ahead. */
  readonly capturedByWhite = computed(() => (this.view()?.captured ?? []).filter((c) => c.color === 'BLACK'));
  readonly capturedByBlack = computed(() => (this.view()?.captured ?? []).filter((c) => c.color === 'WHITE'));
  readonly material = computed(() => {
    const points: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
    const sum = (list: CapturedPiece[]) => list.reduce((total, c) => total + (points[c.type] ?? 0), 0);
    const white = sum(this.capturedByWhite());
    const black = sum(this.capturedByBlack());
    return { white, black, lead: white - black };
  });
  readonly materialText = computed(() => {
    const lead = this.material().lead;
    if (lead === 0) {
      return 'Material is even';
    }
    return lead > 0 ? `White ahead by ${lead}` : `Black ahead by ${-lead}`;
  });

  /** The level's name without its rating, such as "Medium". */
  readonly computerLevelName = computed(() => levelName(this.view()?.computerLevel ?? null) || 'Medium');

  /** The end-of-game card is shown for the current game until it is closed. */
  readonly endDismissed = signal(false);
  readonly showEnd = computed(() => this.gameOver() && !this.endDismissed());
  readonly endTitle = computed(() => {
    const v = this.view();
    if (!v) {
      return '';
    }
    if (v.mode === 'HUMAN_VS_AI') {
      if (v.winner === 'WHITE') {
        return 'Victory';
      }
      return v.winner === 'BLACK' ? 'Defeat' : 'Draw';
    }
    return v.winner ? `${v.winner === 'WHITE' ? 'White' : 'Black'} wins` : 'Draw';
  });
  readonly endSubtitle = computed(() => {
    const v = this.view();
    if (!v) {
      return '';
    }
    switch (v.status) {
      case 'CHECKMATE':
        return `Checkmate in ${v.history.length} half-moves.`;
      case 'RESIGNED':
        return 'The game was resigned.';
      case 'TIMEOUT':
        return 'A player ran out of time.';
      case 'STALEMATE':
        return 'Stalemate. Neither side can move.';
      default:
        return 'Fifty moves without a capture or a pawn move.';
    }
  });

  readonly inviteUrl = computed(() => {
    const v = this.view();
    return v ? `${location.origin}${location.pathname}?game=${v.id}` : '';
  });

  constructor() {
    afterNextRender(() => this.start());
  }

  ngOnDestroy(): void {
    this.socket?.close();
    this.scene?.dispose();
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
    }
    if (this.resignTimer) {
      clearTimeout(this.resignTimer);
    }
  }

  /** Keyboard shortcuts: N new game, H hint, U take back, R resign, Esc cancels a selection. */
  @HostListener('window:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) {
      return;
    }
    switch (event.key.toLowerCase()) {
      case 'n':
        this.playAgain();
        break;
      case 'h':
        this.hint();
        break;
      case 'u':
        this.takeBack();
        break;
      case 'r':
        this.resign();
        break;
      case 'escape':
        this.cancelPromotion();
        this.select(null);
        break;
    }
  }

  newGame(mode: GameMode): void {
    this.mode.set(mode);
    this.resetRound();
    const clock = this.timeControl();
    this.games
      .create(mode, {
        aiDifficulty: this.aiDifficulty(),
        clockMinutes: clock.minutes,
        clockIncrementSeconds: clock.increment,
      })
      .subscribe({
        next: (v) => this.adopt(v),
        error: () => this.error.set('Could not reach the game server. Is the Spring Boot app running on port 8080?'),
      });
  }

  /** Starts a fresh game with the same kind of opponent as the last one. */
  playAgain(): void {
    this.endDismissed.set(false);
    if (this.isBotGame()) {
      this.startBotGame();
    } else {
      this.newGame(this.mode() === 'HUMAN_VS_HUMAN' ? 'HUMAN_VS_HUMAN' : 'HUMAN_VS_AI');
    }
  }

  dismissEnd(): void {
    this.endDismissed.set(true);
  }

  copyInvite(): void {
    navigator.clipboard?.writeText(this.inviteUrl());
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  /** Sets the computer's level. Choosing a level starts a fresh game against it. */
  setAiDifficulty(level: BotDifficulty): void {
    this.aiDifficulty.set(level);
    this.newGame('HUMAN_VS_AI');
  }

  /** Sets the clock. Choosing one starts a fresh game with it. */
  setTimeControl(control: TimeControl): void {
    this.timeControl.set(control);
    if (!this.isBotGame()) {
      this.newGame(this.mode() === 'HUMAN_VS_HUMAN' ? 'HUMAN_VS_HUMAN' : 'HUMAN_VS_AI');
    }
  }

  /** The glow inside a card follows the pointer. */
  spotlight(event: PointerEvent): void {
    const card = (event.target as HTMLElement | null)?.closest<HTMLElement>('.card');
    if (!card) {
      return;
    }
    const box = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${event.clientX - box.left}px`);
    card.style.setProperty('--my', `${event.clientY - box.top}px`);
  }

  /** Handles a click on a square: select a piece, or move the selected piece to a legal target. */
  private onSquare(square: string): void {
    const v = this.view();
    if (!v || !this.scene || this.scene.isBusy() || this.gameOver() || v.mode === 'BOT_VS_BOT') {
      return;
    }

    const from = this.selected();
    if (from && v.legalMoves.some((m) => m.startsWith(from) && m.slice(2, 4) === square)) {
      this.makeMove(from, square);
      return;
    }
    if (from === square) {
      this.select(null);
      return;
    }

    const piece = v.pieces.find((p) => p.square === square);
    const humanCanMove = v.mode === 'HUMAN_VS_HUMAN' || v.turn === 'WHITE';
    if (piece && piece.color === v.turn && humanCanMove) {
      this.select(square);
    } else {
      this.select(null);
    }
  }

  private select(square: string | null): void {
    this.selected.set(square);
    this.scene?.setSelection(square);
  }

  private makeMove(from: string, to: string): void {
    const v = this.view();
    if (!v) {
      return;
    }
    const options = v.legalMoves.filter((m) => m.startsWith(from) && m.slice(2, 4) === to);
    if (options.length > 1) {
      // Promotion: let the player choose the piece.
      this.promotion.set({ from, to, options: options.map((m) => ({ uci: m, piece: m.slice(4) })) });
      this.select(null);
      return;
    }
    this.select(null);
    this.sendMove(v.id, options[0]);
  }

  /** Completes a promotion with the piece the player picked. */
  choosePromotion(uci: string): void {
    const v = this.view();
    this.promotion.set(null);
    if (v) {
      this.sendMove(v.id, uci);
    }
  }

  cancelPromotion(): void {
    this.promotion.set(null);
  }

  private sendMove(gameId: string, uci: string): void {
    this.thinking.set(this.view()?.mode === 'HUMAN_VS_AI');
    this.games.move(gameId, uci).subscribe({
      next: (r) => this.adopt(r),
      error: (e) => {
        this.thinking.set(false);
        this.error.set(e.error?.error ?? 'That move was rejected.');
      },
    });
  }

  /** Asks the hint engine for a move. Three hints per game. */
  hint(): void {
    const v = this.view();
    if (!v || !this.canHint()) {
      return;
    }
    this.games.hint(v.id).subscribe({
      next: (h: Hint) => {
        this.scene?.setHint({ from: h.from, to: h.to });
        this.hintsLeft.update((n) => n - 1);
        this.toast('Hint', `Look at ${h.from} to ${h.to}.`);
      },
      error: (e) => this.toast('No hint', e.error?.error ?? 'Could not find a hint.'),
    });
  }

  /** Undoes the last move and the computer's reply, in untimed games against the computer. */
  takeBack(): void {
    const v = this.view();
    if (!v || !this.canTakeBack() || this.scene?.isBusy()) {
      return;
    }
    this.games.takeBack(v.id).subscribe({
      next: (r) => {
        this.select(null);
        this.scene?.setHint(null);
        this.scene?.snap(r);
        this.toast('Took back', 'Your move and the reply are undone.');
      },
      error: (e) => this.error.set(e.error?.error ?? 'Could not take the move back.'),
    });
  }

  /** The first press asks for confirmation. A second press within three seconds resigns. */
  resign(): void {
    const v = this.view();
    if (!v || !this.canResign()) {
      return;
    }
    if (!this.resignArmed()) {
      this.resignArmed.set(true);
      this.resignTimer = setTimeout(() => this.resignArmed.set(false), 3000);
      return;
    }
    this.resignArmed.set(false);
    if (this.resignTimer) {
      clearTimeout(this.resignTimer);
    }
    this.games.resign(v.id).subscribe({
      next: (r) => this.adopt(r),
      error: (e) => this.error.set(e.error?.error ?? 'Could not resign.'),
    });
  }

  setTheme(theme: BoardThemeName): void {
    this.boardTheme.set(theme);
    this.scene?.setTheme(theme);
    this.applyPalette();
  }

  setPieceSet(set: PieceSetName): void {
    this.pieceSet.set(set);
    this.scene?.setPieceSet(set);
    this.applyPalette();
  }

  /** Opens the bot panel and starts a bot-vs-bot game with the chosen settings. */
  startBotGame(): void {
    this.botPanelOpen.set(true);
    this.mode.set('BOT_VS_BOT');
    this.resetRound();
    this.games
      .createBotGame({
        whiteRating: this.whiteRating(),
        whiteDifficulty: this.whiteDifficulty(),
        blackRating: this.blackRating(),
        blackDifficulty: this.blackDifficulty(),
        moveDelayMs: this.botSpeed(),
      })
      .subscribe({
        next: (v) => this.adopt(v),
        error: (e) => this.error.set(e.error?.error ?? 'Could not start the bot game.'),
      });
  }

  togglePause(): void {
    const v = this.view();
    if (!v || v.mode !== 'BOT_VS_BOT') {
      return;
    }
    this.games.setPaused(v.id, !v.paused).subscribe({
      next: (r) => this.adopt(r),
      error: (e) => this.error.set(e.error?.error ?? 'Could not change the pause state.'),
    });
  }

  changeSpeed(ms: number): void {
    this.botSpeed.set(ms);
    const v = this.view();
    if (!v || v.mode !== 'BOT_VS_BOT') {
      return;
    }
    this.games.setSpeed(v.id, ms).subscribe({
      next: (r) => this.adopt(r),
      error: (e) => this.error.set(e.error?.error ?? 'Could not change the speed.'),
    });
  }

  /** Winner's side as the player sees it, for example "You win" or "Computer wins". */
  private winLine(v: GameView): string {
    if (v.mode === 'HUMAN_VS_AI') {
      return v.winner === 'WHITE' ? 'You win' : 'Computer wins';
    }
    return `${v.winner === 'WHITE' ? 'White' : 'Black'} wins`;
  }

  private timeLeft(side: Side): number {
    const anchor = this.clockAnchor();
    if (!anchor) {
      return 0;
    }
    let left = side === 'WHITE' ? anchor.white : anchor.black;
    if (anchor.running === side) {
      left -= this.clockNow() - anchor.at;
    }
    return Math.max(0, left);
  }

  /** m:ss, or m:ss.t under ten seconds. */
  formatClock(ms: number): string {
    const total = Math.max(0, ms);
    const minutes = Math.floor(total / 60000);
    const seconds = String(Math.floor((total % 60000) / 1000)).padStart(2, '0');
    if (total < 10000) {
      return `${minutes}:${seconds}.${Math.floor((total % 1000) / 100)}`;
    }
    return `${minutes}:${seconds}`;
  }

  glyph(piece: { color: string; type: string }): string {
    return GLYPHS[piece.color]?.[piece.type] ?? '';
  }

  private start(): void {
    this.scene = new BoardScene(
      this.stage.nativeElement,
      (sq) => this.onSquare(sq),
      // The board reports each state once its moves have landed; the UI follows it from there.
      (v) => this.present(v),
    );
    this.scene.setTheme(this.boardTheme());
    this.applyPalette();
    this.clockTimer = setInterval(() => this.clockNow.set(performance.now()), 200);

    const requested = new URLSearchParams(location.search).get('game');
    if (requested) {
      this.games.get(requested).subscribe({
        next: (v) => this.adopt(v),
        error: () => this.newGame('HUMAN_VS_AI'),
      });
    } else {
      this.newGame('HUMAN_VS_AI');
    }
  }

  /** Repaints the page for the board and piece finish the player chose. */
  private applyPalette(): void {
    const theme = BOARD_THEMES.find((t) => t.name === this.boardTheme()) ?? BOARD_THEMES[0];
    const piece = PIECE_LIGHT[this.pieceSet() as PieceFinish];
    const style = this.host.nativeElement.style;
    style.setProperty('--room-a', theme.room.backA);
    style.setProperty('--room-b', theme.room.backB);
    style.setProperty('--room-c', theme.room.backC);
    style.setProperty('--aurora', theme.room.aurora);
    style.setProperty('--accent', piece?.accent ?? theme.room.accent);
    style.setProperty('--accent-hi', piece?.accent ? '#fbe7a6' : theme.room.accentHi);
    style.setProperty('--accent-rgb', piece?.accentRgb ?? theme.room.accentRgb);
  }

  /** Clears per-game state when a new game starts. */
  private resetRound(): void {
    this.hintsLeft.set(MAX_HINTS);
    this.resignArmed.set(false);
    if (this.resignTimer) {
      clearTimeout(this.resignTimer);
    }
  }

  /**
   * Accepts a server state from REST or WebSocket. The board animates any new moves first,
   * and the UI shows the state only when those moves have landed. Stale states are ignored.
   */
  private adopt(v: GameView): void {
    const shown = this.view();
    if (shown?.id === v.id && v.history.length < shown.history.length) {
      return;
    }
    history.replaceState(null, '', `?game=${v.id}`);
    if (this.socketGameId !== v.id) {
      this.connect(v.id);
    }
    if (this.scene) {
      this.scene.applyView(v);
    } else {
      this.present(v);
    }
  }

  /** Shows a state on screen. Called once the board is showing the moves that produced it. */
  private present(v: GameView): void {
    const current = this.view();
    const sameGame = current?.id === v.id;
    const advanced = !sameGame || v.history.length > current!.history.length;
    const becameOver = isOver(v) && !(sameGame && isOver(current));

    this.view.set(v);
    this.mode.set(v.mode as GameMode);
    this.error.set(null);
    this.thinking.set(false);
    this.clockAnchor.set(
      v.whiteClockMs === null
        ? null
        : {
            white: v.whiteClockMs,
            black: v.blackClockMs ?? 0,
            running: isOver(v) ? null : v.clockRunning,
            at: performance.now(),
          },
    );

    if (advanced) {
      this.select(null);
      this.scene?.setHint(null);
      this.resignArmed.set(false);
      this.checkMoveAchievements(v);
    }
    if (becameOver) {
      this.endDismissed.set(false);
      this.recordResult(v);
      if (v.status === 'CHECKMATE') {
        setTimeout(() => launchConfetti(), 300);
      }
    }
  }

  /** Counts a finished game against the computer in the record, once. */
  private recordResult(v: GameView): void {
    if (v.mode !== 'HUMAN_VS_AI' || this.recordedFor === v.id) {
      return;
    }
    this.recordedFor = v.id;

    const s = { ...this.stats() };
    s.played += 1;
    if (v.winner === 'WHITE') {
      s.wins += 1;
      s.streak += 1;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
    } else if (v.winner === 'BLACK') {
      s.losses += 1;
      s.streak = 0;
    } else {
      s.draws += 1;
      s.streak = 0;
    }
    this.stats.set(s);
    save(STATS_KEY, s);

    if (v.winner === 'WHITE') {
      const level = levelName(v.computerLevel);
      this.grant('first-win');
      if (level === 'Medium' || level === 'Hard') {
        this.grant('beat-medium');
      }
      if (level === 'Hard') {
        this.grant('beat-hard');
      }
      if (v.status === 'CHECKMATE') {
        this.grant('mate');
      }
      if (v.whiteClockMs !== null) {
        this.grant('clock');
      }
      if (s.streak >= 3) {
        this.grant('streak3');
      }
    }
  }

  /** Achievements that come from a single move or position. */
  private checkMoveAchievements(v: GameView): void {
    if (v.captured.length > 0) {
      this.grant('first-blood');
    }
    if (v.status === 'CHECK') {
      this.grant('check');
    }
    if (v.lastMove?.castle) {
      this.grant('castle');
    }
    if (v.lastMove?.promotion) {
      this.grant('promote');
    }
  }

  private grant(id: string): void {
    if (this.unlocked().includes(id)) {
      return;
    }
    const achievement = ACHIEVEMENTS.find((a) => a.id === id);
    if (!achievement) {
      return;
    }
    const next = [...this.unlocked(), id];
    this.unlocked.set(next);
    save(UNLOCK_KEY, next);
    this.toast('Achievement unlocked', achievement.title);
  }

  /** A short message in the corner. It goes away by itself. */
  private toast(title: string, body: string): void {
    const id = this.nextToastId++;
    this.toasts.update((list) => [...list, { id, title, body }].slice(-3));
    setTimeout(() => this.toasts.update((list) => list.filter((t) => t.id !== id)), 4200);
  }

  private connect(id: string): void {
    this.socket?.close();
    this.socketGameId = id;
    this.socket = this.games.watch(
      id,
      (v) => this.adopt(v),
      (open) => this.live.set(open),
    );
  }
}

const GLYPHS: Record<string, Record<string, string>> = {
  WHITE: { p: '♙', n: '♘', b: '♗', r: '♖', q: '♕', k: '♔' },
  BLACK: { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' },
};
