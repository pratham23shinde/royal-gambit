package dev.prathamesh.chess.engine;

import java.util.ArrayList;
import java.util.List;

/** One game: the current position, move history and game status. */
public final class ChessGame {

    public enum Status { ACTIVE, CHECK, CHECKMATE, STALEMATE, DRAW_FIFTY_MOVE }

    private Board board;
    private final List<Move> history = new ArrayList<>();

    public ChessGame() {
        this.board = Board.startingPosition();
    }

    public Board board() {
        return board;
    }

    public List<Move> history() {
        return List.copyOf(history);
    }

    public List<Move> legalMoves() {
        return board.legalMoves();
    }

    public Move findLegal(String uci) {
        for (Move m : board.legalMoves()) {
            if (m.uci().equals(uci)) {
                return m;
            }
        }
        throw new IllegalArgumentException("Illegal move: " + uci);
    }

    /** Plays a move given in UCI notation and returns the move that was applied. */
    public Move play(String uci) {
        if (status() == Status.CHECKMATE || status() == Status.STALEMATE || status() == Status.DRAW_FIFTY_MOVE) {
            throw new IllegalStateException("Game is over");
        }
        Move move = findLegal(uci);
        board.apply(move);
        history.add(move);
        return move;
    }

    public Status status() {
        if (board.legalMoves().isEmpty()) {
            return board.isInCheck(board.turn()) ? Status.CHECKMATE : Status.STALEMATE;
        }
        if (board.halfmoveClock() >= 100) {
            return Status.DRAW_FIFTY_MOVE;
        }
        return board.isInCheck(board.turn()) ? Status.CHECK : Status.ACTIVE;
    }

    /** Rebuilds the game from the start by replaying a list of UCI moves. */
    public static ChessGame fromMoves(List<String> uciMoves) {
        ChessGame game = new ChessGame();
        for (String uci : uciMoves) {
            game.play(uci);
        }
        return game;
    }
}
