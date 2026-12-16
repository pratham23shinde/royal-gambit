package dev.prathamesh.chess.game;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import tools.jackson.databind.ObjectMapper;

/** Keeps track of live WebSocket viewers per game and pushes state to them. */
@Component
public class GameBroadcaster {

    private final Map<String, Set<WebSocketSession>> viewers = new ConcurrentHashMap<>();
    private final ObjectMapper json;

    public GameBroadcaster(ObjectMapper json) {
        this.json = json;
    }

    public void register(String gameId, WebSocketSession session) {
        viewers.computeIfAbsent(gameId, id -> ConcurrentHashMap.newKeySet()).add(session);
    }

    public void unregister(String gameId, WebSocketSession session) {
        Set<WebSocketSession> set = viewers.get(gameId);
        if (set != null) {
            set.remove(session);
        }
    }

    public void publish(GameView view) {
        Set<WebSocketSession> set = viewers.get(view.id());
        if (set == null || set.isEmpty()) {
            return;
        }
        String payload = json.writeValueAsString(view);
        for (WebSocketSession session : set) {
            if (!session.isOpen()) {
                set.remove(session);
                continue;
            }
            try {
                session.sendMessage(new TextMessage(payload));
            } catch (IOException e) {
                set.remove(session);
            }
        }
    }
}
