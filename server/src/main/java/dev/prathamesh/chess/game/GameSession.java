package dev.prathamesh.chess.game;

import java.util.concurrent.ScheduledFuture;

import dev.prathamesh.chess.ai.BotEngine;
import dev.prathamesh.chess.engine.ChessGame;
import dev.prathamesh.chess.engine.Color;

/** A live game: the rules state plus who is playing, the clock and how the game ended. */
public final class GameSession {

    public static final int DEFAULT_MOVE_DELAY_MS = 900;

    /** How a game ended when the board itself did not decide it: resignation or a flag. */
    public record Result(String reason, Color winner) {
    }

    private final String id;
    private final GameMode mode;
    private ChessGame game = new ChessGame();
    private final BotEngine.Config whiteBot;
    private final BotEngine.Config blackBot;
    private final GameClock clock;
    private volatile Result result;
    private String aiEngine;
    private volatile boolean paused;
    private volatile int moveDelayMs = DEFAULT_MOVE_DELAY_MS;
    private ScheduledFuture<?> ticker;

    public GameSession(String id, GameMode mode) {
        this(id, mode, null, null, null);
    }

    public GameSession(String id, GameMode mode, BotEngine.Config whiteBot, BotEngine.Config blackBot, GameClock clock) {
        this.id = id;
        this.mode = mode;
        this.whiteBot = whiteBot;
        this.blackBot = blackBot;
        this.clock = clock;
    }

    public String id() {
        return id;
    }

    public GameMode mode() {
        return mode;
    }

    public ChessGame game() {
        return game;
    }

    /** Replaces the rules state, used when a move is taken back. */
    public void setGame(ChessGame game) {
        this.game = game;
    }

    public BotEngine.Config whiteBot() {
        return whiteBot;
    }

    public BotEngine.Config blackBot() {
        return blackBot;
    }

    /** The clock, or null for an untimed game. */
    public GameClock clock() {
        return clock;
    }

    /** Set when the game ended by resignation or on time; null while the board decides the result. */
    public Result result() {
        return result;
    }

    public void setResult(Result result) {
        this.result = result;
    }

    public String aiEngine() {
        return aiEngine;
    }

    public void setAiEngine(String aiEngine) {
        this.aiEngine = aiEngine;
    }

    public boolean paused() {
        return paused;
    }

    public void setPaused(boolean paused) {
        this.paused = paused;
    }

    public int moveDelayMs() {
        return moveDelayMs;
    }

    public void setMoveDelayMs(int moveDelayMs) {
        this.moveDelayMs = moveDelayMs;
    }

    public ScheduledFuture<?> ticker() {
        return ticker;
    }

    public void setTicker(ScheduledFuture<?> ticker) {
        this.ticker = ticker;
    }
}
