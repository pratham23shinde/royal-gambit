package dev.prathamesh.chess.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

import java.util.List;

import org.junit.jupiter.api.Test;

import dev.prathamesh.chess.ai.BotEngine;

class GameLevelsTest {

    @Test
    void difficultyMapsToTheComputerLevel() {
        assertEquals(BotEngine.Difficulty.EASY, GameController.computerLevel("easy").difficulty());
        assertEquals(800, GameController.computerLevel("EASY").rating());
        assertEquals(1400, GameController.computerLevel("Medium").rating());
        assertEquals(BotEngine.Difficulty.HARD, GameController.computerLevel(" HARD ").difficulty());
    }

    @Test
    void missingDifficultyDefaultsToMedium() {
        assertEquals(BotEngine.Difficulty.MEDIUM, GameController.computerLevel(null).difficulty());
        assertEquals(BotEngine.Difficulty.MEDIUM, GameController.computerLevel("  ").difficulty());
    }

    @Test
    void unknownDifficultyIsRejected() {
        assertThrows(IllegalArgumentException.class, () -> GameController.computerLevel("IMPOSSIBLE"));
    }

    @Test
    void viewReportsTheComputerLevelForAComputerGame() {
        GameService service = new GameService("stockfish-not-installed", 100, mock(GameBroadcaster.class));
        GameView view = service.create(GameMode.HUMAN_VS_AI, new BotEngine.Config(800, BotEngine.Difficulty.EASY), null);
        assertEquals("800 · Easy", view.computerLevel());
        assertTrue(view.captured().isEmpty());
    }

    @Test
    void viewListsEveryPieceTakenSoFar() {
        GameService service = new GameService("stockfish-not-installed", 100, mock(GameBroadcaster.class));
        GameSession session = new GameSession("capture-test", GameMode.HUMAN_VS_HUMAN);
        session.game().play("e2e4");
        session.game().play("d7d5");
        session.game().play("e4d5");

        GameView view = service.view(session, List.of());

        assertEquals(List.of(new GameView.Captured("BLACK", "p")), view.captured());
        assertEquals(null, view.computerLevel());
        assertEquals(null, view.winner());
        assertEquals(null, view.whiteClockMs());
    }
}
