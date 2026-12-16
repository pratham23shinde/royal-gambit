/** Mirrors dev.prathamesh.chess.game.GameView on the server. */
export type Side = 'WHITE' | 'BLACK';

export interface PieceView {
  square: string;
  color: Side;
  /** Lowercase piece letter: p n b r q k. */
  type: string;
}

export interface MoveView {
  uci: string;
  from: string;
  to: string;
  /** Moving piece letter; a promoting pawn is reported as 'p'. */
  piece: string;
  captured: string | null;
  capturedSquare: string | null;
  castle: boolean;
  enPassant: boolean;
  promotion: string | null;
}

export interface GameView {
  id: string;
  mode: 'HUMAN_VS_HUMAN' | 'HUMAN_VS_AI' | 'BOT_VS_BOT';
  turn: Side;
  status: 'ACTIVE' | 'CHECK' | 'CHECKMATE' | 'STALEMATE' | 'DRAW_FIFTY_MOVE' | 'RESIGNED' | 'TIMEOUT';
  inCheck: boolean;
  pieces: PieceView[];
  legalMoves: string[];
  history: string[];
  lastMove: MoveView | null;
  playedMoves: MoveView[];
  aiEngine: string | null;
  /** Bot descriptions such as "1400 · Hard", set in bot-vs-bot games only. */
  whiteBot: string | null;
  blackBot: string | null;
  paused: boolean;
  moveDelayMs: number;
  /** Pieces taken so far, in the order they were taken. `color` is the colour of the taken piece. */
  captured: CapturedPiece[];
  /** The computer's level, such as "1400 · Medium", in games against the computer. */
  computerLevel: string | null;
  /** WHITE or BLACK once the game is decided, otherwise null. */
  winner: Side | null;
  /** Remaining time for each side in timed games, otherwise null. */
  whiteClockMs: number | null;
  blackClockMs: number | null;
  /** The side whose clock is running, or null. */
  clockRunning: Side | null;
  clockIncrementMs: number | null;
  /** True when the human can take back the last move (untimed games against the computer). */
  canTakeBack: boolean;
}

export interface Hint {
  uci: string;
  from: string;
  to: string;
}

export interface CapturedPiece {
  color: Side;
  /** Lowercase piece letter: p n b r q. */
  type: string;
}

export type BotDifficulty = 'EASY' | 'MEDIUM' | 'HARD';

export interface BotSetup {
  whiteRating: number;
  whiteDifficulty: BotDifficulty;
  blackRating: number;
  blackDifficulty: BotDifficulty;
  moveDelayMs: number;
}
