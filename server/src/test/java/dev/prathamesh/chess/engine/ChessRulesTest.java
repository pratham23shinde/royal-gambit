package dev.prathamesh.chess.engine;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;

import org.junit.jupiter.api.Test;

import dev.prathamesh.chess.ai.MaterialAi;

class ChessRulesTest {

    @Test
    void startingPositionHasTwentyLegalMoves() {
        assertEquals(20, new ChessGame().legalMoves().size());
    }

    @Test
    void foolsMateEndsInCheckmate() {
        ChessGame game = ChessGame.fromMoves(List.of("f2f3", "e7e5", "g2g4", "d8h4"));
        assertEquals(ChessGame.Status.CHECKMATE, game.status());
    }

    @Test
    void illegalMoveIsRejected() {
        ChessGame game = new ChessGame();
        assertThrows(IllegalArgumentException.class, () -> game.play("e2e5"));
    }

    @Test
    void cannotMoveAfterGameIsOver() {
        ChessGame game = ChessGame.fromMoves(List.of("f2f3", "e7e5", "g2g4", "d8h4"));
        assertThrows(IllegalStateException.class, () -> game.play("a2a3"));
    }

    @Test
    void kingsideCastlingMovesKingAndRook() {
        ChessGame game = ChessGame.fromMoves(List.of("e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6"));
        game.play("e1g1");
        Board board = game.board();
        assertEquals(PieceType.KING, board.piece(Squares.parse("g1")).type());
        assertEquals(PieceType.ROOK, board.piece(Squares.parse("f1")).type());
        assertNull(board.piece(Squares.parse("h1")));
    }

    @Test
    void castlingIsIllegalAfterKingMoved() {
        ChessGame game = ChessGame.fromMoves(List.of("e2e4", "e7e5", "e1e2", "b8c6", "e2e1", "g8f6"));
        boolean castles = game.legalMoves().stream().anyMatch(Move::castle);
        assertFalse(castles);
    }

    @Test
    void enPassantCapturesPawnBehindDestination() {
        ChessGame game = ChessGame.fromMoves(List.of("e2e4", "a7a6", "e4e5", "d7d5"));
        Move enPassant = game.findLegal("e5d6");
        assertTrue(enPassant.enPassant());
        game.play("e5d6");
        assertNull(game.board().piece(Squares.parse("d5")));
        assertEquals(PieceType.PAWN, game.board().piece(Squares.parse("d6")).type());
    }

    @Test
    void pawnPromotesWhenCapturingOnLastRank() {
        ChessGame game = ChessGame.fromMoves(List.of(
                "a2a4", "b7b5", "a4b5", "a7a6", "b5b6", "a6a5", "b6b7", "a5a4"));
        Move promo = game.findLegal("b7a8q");
        assertEquals(PieceType.QUEEN, promo.promotion());
        assertTrue(promo.isCapture());
        game.play("b7a8q");
        assertEquals(PieceType.QUEEN, game.board().piece(Squares.parse("a8")).type());
    }

    @Test
    void checkIsDetected() {
        ChessGame game = ChessGame.fromMoves(List.of("e2e4", "f7f6", "d1h5"));
        assertEquals(ChessGame.Status.CHECK, game.status());
        assertTrue(game.board().isInCheck(Color.BLACK));
    }

    @Test
    void builtInEngineAlwaysReturnsALegalMove() {
        ChessGame game = ChessGame.fromMoves(List.of("e2e4", "d7d5"));
        String chosen = new MaterialAi(2).bestMove(game.board()).orElseThrow();
        assertNotNull(game.findLegal(chosen));
    }
}
