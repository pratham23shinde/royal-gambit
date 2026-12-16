package dev.prathamesh.chess.game;

import java.util.Map;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import dev.prathamesh.chess.ai.BotEngine;

@RestController
@RequestMapping("/api/games")
public class GameController {

    /**
     * Creates a game. For {@code BOT_VS_BOT}, each side needs a rating (400 to 2800) and a
     * difficulty (EASY, MEDIUM or HARD). {@code moveDelayMs} sets the pace of bot games.
     * {@code aiDifficulty} sets the computer's level in games against it. {@code clockMinutes}
     * (0 or absent for no clock) and {@code clockIncrementSeconds} set the time control.
     */
    public record CreateGameRequest(
            GameMode mode,
            Integer whiteRating,
            Integer blackRating,
            String whiteDifficulty,
            String blackDifficulty,
            Integer moveDelayMs,
            String aiDifficulty,
            Integer clockMinutes,
            Integer clockIncrementSeconds) {
    }

    public record MoveRequest(@NotBlank String uci) {
    }

    public record SpeedRequest(@NotNull Integer moveDelayMs) {
    }

    private final GameService games;

    public GameController(GameService games) {
        this.games = games;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public GameView create(@RequestBody(required = false) CreateGameRequest request) {
        if (request != null && request.mode() == GameMode.BOT_VS_BOT) {
            BotEngine.Config white = config(request.whiteRating(), request.whiteDifficulty());
            BotEngine.Config black = config(request.blackRating(), request.blackDifficulty());
            return games.createBotGame(new GameService.BotSetup(white, black, request.moveDelayMs()));
        }
        GameMode mode = request == null || request.mode() == null ? GameMode.HUMAN_VS_AI : request.mode();
        BotEngine.Config level = mode == GameMode.HUMAN_VS_AI
                ? computerLevel(request == null ? null : request.aiDifficulty())
                : null;
        return games.create(mode, level, clockFor(request));
    }

    @GetMapping("/{id}")
    public GameView get(@PathVariable String id) {
        requireGame(id);
        return games.get(id);
    }

    @PostMapping("/{id}/moves")
    public GameView move(@PathVariable String id, @Valid @RequestBody MoveRequest request) {
        requireGame(id);
        return games.play(id, request.uci().trim().toLowerCase());
    }

    @PostMapping("/{id}/resign")
    public GameView resign(@PathVariable String id) {
        requireGame(id);
        return games.resign(id);
    }

    @PostMapping("/{id}/takeback")
    public GameView takeBack(@PathVariable String id) {
        requireGame(id);
        return games.takeBack(id);
    }

    @GetMapping("/{id}/hint")
    public GameService.Hint hint(@PathVariable String id) {
        requireGame(id);
        return games.hint(id);
    }

    @PostMapping("/{id}/pause")
    public GameView pause(@PathVariable String id) {
        requireGame(id);
        return games.setPaused(id, true);
    }

    @PostMapping("/{id}/resume")
    public GameView resume(@PathVariable String id) {
        requireGame(id);
        return games.setPaused(id, false);
    }

    @PostMapping("/{id}/speed")
    public GameView speed(@PathVariable String id, @Valid @RequestBody SpeedRequest request) {
        requireGame(id);
        return games.setSpeed(id, request.moveDelayMs());
    }

    private void requireGame(String id) {
        if (!games.exists(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No game with id " + id);
        }
    }

    private static BotEngine.Config config(Integer rating, String difficulty) {
        if (rating == null || difficulty == null) {
            throw new IllegalArgumentException("Each bot needs a rating and a difficulty");
        }
        return new BotEngine.Config(rating, BotEngine.Difficulty.valueOf(difficulty.trim().toUpperCase()));
    }

    /**
     * The computer's level for a difficulty. The rating sets how far it searches; the difficulty
     * sets how often it slips. Easy plays loosely, Medium is club strength, Hard searches deepest.
     */
    static BotEngine.Config computerLevel(String difficulty) {
        if (difficulty == null || difficulty.isBlank()) {
            return new BotEngine.Config(1400, BotEngine.Difficulty.MEDIUM);
        }
        return switch (difficulty.trim().toUpperCase()) {
            case "EASY" -> new BotEngine.Config(800, BotEngine.Difficulty.EASY);
            case "MEDIUM" -> new BotEngine.Config(1400, BotEngine.Difficulty.MEDIUM);
            case "HARD" -> new BotEngine.Config(1900, BotEngine.Difficulty.HARD);
            default -> throw new IllegalArgumentException("Difficulty must be EASY, MEDIUM or HARD");
        };
    }

    /** The clock for a new game, or null when the game is untimed. */
    static GameClock clockFor(CreateGameRequest request) {
        if (request == null || request.clockMinutes() == null || request.clockMinutes() == 0) {
            return null;
        }
        int minutes = request.clockMinutes();
        if (minutes < 1 || minutes > 60) {
            throw new IllegalArgumentException("Clock minutes must be between 1 and 60");
        }
        int increment = request.clockIncrementSeconds() == null ? 0 : request.clockIncrementSeconds();
        if (increment < 0 || increment > 60) {
            throw new IllegalArgumentException("Increment must be between 0 and 60 seconds");
        }
        return new GameClock(minutes * 60_000L, increment * 1_000L);
    }

    @ExceptionHandler({IllegalArgumentException.class, IllegalStateException.class})
    public ResponseEntity<Map<String, String>> badRequest(RuntimeException e) {
        return ResponseEntity.badRequest().body(Map.of("error", String.valueOf(e.getMessage())));
    }
}
