package dev.prathamesh.chess.engine;

import java.util.ArrayList;
import java.util.List;

import static dev.prathamesh.chess.engine.Color.BLACK;
import static dev.prathamesh.chess.engine.Color.WHITE;
import static dev.prathamesh.chess.engine.PieceType.BISHOP;
import static dev.prathamesh.chess.engine.PieceType.KING;
import static dev.prathamesh.chess.engine.PieceType.KNIGHT;
import static dev.prathamesh.chess.engine.PieceType.PAWN;
import static dev.prathamesh.chess.engine.PieceType.QUEEN;
import static dev.prathamesh.chess.engine.PieceType.ROOK;

/** Mutable chess position with full move generation and legality checks. */
public final class Board {

    public static final int WHITE_KINGSIDE = 1;
    public static final int WHITE_QUEENSIDE = 2;
    public static final int BLACK_KINGSIDE = 4;
    public static final int BLACK_QUEENSIDE = 8;

    private static final int[][] KNIGHT_OFFSETS = {
            {1, 2}, {2, 1}, {2, -1}, {1, -2}, {-1, -2}, {-2, -1}, {-2, 1}, {-1, 2}
    };
    private static final int[][] KING_OFFSETS = {
            {1, 0}, {1, 1}, {0, 1}, {-1, 1}, {-1, 0}, {-1, -1}, {0, -1}, {1, -1}
    };
    private static final int[][] BISHOP_DIRS = {{1, 1}, {1, -1}, {-1, 1}, {-1, -1}};
    private static final int[][] ROOK_DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    private static final PieceType[] PROMOTIONS = {QUEEN, ROOK, BISHOP, KNIGHT};

    private final Piece[] squares = new Piece[64];
    private Color turn = WHITE;
    private int castling = WHITE_KINGSIDE | WHITE_QUEENSIDE | BLACK_KINGSIDE | BLACK_QUEENSIDE;
    private int enPassant = -1;
    private int halfmoveClock;
    private int fullmoveNumber = 1;

    public static Board startingPosition() {
        Board board = new Board();
        PieceType[] back = {ROOK, KNIGHT, BISHOP, QUEEN, KING, BISHOP, KNIGHT, ROOK};
        for (int file = 0; file < 8; file++) {
            board.squares[Squares.index(file, 0)] = new Piece(WHITE, back[file]);
            board.squares[Squares.index(file, 1)] = new Piece(WHITE, PAWN);
            board.squares[Squares.index(file, 6)] = new Piece(BLACK, PAWN);
            board.squares[Squares.index(file, 7)] = new Piece(BLACK, back[file]);
        }
        return board;
    }

    public Board copy() {
        Board copy = new Board();
        System.arraycopy(squares, 0, copy.squares, 0, 64);
        copy.turn = turn;
        copy.castling = castling;
        copy.enPassant = enPassant;
        copy.halfmoveClock = halfmoveClock;
        copy.fullmoveNumber = fullmoveNumber;
        return copy;
    }

    public Piece piece(int sq) {
        return squares[sq];
    }

    public Color turn() {
        return turn;
    }

    public int halfmoveClock() {
        return halfmoveClock;
    }

    public int fullmoveNumber() {
        return fullmoveNumber;
    }

    public int enPassantSquare() {
        return enPassant;
    }

    public boolean canCastle(int right) {
        return (castling & right) != 0;
    }

    /** Applies a move without checking legality. Callers should use legal moves only. */
    public void apply(Move move) {
        Piece mover = squares[move.from()];
        squares[move.from()] = null;
        Piece placed = move.promotion() == null ? mover : new Piece(mover.color(), move.promotion());

        if (move.enPassant()) {
            int capturedSq = move.to() + (mover.color() == WHITE ? -8 : 8);
            squares[capturedSq] = null;
        }
        squares[move.to()] = placed;

        if (move.castle()) {
            int rank = Squares.rank(move.to());
            boolean kingside = Squares.file(move.to()) == 6;
            int rookFrom = Squares.index(kingside ? 7 : 0, rank);
            int rookTo = Squares.index(kingside ? 5 : 3, rank);
            squares[rookTo] = squares[rookFrom];
            squares[rookFrom] = null;
        }

        updateCastlingRights(move.from());
        updateCastlingRights(move.to());

        enPassant = (mover.type() == PAWN && Math.abs(move.to() - move.from()) == 16)
                ? (move.from() + move.to()) / 2
                : -1;

        boolean resetClock = mover.type() == PAWN || move.isCapture();
        halfmoveClock = resetClock ? 0 : halfmoveClock + 1;
        if (turn == BLACK) {
            fullmoveNumber++;
        }
        turn = turn.opposite();
    }

