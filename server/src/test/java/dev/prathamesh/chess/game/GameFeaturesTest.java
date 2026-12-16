package dev.prathamesh.chess.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

import org.junit.jupiter.api.Test;

import dev.prathamesh.chess.ai.BotEngine;

class GameFeaturesTest {

    private final GameService service = new GameService("stockfish-not-installed", 100, mock(GameBroadcaster.class));

    @Test
    void resigningHandsTheWinToTheOtherSide() {
        GameView created = service.create(GameMode.HUMAN_VS_HUMAN, null, null);
        GameView after = service.resign(created.id());

        assertEquals("RESIGNED", after.status());
        assertEquals("BLACK", after.winner());
        assertThrows(IllegalStateException.class, () -> service.play(created.id(), "e2e4"));
    }

    @Test
    void resigningIsNotAllowedAfterTheGameIsOver() {
        GameView created = service.create(GameMode.HUMAN_VS_HUMAN, null, null);
        service.resign(created.id());
        assertThrows(IllegalStateException.class, () -> service.resign(created.id()));
    }

    @Test
    void takeBackUndoesTheLastMoveAndTheReply() {
        GameView created = service.create(GameMode.HUMAN_VS_AI, new BotEngine.Config(800, BotEngine.Difficulty.EASY), null);
        GameView afterMove = service.play(created.id(), "e2e4");
        assertEquals(2, afterMove.history().size());
        assertTrue(afterMove.canTakeBack());

        GameView undone = service.takeBack(created.id());
        assertEquals(0, undone.history().size());
        assertEquals("WHITE", undone.turn());
        assertFalse(undone.canTakeBack());
    }

    @Test
    void takeBackIsRefusedWithNothingToUndo() {
        GameView created = service.create(GameMode.HUMAN_VS_AI, new BotEngine.Config(800, BotEngine.Difficulty.EASY), null);
        assertThrows(IllegalStateException.class, () -> service.takeBack(created.id()));
    }

    @Test
    void takeBackIsRefusedInTwoPlayerAndTimedGames() {
        GameView twoPlayers = service.create(GameMode.HUMAN_VS_HUMAN, null, null);
        service.play(twoPlayers.id(), "e2e4");
        assertThrows(IllegalStateException.class, () -> service.takeBack(twoPlayers.id()));

        GameView timed = service.create(GameMode.HUMAN_VS_AI,
                new BotEngine.Config(800, BotEngine.Difficulty.EASY), new GameClock(300_000, 0));
        service.play(timed.id(), "e2e4");
        assertThrows(IllegalStateException.class, () -> service.takeBack(timed.id()));
    }

    @Test
    void hintIsALegalMoveForTheSideToMove() {
        GameView created = service.create(GameMode.HUMAN_VS_HUMAN, null, null);
        GameService.Hint hint = service.hint(created.id());

        assertTrue(created.legalMoves().contains(hint.uci()));
        assertEquals(hint.uci().substring(0, 2), hint.from());
        assertEquals(hint.uci().substring(2, 4), hint.to());
    }

    @Test
    void timedGameShowsBothClocksAndTheRunningSide() {
        GameView created = service.create(GameMode.HUMAN_VS_HUMAN, null, new GameClock(180_000, 2_000));
        assertNotNull(created.whiteClockMs());
        assertEquals(180_000L, created.whiteClockMs());
        assertEquals(null, created.clockRunning());

        GameView moved = service.play(created.id(), "e2e4");
        assertEquals("BLACK", moved.clockRunning());
        assertEquals(2_000, moved.clockIncrementMs());
    }

    @Test
    void checkmateNamesTheWinner() {
        GameView created = service.create(GameMode.HUMAN_VS_HUMAN, null, null);
        for (String uci : new String[] {"f2f3", "e7e5", "g2g4", "d8h4"}) {
            service.play(created.id(), uci);
        }
        GameView finished = service.get(created.id());
        assertEquals("CHECKMATE", finished.status());
        assertEquals("BLACK", finished.winner());
    }
}
