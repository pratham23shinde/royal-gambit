package dev.prathamesh.chess.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Random;

import org.junit.jupiter.api.Test;

import dev.prathamesh.chess.ai.BotEngine.Config;
import dev.prathamesh.chess.ai.BotEngine.Difficulty;
import dev.prathamesh.chess.engine.ChessGame;

class BotEngineTest {

    @Test
    void everyRatingAndDifficultyPicksALegalMove() {
        ChessGame game = ChessGame.fromMoves(List.of("e2e4", "d7d5"));
        for (int rating : new int[]{400, 900, 1300, 1700, 2100, 2800}) {
            for (Difficulty difficulty : Difficulty.values()) {
                BotEngine bot = new BotEngine(new Random(rating + difficulty.ordinal()));
                String uci = bot.choose(game.board(), new Config(rating, difficulty)).orElseThrow();
                assertNotNull(game.findLegal(uci), "illegal move from " + rating + " " + difficulty);
            }
        }
    }

    @Test
    void higherRatingsSearchDeeper() {
        assertEquals(1, BotEngine.depthFor(800));
        assertEquals(2, BotEngine.depthFor(1200));
        assertEquals(3, BotEngine.depthFor(1700));
        assertEquals(4, BotEngine.depthFor(2300));
    }

    @Test
    void harderDifficultyBlundersLess() {
        int rating = 1000;
        double easy = BotEngine.blunderChance(new Config(rating, Difficulty.EASY));
        double medium = BotEngine.blunderChance(new Config(rating, Difficulty.MEDIUM));
        double hard = BotEngine.blunderChance(new Config(rating, Difficulty.HARD));
        assertTrue(easy > medium && medium > hard);
        assertEquals(0.0, hard);
        assertEquals(0.0, BotEngine.blunderChance(new Config(2300, Difficulty.EASY)));
    }

    @Test
    void ratingOutsideRangeIsRejected() {
        assertThrows(IllegalArgumentException.class, () -> new Config(100, Difficulty.HARD));
        assertFalse(new Config(1500, Difficulty.HARD).describe().isBlank());
    }
}