    private void updateCastlingRights(int sq) {
        switch (sq) {
            case 0 -> castling &= ~WHITE_QUEENSIDE;
            case 7 -> castling &= ~WHITE_KINGSIDE;
            case 4 -> castling &= ~(WHITE_KINGSIDE | WHITE_QUEENSIDE);
            case 56 -> castling &= ~BLACK_QUEENSIDE;
            case 63 -> castling &= ~BLACK_KINGSIDE;
            case 60 -> castling &= ~(BLACK_KINGSIDE | BLACK_QUEENSIDE);
            default -> {
            }
        }
    }

    /** Fully legal moves for the side to move. */
    public List<Move> legalMoves() {
        List<Move> legal = new ArrayList<>();
        for (Move move : pseudoLegalMoves(turn)) {
            Board next = copy();
            next.apply(move);
            if (!next.isInCheck(turn)) {
                legal.add(move);
            }
        }
        return legal;
    }

    public boolean isInCheck(Color color) {
        int king = findKing(color);
        return king >= 0 && isAttacked(king, color.opposite());
    }

    public boolean isAttacked(int sq, Color by) {
        int file = Squares.file(sq);
        int rank = Squares.rank(sq);

        int pawnRank = rank + (by == WHITE ? -1 : 1);
        for (int df : new int[]{-1, 1}) {
            if (Squares.onBoard(file + df, pawnRank) && isPiece(Squares.index(file + df, pawnRank), by, PAWN)) {
                return true;
            }
        }
        for (int[] off : KNIGHT_OFFSETS) {
            int f = file + off[0], r = rank + off[1];
            if (Squares.onBoard(f, r) && isPiece(Squares.index(f, r), by, KNIGHT)) {
                return true;
            }
        }
        for (int[] off : KING_OFFSETS) {
            int f = file + off[0], r = rank + off[1];
            if (Squares.onBoard(f, r) && isPiece(Squares.index(f, r), by, KING)) {
                return true;
            }
        }
        return rayAttacked(file, rank, ROOK_DIRS, by, ROOK, QUEEN)
                || rayAttacked(file, rank, BISHOP_DIRS, by, BISHOP, QUEEN);
    }

    private boolean rayAttacked(int file, int rank, int[][] dirs, Color by, PieceType a, PieceType b) {
        for (int[] d : dirs) {
            int f = file + d[0], r = rank + d[1];
            while (Squares.onBoard(f, r)) {
                Piece p = squares[Squares.index(f, r)];
                if (p != null) {
                    if (p.color() == by && (p.type() == a || p.type() == b)) {
                        return true;
                    }
                    break;
                }
                f += d[0];
                r += d[1];
            }
        }
        return false;
    }

    private boolean isPiece(int sq, Color color, PieceType type) {
        Piece p = squares[sq];
        return p != null && p.color() == color && p.type() == type;
    }

    private int findKing(Color color) {
        for (int sq = 0; sq < 64; sq++) {
            if (isPiece(sq, color, KING)) {
                return sq;
            }
        }
        return -1;
    }

    private List<Move> pseudoLegalMoves(Color color) {
        List<Move> moves = new ArrayList<>();
        for (int sq = 0; sq < 64; sq++) {
            Piece p = squares[sq];
            if (p == null || p.color() != color) {
                continue;
            }
            switch (p.type()) {
                case PAWN -> pawnMoves(sq, color, moves);
                case KNIGHT -> stepMoves(sq, color, KNIGHT_OFFSETS, moves);
                case KING -> {
                    stepMoves(sq, color, KING_OFFSETS, moves);
                    castlingMoves(color, moves);
                }
                case BISHOP -> slideMoves(sq, color, BISHOP_DIRS, moves);
                case ROOK -> slideMoves(sq, color, ROOK_DIRS, moves);
                case QUEEN -> {
                    slideMoves(sq, color, BISHOP_DIRS, moves);
                    slideMoves(sq, color, ROOK_DIRS, moves);
                }
            }
        }
        return moves;
    }

