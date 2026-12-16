package dev.prathamesh.chess.ai;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Random;

import dev.prathamesh.chess.engine.Board;
import dev.prathamesh.chess.engine.Color;
import dev.prathamesh.chess.engine.Move;
import dev.prathamesh.chess.engine.Piece;
import dev.prathamesh.chess.engine.PieceType;
import dev.prathamesh.chess.engine.Squares;

/**
 * Built-in bot with a playing strength set by a rating and a difficulty.
 *
 * <ul>
 *   <li>Rating sets how many moves ahead the bot searches (1 to 4 plies of alpha-beta).</li>
 *   <li>Difficulty sets how often a bot plays a random legal move instead of its best. Lower
 *       ratings blunder more often; ratings above about 2200 never blunder on purpose.</li>
 * </ul>
 */
public final class BotEngine {

    public enum Difficulty { EASY, MEDIUM, HARD }

    public record Config(int rating, Difficulty difficulty) {
        public Config {
            if (rating < 400 || rating > 2800) {
                throw new IllegalArgumentException("Rating must be between 400 and 2800");
            }
            if (difficulty == null) {
                throw new IllegalArgumentException("Difficulty is required");
            }
        }

        public String describe() {
            return rating + " · " + switch (difficulty) {
                case EASY -> "Easy";
                case MEDIUM -> "Medium";
                case HARD -> "Hard";
            };
        }
    }

    private static final int INF = 1_000_000;
    private static final int MATE = 100_000;

    private final Random random;

    public BotEngine() {
        this(new Random());
    }

    public BotEngine(Random random) {
        this.random = random;
    }

    /** Search depth in plies for a rating. */
    public static int depthFor(int rating) {
        if (rating < 1000) {
            return 1;
        }
        if (rating < 1500) {
            return 2;
        }
        if (rating < 2000) {
            return 3;
        }
        return 4;
    }

    /** Chance of playing a random legal move instead of the best one. */
    public static double blunderChance(Config config) {
        double base = switch (config.difficulty()) {
            case EASY -> 0.35;
            case MEDIUM -> 0.12;
            case HARD -> 0.0;
        };
        // Stronger ratings blunder less; ratings near 2200 and above almost never do.
        double strength = Math.max(0.0, Math.min(1.0, (2200 - config.rating()) / 1400.0));
        return base * strength;
    }

    /** Picks the bot's move for the side to move, in UCI notation. */
    public Optional<String> choose(Board board, Config config) {
        List<Move> moves = board.legalMoves();
        if (moves.isEmpty()) {
            return Optional.empty();
        }
        if (random.nextDouble() < blunderChance(config)) {
            return Optional.of(moves.get(random.nextInt(moves.size())).uci());
        }

        int depth = depthFor(config.rating());
        int alpha = -INF;
        List<Move> best = new ArrayList<>();
        for (Move move : moves) {
            Board next = board.copy();
            next.apply(move);
            int score = -negamax(next, depth - 1, -INF, -alpha);
            if (score > alpha) {
                alpha = score;
                best.clear();
                best.add(move);
            } else if (score == alpha) {
                best.add(move);
            }
        }
        return Optional.of(best.get(random.nextInt(best.size())).uci());
    }

    private int negamax(Board board, int remaining, int alpha, int beta) {
        if (remaining == 0) {
            return evaluate(board);
        }
        List<Move> moves = board.legalMoves();
        if (moves.isEmpty()) {
            return board.isInCheck(board.turn()) ? -MATE - remaining : 0;
        }
        for (Move move : moves) {
            Board next = board.copy();
            next.apply(move);
            int score = -negamax(next, remaining - 1, -beta, -alpha);
            if (score >= beta) {
                return score;
            }
            if (score > alpha) {
                alpha = score;
            }
        }
        return alpha;
    }

    /** Material plus a small positional bonus, from the side to move's point of view. */
    static int evaluate(Board board) {
        int score = 0;
        for (int sq = 0; sq < 64; sq++) {
            Piece p = board.piece(sq);
            if (p == null) {
                continue;
            }
            int value = material(p.type()) + position(p, sq);
            score += p.color() == board.turn() ? value : -value;
        }
        return score;
    }

    private static int material(PieceType type) {
        return switch (type) {
            case PAWN -> 100;
            case KNIGHT -> 320;
            case BISHOP -> 330;
            case ROOK -> 500;
            case QUEEN -> 900;
            case KING -> 0;
        };
    }

    /** Rewards central, advanced pieces. Kept simple: it steers play without a full table. */
    private static int position(Piece p, int sq) {
        int file = Squares.file(sq);
        int rank = Squares.rank(sq);
        int centre = 3 - Math.abs(2 * file - 7) / 2 - Math.abs(2 * rank - 7) / 2;
        int advance = p.color() == Color.WHITE ? rank : 7 - rank;
        return switch (p.type()) {
            case PAWN -> advance * 6 + centre * 2;
            case KNIGHT, BISHOP -> centre * 8;
            case ROOK -> advance * 2;
            case QUEEN -> centre * 2;
            case KING -> 0;
        };
    }
}
