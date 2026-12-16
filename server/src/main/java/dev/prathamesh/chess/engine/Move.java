package dev.prathamesh.chess.engine;

/**
 * One move. {@code captured} is the piece taken (for en passant it is the pawn
 * that was passed, even though it is not on the destination square).
 */
public record Move(
        int from,
        int to,
        PieceType promotion,
        Piece captured,
        boolean castle,
        boolean enPassant) {

    public boolean isCapture() {
        return captured != null;
    }

    /** Long algebraic notation, e.g. e2e4 or e7e8q. */
    public String uci() {
        return Squares.name(from) + Squares.name(to) + (promotion == null ? "" : String.valueOf(promotion.symbol()));
    }
}