    private void pawnMoves(int sq, Color color, List<Move> moves) {
        int file = Squares.file(sq);
        int rank = Squares.rank(sq);
        int dir = color == WHITE ? 1 : -1;
        int startRank = color == WHITE ? 1 : 6;
        Color opp = color.opposite();

        int oneRank = rank + dir;
        if (Squares.onBoard(file, oneRank) && squares[Squares.index(file, oneRank)] == null) {
            addPawnMove(sq, Squares.index(file, oneRank), color, null, moves);
            int twoRank = rank + 2 * dir;
            int twoSq = Squares.index(file, twoRank);
            if (rank == startRank && squares[twoSq] == null) {
                moves.add(new Move(sq, twoSq, null, null, false, false));
            }
        }

        for (int df : new int[]{-1, 1}) {
            int f = file + df;
            if (!Squares.onBoard(f, oneRank)) {
                continue;
            }
            int target = Squares.index(f, oneRank);
            Piece victim = squares[target];
            if (victim != null && victim.color() == opp) {
                addPawnMove(sq, target, color, victim, moves);
            } else if (target == enPassant) {
                moves.add(new Move(sq, target, null, new Piece(opp, PAWN), false, true));
            }
        }
    }

    private void addPawnMove(int from, int to, Color color, Piece victim, List<Move> moves) {
        int promoRank = color == WHITE ? 7 : 0;
        if (Squares.rank(to) == promoRank) {
            for (PieceType promo : PROMOTIONS) {
                moves.add(new Move(from, to, promo, victim, false, false));
            }
        } else {
            moves.add(new Move(from, to, null, victim, false, false));
        }
    }

    private void stepMoves(int sq, Color color, int[][] offsets, List<Move> moves) {
        int file = Squares.file(sq);
        int rank = Squares.rank(sq);
        for (int[] off : offsets) {
            int f = file + off[0], r = rank + off[1];
            if (!Squares.onBoard(f, r)) {
                continue;
            }
            int target = Squares.index(f, r);
            Piece victim = squares[target];
            if (victim == null || victim.color() != color) {
                moves.add(new Move(sq, target, null, victim, false, false));
            }
        }
    }

    private void slideMoves(int sq, Color color, int[][] dirs, List<Move> moves) {
        int file = Squares.file(sq);
        int rank = Squares.rank(sq);
        for (int[] d : dirs) {
            int f = file + d[0], r = rank + d[1];
            while (Squares.onBoard(f, r)) {
                int target = Squares.index(f, r);
                Piece victim = squares[target];
                if (victim == null) {
                    moves.add(new Move(sq, target, null, null, false, false));
                } else {
                    if (victim.color() != color) {
                        moves.add(new Move(sq, target, null, victim, false, false));
                    }
                    break;
                }
                f += d[0];
                r += d[1];
            }
        }
    }

    private void castlingMoves(Color color, List<Move> moves) {
        Color opp = color.opposite();
        int base = color == WHITE ? 0 : 56;
        int king = base + 4;
        if (!isPiece(king, color, KING) || isAttacked(king, opp)) {
            return;
        }
        int kingsideRight = color == WHITE ? WHITE_KINGSIDE : BLACK_KINGSIDE;
        int queensideRight = color == WHITE ? WHITE_QUEENSIDE : BLACK_QUEENSIDE;

        if (canCastle(kingsideRight)
                && isPiece(base + 7, color, ROOK)
                && squares[base + 5] == null && squares[base + 6] == null
                && !isAttacked(base + 5, opp) && !isAttacked(base + 6, opp)) {
            moves.add(new Move(king, base + 6, null, null, true, false));
        }
        if (canCastle(queensideRight)
                && isPiece(base, color, ROOK)
                && squares[base + 1] == null && squares[base + 2] == null && squares[base + 3] == null
                && !isAttacked(base + 3, opp) && !isAttacked(base + 2, opp)) {
            moves.add(new Move(king, base + 2, null, null, true, false));
        }
    }
}
