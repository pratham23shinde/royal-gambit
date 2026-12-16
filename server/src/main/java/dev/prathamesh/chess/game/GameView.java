package dev.prathamesh.chess.game;

import java.util.List;

/** Everything the client needs to draw the board, sent over REST and WebSocket. */
public record GameView(
        String id,
        String mode,
        String turn,
        String status,
        boolean inCheck,
        List<PieceView> pieces,
        List<String> legalMoves,
        List<String> history,
        MoveView lastMove,
        List<MoveView> playedMoves,
        String aiEngine,
        String whiteBot,
        String blackBot,
        boolean paused,
        int moveDelayMs,
        List<Captured> captured,
        String computerLevel,
        /** WHITE or BLACK once the game is decided, otherwise null. */
        String winner,
        /** Remaining time in timed games, otherwise null. */
        Long whiteClockMs,
        Long blackClockMs,
        /** The side whose clock is running, or null before the first move and in untimed games. */
        String clockRunning,
        Integer clockIncrementMs,
        boolean canTakeBack) {

    public record PieceView(String square, String color, String type) {
    }

    /**
     * One move in detail. {@code piece} is the moving piece (a promoting pawn is
     * reported as a pawn). {@code capturedSquare} is where the taken piece stood,
     * which differs from {@code to} for en passant.
     */
    public record MoveView(
            String uci,
            String from,
            String to,
            String piece,
            String captured,
            String capturedSquare,
            boolean castle,
            boolean enPassant,
            String promotion) {
    }

    /** A piece that has been taken during the game. {@code color} is the colour of the taken piece. */
    public record Captured(String color, String type) {
    }
}
