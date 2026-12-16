package dev.prathamesh.chess.ai;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;

/**
 * Talks to a Stockfish binary over the UCI protocol. Returns empty when the
 * binary is missing or stops responding, so callers can fall back.
 */
public final class StockfishAi implements AutoCloseable {

    private final String path;
    private final int moveTimeMs;
    private Process process;
    private BufferedWriter out;
    private BufferedReader in;

    public StockfishAi(String path, int moveTimeMs) {
        this.path = path;
        this.moveTimeMs = moveTimeMs;
    }

    /** @param uciMoves moves played so far from the start position, in UCI notation */
    public synchronized Optional<String> bestMove(List<String> uciMoves) {
        try {
            ensureStarted();
            String position = "position startpos" + (uciMoves.isEmpty() ? "" : " moves " + String.join(" ", uciMoves));
            send(position);
            send("go movetime " + moveTimeMs);
            String line = readUntil("bestmove ");
            String move = line.substring("bestmove ".length()).trim().split("\\s+")[0];
            return "(none)".equals(move) ? Optional.empty() : Optional.of(move);
        } catch (IOException e) {
            reset();
            return Optional.empty();
        }
    }

    private void ensureStarted() throws IOException {
        if (process != null && process.isAlive()) {
            return;
        }
        process = new ProcessBuilder(path).redirectErrorStream(true).start();
        out = new BufferedWriter(new OutputStreamWriter(process.getOutputStream(), StandardCharsets.UTF_8));
        in = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8));
        send("uci");
        readUntil("uciok");
        send("isready");
        readUntil("readyok");
    }

    private void send(String command) throws IOException {
        out.write(command);
        out.newLine();
        out.flush();
    }

    private String readUntil(String prefix) throws IOException {
        String line;
        while ((line = in.readLine()) != null) {
            if (line.startsWith(prefix)) {
                return line;
            }
        }
        throw new IOException("Stockfish closed before answering " + prefix);
    }

    private void reset() {
        if (process != null) {
            process.destroyForcibly();
        }
        process = null;
    }

    @Override
    public synchronized void close() {
        if (process != null) {
            try {
                send("quit");
            } catch (IOException ignored) {
                // process may already be gone
            }
            reset();
        }
    }
}
