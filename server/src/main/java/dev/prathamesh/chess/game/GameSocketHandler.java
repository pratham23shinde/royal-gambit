package dev.prathamesh.chess.game;

import java.net.URI;
import java.util.Map;

import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import tools.jackson.databind.ObjectMapper;

/**
 * Live multiplayer channel at /ws/games/{id}. Each viewer gets the current
 * position on connect and every move afterwards. Players send a UCI move
 * string (for example "e2e4") as a text message.
 */
@Component
public class GameSocketHandler extends TextWebSocketHandler {

    private final GameService games;
    private final GameBroadcaster broadcaster;
    private final ObjectMapper json;

    public GameSocketHandler(GameService games, GameBroadcaster broadcaster, ObjectMapper json) {
        this.games = games;
        this.broadcaster = broadcaster;
        this.json = json;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws Exception {
        String id = gameId(session);
        if (id == null || !games.exists(id)) {
            session.close(CloseStatus.POLICY_VIOLATION.withReason("Unknown game"));
            return;
        }
        broadcaster.register(id, session);
        session.sendMessage(new TextMessage(json.writeValueAsString(games.get(id))));
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        String id = gameId(session);
        try {
            games.play(id, message.getPayload().trim().toLowerCase());
        } catch (IllegalArgumentException | IllegalStateException e) {
            session.sendMessage(new TextMessage(json.writeValueAsString(Map.of("error", e.getMessage()))));
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        String id = gameId(session);
        if (id != null) {
            broadcaster.unregister(id, session);
        }
    }

    private String gameId(WebSocketSession session) {
        URI uri = session.getUri();
        if (uri == null) {
            return null;
        }
        String path = uri.getPath();
        return path.substring(path.lastIndexOf('/') + 1);
    }
}
