package dev.prathamesh.chess.game;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import dev.prathamesh.chess.ai.BotEngine;
import dev.prathamesh.chess.ai.MaterialAi;
import dev.prathamesh.chess.ai.StockfishAi;
import dev.prathamesh.chess.engine.Board;
import dev.prathamesh.chess.engine.ChessGame;
import dev.prathamesh.chess.engine.Color;
import dev.prathamesh.chess.engine.Move;
import dev.prathamesh.chess.engine.Piece;
import dev.prathamesh.chess.engine.Squares;

@Service
public class GameService implements DisposableBean {

    /** Settings for a bot-vs-bot game. Ratings and difficulties are per side. */
    public record BotSetup(BotEngine.Config white, BotEngine.Config black, Integer moveDelayMs) {
    }

    /** A suggested move, from the hint engine. */
    public record Hint(String uci, String from, String to) {
    }

    /** The hint engine plays its best move: strong, and never a deliberate blunder. */
    private static final BotEngine.Config HINT_LEVEL = new BotEngine.Config(1900, BotEngine.Difficulty.HARD);
    private static final long CLOCK_CHECK_MS = 250;

    private final Map<String, GameSession> sessions = new ConcurrentHashMap<>();
    private final StockfishAi stockfish;
    private final MaterialAi fallback = new MaterialAi(3);
    private final BotEngine bots = new BotEngine();
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "bot-scheduler");
        t.setDaemon(true);
        return t;
    });
    private final GameBroadcaster broadcaster;

    public GameService(
            @Value("${chess.stockfish.path:stockfish}") String stockfishPath,
            @Value("${chess.stockfish.move-time-ms:700}") int moveTimeMs,
            GameBroadcaster broadcaster) {
        this.stockfish = new StockfishAi(stockfishPath, moveTimeMs);
        this.broadcaster = broadcaster;
        scheduler.scheduleAtFixedRate(this::checkClocks, CLOCK_CHECK_MS, CLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
    }

    @Override
    public void destroy() {
        scheduler.shutdownNow();
        stockfish.close();
    }

    /**
     * Starts a game. {@code level} is the computer's level and is used only for
     * {@code HUMAN_VS_AI}. {@code clock} is null for an untimed game.
     */
    public GameView create(GameMode mode, BotEngine.Config level, GameClock clock) {
        if (mode == GameMode.BOT_VS_BOT) {
            throw new IllegalArgumentException("Use the bot setup to start a bot game");
        }
        BotEngine.Config computer = mode == GameMode.HUMAN_VS_AI ? level : null;
        return view(createSession(mode, null, computer, clock), List.of());
    }

    /** Starts a bot-vs-bot game that plays itself, one move per delay, until it ends. */
    public GameView createBotGame(BotSetup setup) {
        if (setup.white() == null || setup.black() == null) {
            throw new IllegalArgumentException("Both bots need a rating and a difficulty");
        }
        GameSession session = createSession(GameMode.BOT_VS_BOT, setup.white(), setup.black(), null);
        if (setup.moveDelayMs() != null) {
            session.setMoveDelayMs(clampDelay(setup.moveDelayMs()));
        }
        schedule(session);
        return view(session, List.of());
    }

    private GameSession createSession(GameMode mode, BotEngine.Config white, BotEngine.Config black, GameClock clock) {
        String id = UUID.randomUUID().toString().substring(0, 8);
        GameSession session = new GameSession(id, mode, white, black, clock);
        sessions.put(id, session);
        return session;
    }

    public GameView get(String id) {
        return view(find(id), List.of());
    }

    public boolean exists(String id) {
        return sessions.containsKey(id);
    }

    public synchronized GameView setPaused(String id, boolean paused) {
        GameSession session = find(id);
        if (session.mode() != GameMode.BOT_VS_BOT) {
            throw new IllegalStateException("Only bot games can be paused");
        }
        session.setPaused(paused);
        return publish(session);
    }

    public synchronized GameView setSpeed(String id, int moveDelayMs) {
        GameSession session = find(id);
        if (session.mode() != GameMode.BOT_VS_BOT) {
            throw new IllegalStateException("Only bot games have a speed");
        }
        session.setMoveDelayMs(clampDelay(moveDelayMs));
        if (session.ticker() != null) {
            session.ticker().cancel(false);
        }
        schedule(session);
        return publish(session);
    }

    /** Plays the human's move, then the AI's reply if the game is against the computer. */
    public synchronized GameView play(String id, String uci) {
        GameSession session = find(id);
        if (session.mode() == GameMode.BOT_VS_BOT) {
            throw new IllegalStateException("Bot games play themselves");
        }
        expireIfFlagged(session, System.currentTimeMillis());
        requireLive(session);

        ChessGame game = session.game();
        List<GameView.MoveView> played = new ArrayList<>();

        Color mover = game.board().turn();
        Move human = game.play(uci);
        played.add(moveView(human, game.board()));
        recordMove(session, mover);

        if (session.mode() == GameMode.HUMAN_VS_AI && isOngoing(session) && game.board().turn() == Color.BLACK) {
            Optional<Move> reply = playAiReply(session);
            if (reply.isPresent()) {
                played.add(moveView(reply.get(), game.board()));
                recordMove(session, Color.BLACK);
            }
        }

        GameView view = view(session, played);
        broadcaster.publish(view);
        return view;
    }

    /** The side to move gives up. The other side wins. */
    public synchronized GameView resign(String id) {
        GameSession session = find(id);
        if (session.mode() == GameMode.BOT_VS_BOT) {
            throw new IllegalStateException("Bot games have no one to resign");
        }
        expireIfFlagged(session, System.currentTimeMillis());
        requireLive(session);
        Color resigning = session.game().board().turn();
        session.setResult(new GameSession.Result("RESIGNED", other(resigning)));
        return publish(session);
    }

    /**
     * Takes back the human's last move and the computer's reply. Only in untimed games
     * against the computer, and only when it is the human's turn.
     */
    public synchronized GameView takeBack(String id) {
        GameSession session = find(id);
        if (session.mode() != GameMode.HUMAN_VS_AI) {
            throw new IllegalStateException("Take back works in games against the computer");
        }
        if (session.clock() != null) {
            throw new IllegalStateException("Take back is not allowed in timed games");
        }
        requireLive(session);
        List<Move> history = session.game().history();
        if (history.size() < 2 || session.game().board().turn() != Color.WHITE) {
            throw new IllegalStateException("There is no move to take back");
        }
        List<String> kept = history.subList(0, history.size() - 2).stream().map(Move::uci).toList();
        session.setGame(ChessGame.fromMoves(kept));
        session.setAiEngine(null);
        return publish(session);
    }

    /** The best move for the side to move, from the hint engine. */
    public synchronized Hint hint(String id) {
        GameSession session = find(id);
        requireLive(session);
        Board board = session.game().board();
        String uci = bots.choose(board, HINT_LEVEL)
                .orElseThrow(() -> new IllegalStateException("There is no move to suggest"));
        return new Hint(uci, uci.substring(0, 2), uci.substring(2, 4));
    }

    /** Runs one bot move if the game is live and not paused. */
    private synchronized void botTick(String id) {
        GameSession session = sessions.get(id);
        if (session == null) {
            return;
        }
        ChessGame game = session.game();
        if (!isOngoing(session)) {
            if (session.ticker() != null) {
                session.ticker().cancel(false);
            }
            broadcaster.publish(view(session, List.of()));
            return;
        }
        if (session.paused()) {
            return;
        }
        BotEngine.Config config = game.board().turn() == Color.WHITE ? session.whiteBot() : session.blackBot();
        Optional<String> choice = bots.choose(game.board(), config);
        if (choice.isEmpty()) {
            return;
        }
        Move move = game.play(choice.get());
        session.setAiEngine("Built-in bot");
        GameView.MoveView moveView = moveView(move, game.board());
        broadcaster.publish(view(session, List.of(moveView)));
    }

    /** Ends any timed game whose running clock has reached zero. */
    private synchronized void checkClocks() {
        try {
            long now = System.currentTimeMillis();
            for (GameSession session : sessions.values()) {
                if (session.clock() != null && isOngoing(session) && expireIfFlagged(session, now)) {
                    broadcaster.publish(view(session, List.of()));
                }
            }
        } catch (RuntimeException ignored) {
            // A failed check must not stop the clocks from being checked again.
        }
    }

    /** Ends the game on time if the running side has run out. Returns true when it did. */
    private boolean expireIfFlagged(GameSession session, long now) {
        GameClock clock = session.clock();
        if (clock == null || session.result() != null || !clock.flagged(now)) {
            return false;
        }
        session.setResult(new GameSession.Result("TIMEOUT", other(clock.running())));
        return true;
    }

    /** Charges the mover's time and starts the other side's clock. Untimed games do nothing. */
    private static void recordMove(GameSession session, Color mover) {
        if (session.clock() != null) {
            session.clock().moved(mover, System.currentTimeMillis());
        }
    }

    private void schedule(GameSession session) {
        int delay = session.moveDelayMs();
        session.setTicker(scheduler.scheduleAtFixedRate(
                () -> botTick(session.id()), delay, delay, TimeUnit.MILLISECONDS));
    }

    private GameView publish(GameSession session) {
        GameView view = view(session, List.of());
        broadcaster.publish(view);
        return view;
    }

    private static int clampDelay(int ms) {
        return Math.max(150, Math.min(4000, ms));
    }

    /** True while the game is undecided: no resignation, no flag and no mate or draw on the board. */
    private static boolean isOngoing(GameSession session) {
        if (session.result() != null) {
            return false;
        }
        ChessGame.Status status = session.game().status();
        return status == ChessGame.Status.ACTIVE || status == ChessGame.Status.CHECK;
    }

    private static void requireLive(GameSession session) {
        if (!isOngoing(session)) {
            throw new IllegalStateException("Game is over");
        }
    }

    /**
     * The computer's reply. Easy and Medium use the built-in bot at its level, so the
     * difficulty is real. Hard uses Stockfish when it is installed, and the built-in bot otherwise.
     */
    private Optional<Move> playAiReply(GameSession session) {
        BotEngine.Config level = session.blackBot();
        if (level == null) {
            Optional<String> reply = fallback.bestMove(session.game().board());
            session.setAiEngine("Built-in engine");
            return reply.map(session.game()::play);
        }

        if (level.difficulty() == BotEngine.Difficulty.HARD) {
            List<String> history = session.game().history().stream().map(Move::uci).toList();
            Optional<String> strong = stockfish.bestMove(history);
            if (strong.isPresent()) {
                session.setAiEngine("Stockfish");
                return strong.map(session.game()::play);
            }
        }

        Optional<String> reply = bots.choose(session.game().board(), level);
        session.setAiEngine("Built-in bot · " + level.describe());
        return reply.map(session.game()::play);
    }

    private GameSession find(String id) {
        GameSession session = sessions.get(id);
        if (session == null) {
            throw new IllegalArgumentException("No game with id " + id);
        }
        return session;
    }

    GameView view(GameSession session, List<GameView.MoveView> played) {
        ChessGame game = session.game();
        Board board = game.board();
        long now = System.currentTimeMillis();

        List<GameView.PieceView> pieces = new ArrayList<>();
        for (int sq = 0; sq < 64; sq++) {
            Piece p = board.piece(sq);
            if (p != null) {
                pieces.add(new GameView.PieceView(
                        Squares.name(sq),
                        p.color().name(),
                        String.valueOf(p.type().symbol())));
            }
        }

        List<Move> history = game.history();
        GameView.MoveView last = played.isEmpty()
                ? (history.isEmpty() ? null : moveView(history.get(history.size() - 1), board))
                : played.get(played.size() - 1);

        List<GameView.Captured> captured = new ArrayList<>();
        for (Move m : history) {
            if (m.isCapture()) {
                captured.add(new GameView.Captured(
                        m.captured().color().name(),
                        String.valueOf(m.captured().type().symbol())));
            }
        }

        GameSession.Result result = session.result();
        String status = result != null ? result.reason() : game.status().name();
        String winner = null;
        if (result != null) {
            winner = result.winner().name();
        } else if (game.status() == ChessGame.Status.CHECKMATE) {
            winner = other(board.turn()).name();
        }

        GameClock clock = session.clock();
        Long whiteClock = clock == null ? null : clock.remaining(Color.WHITE, now);
        Long blackClock = clock == null ? null : clock.remaining(Color.BLACK, now);
        String running = clock == null || clock.running() == null ? null : clock.running().name();
        Integer increment = clock == null ? null : (int) clock.incrementMs();

        boolean canTakeBack = session.mode() == GameMode.HUMAN_VS_AI
                && clock == null
                && isOngoing(session)
                && history.size() >= 2
                && board.turn() == Color.WHITE;

        return new GameView(
                session.id(),
                session.mode().name(),
                board.turn().name(),
                status,
                board.isInCheck(board.turn()),
                pieces,
                game.legalMoves().stream().map(Move::uci).toList(),
                history.stream().map(Move::uci).toList(),
                last,
                played,
                session.aiEngine(),
                session.whiteBot() == null ? null : session.whiteBot().describe(),
                session.blackBot() == null ? null : session.blackBot().describe(),
                session.paused(),
                session.moveDelayMs(),
                captured,
                session.mode() == GameMode.HUMAN_VS_AI && session.blackBot() != null
                        ? session.blackBot().describe()
                        : null,
                winner,
                whiteClock,
                blackClock,
                running,
                increment,
                canTakeBack);
    }

    private static Color other(Color color) {
        return color == Color.WHITE ? Color.BLACK : Color.WHITE;
    }

    /** Describes a move that has just been applied to {@code board}. */
    private GameView.MoveView moveView(Move m, Board board) {
        Piece landed = board.piece(m.to());
        Color mover = landed.color();
        String pieceSymbol = m.promotion() != null ? "p" : String.valueOf(landed.type().symbol());

        String capturedSquare = null;
        if (m.isCapture()) {
            capturedSquare = m.enPassant()
                    ? Squares.name(m.to() + (mover == Color.WHITE ? -8 : 8))
                    : Squares.name(m.to());
        }
        return new GameView.MoveView(
                m.uci(),
                Squares.name(m.from()),
                Squares.name(m.to()),
                pieceSymbol,
                m.isCapture() ? String.valueOf(m.captured().type().symbol()) : null,
                capturedSquare,
                m.castle(),
                m.enPassant(),
                m.promotion() == null ? null : String.valueOf(m.promotion().symbol()));
    }
}
