package dev.prathamesh.chess.game;

import dev.prathamesh.chess.engine.Color;

/**
 * Chess clock for one game. The clock starts with the first move. Only the side to move has
 * time running, and each move adds the increment to the side that made it.
 *
 * <p>Times are passed in as milliseconds so the logic can be tested without waiting.
 */
public final class GameClock {

    private final long incrementMs;
    private long whiteMs;
    private long blackMs;
    /** The side whose time is running, or null before the first move. */
    private Color running;
    /** When the running side's turn began, in milliseconds. */
    private long since;

    public GameClock(long baseMs, long incrementMs) {
        if (baseMs <= 0) {
            throw new IllegalArgumentException("A timed game needs a clock");
        }
        this.whiteMs = baseMs;
        this.blackMs = baseMs;
        this.incrementMs = Math.max(0, incrementMs);
    }

    /** Records that {@code mover} has just moved at time {@code now}. */
    public void moved(Color mover, long now) {
        if (running != null) {
            long used = now - since;
            if (mover == Color.WHITE) {
                whiteMs = whiteMs - used + incrementMs;
            } else {
                blackMs = blackMs - used + incrementMs;
            }
        }
        running = other(mover);
        since = now;
    }

    /** Time left for a side at {@code now}. Never negative. */
    public long remaining(Color side, long now) {
        long left = side == Color.WHITE ? whiteMs : blackMs;
        if (side == running) {
            left -= now - since;
        }
        return Math.max(0, left);
    }

    /** True when the side whose time is running has run out. */
    public boolean flagged(long now) {
        return running != null && remaining(running, now) <= 0;
    }

    public Color running() {
        return running;
    }

    public long incrementMs() {
        return incrementMs;
    }

    static Color other(Color color) {
        return color == Color.WHITE ? Color.BLACK : Color.WHITE;
    }
}
