package dev.prathamesh.chess.ai;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Random;

import dev.prathamesh.chess.engine.Board;
import dev.prathamesh.chess.engine.Move;
import dev.prathamesh.chess.engine.Piece;
import dev.prathamesh.chess.engine.PieceType;

/**
 * Built-in fallback engine: negamax with alpha-beta pruning over material balance.
 * Used when no Stockfish binary is configured or available.
 */
public final class MaterialAi {

    private static final int INF = 1_000_000;
    private static final int MATE = 100_000;

    private final int depth;
    private final Random random = new Random();

    public MaterialAi(int depth) {
        this.depth = depth;
    }

    public Optional<String> bestMove(Board board) {
        List<Move> root = board.legalMoves();
        if (root.isEmpty()) {
            return Optional.empty();
        }
        int alpha = -INF;
        List<Move> best = new ArrayList<>();
        for (Move move : root) {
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

    /** Material score from the side-to-move's point of view. */
    static int evaluate(Board board) {
        int score = 0;
        for (int sq = 0; sq < 64; sq++) {
            Piece p = board.piece(sq);
            if (p == null) {
                continue;
            }
            int value = value(p.type());
            score += p.color() == board.turn() ? value : -value;
        }
        return score;
    }

    private static int value(PieceType type) {
        return switch (type) {
            case PAWN -> 100;
            case KNIGHT -> 320;
            case BISHOP -> 330;
            case ROOK -> 500;
            case QUEEN -> 900;
            case KING -> 0;
        };
    }
}
