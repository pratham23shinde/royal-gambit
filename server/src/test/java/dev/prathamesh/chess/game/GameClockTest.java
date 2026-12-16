package dev.prathamesh.chess.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import dev.prathamesh.chess.engine.Color;

class GameClockTest {

    @Test
    void clockDoesNotRunUntilTheFirstMove() {
        GameClock clock = new GameClock(60_000, 0);
        assertNull(clock.running());
        assertEquals(60_000, clock.remaining(Color.WHITE, 30_000));
        assertFalse(clock.flagged(10_000_000));
    }

    @Test
    void onlyTheSideToMoveIsCharged() {
        GameClock clock = new GameClock(60_000, 0);
        clock.moved(Color.WHITE, 0);
        assertEquals(Color.BLACK, clock.running());
        assertEquals(50_000, clock.remaining(Color.BLACK, 10_000));
        assertEquals(60_000, clock.remaining(Color.WHITE, 10_000));
    }

    @Test
    void incrementIsAddedAfterEachMove() {
        GameClock clock = new GameClock(60_000, 2_000);
        clock.moved(Color.WHITE, 0);
        clock.moved(Color.BLACK, 10_000);
        // Black used 10 s and gained 2 s.
        assertEquals(52_000, clock.remaining(Color.BLACK, 10_000));
        assertEquals(Color.WHITE, clock.running());
    }

    @Test
    void sideThatRunsOutIsFlagged() {
        GameClock clock = new GameClock(60_000, 2_000);
        clock.moved(Color.WHITE, 0);
        clock.moved(Color.BLACK, 10_000);
        assertFalse(clock.flagged(69_000));
        assertTrue(clock.flagged(70_000));
        assertEquals(0, clock.remaining(Color.WHITE, 90_000));
    }
}
