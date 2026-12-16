# Royal Gambit

A 3D chess game with a Java Spring Boot server and an Angular + Three.js front end. Play the computer at three levels, play a friend on the same board or over a link, or watch two bots battle.

## Features

**Playing**
- **Against the computer:** Easy, Medium or Hard. Easy makes mistakes, Medium plays like a club player, and Hard searches deepest and uses Stockfish when it is installed.
- **Two players:** share the invite link and play live. Every move appears on both screens as it happens.
- **Bot vs bot:** pick a rating and difficulty for Bot 1 and Bot 2, set the pace, and pause or resume.
- **Chess clocks:** no clock, 1+0 Bullet, 3+2 Blitz or 10+0 Rapid. The server keeps the time, adds the increment, and ends the game on time.
- **Help and undo:** three hints per game, a takeback of your last move and the computer's reply (untimed games against the computer), and resign with a confirmation tap.
- **Rules:** full legal move generation, check, checkmate, stalemate, castling, en passant, promotion with a piece picker, and the fifty-move rule.

**Look and feel**
- **3D board:** procedural Staunton-style pieces, four board finishes (Walnut & Maple, Carrara & Black Marble, Ebony & Ivory, Emerald & Cream) and two piece finishes (Ivory & Ebony, Marble & Gold).
- **Rooms that match the set:** the backdrop, table, light and page glow change with the board finish. The light beam and dust follow the piece finish.
- **Move animation:** the attacking piece travels to the victim's square and strikes it. Each piece moves in its own way: pawns lunge, knights hop, bishops spin, rooks slide, queens swoop and kings step. Captured pieces tip over and sink, and castling moves the rook with the king.
- **Live feedback:** the last move is traced, check is highlighted, a checkmate sends confetti, and a game-over card shows the result and your record.

**Progress**
- **Record:** wins, losses, draws, win rate and streak against the computer, kept in your browser.
- **Achievements:** ten badges, such as First blood, Castle, Crowned, Club champion and Against the clock. Unlocks show as a toast.
- **Keyboard:** `N` new game, `H` hint, `U` take back, `R` resign, `Esc` clears a selection.

## Run it

Two terminals, started from this folder.

**Server** (needs Java 21 or later; the Maven wrapper is included):

```powershell
cd server
.\mvnw.cmd spring-boot:run
```

**Front end** (needs a current Node.js LTS release):

```powershell
cd chess-ui
npm install
npm start
```

Open http://localhost:4200. The dev server proxies `/api` and `/ws` to the Spring Boot server on port 8080.

### Optional: Stockfish

Install a Stockfish binary, then point the server at it in `server/src/main/resources/application.properties`:

```properties
chess.stockfish.path=C:/path/to/stockfish.exe
chess.stockfish.move-time-ms=700
```

When Stockfish is available, the Hard level uses it. Easy and Medium always use the built-in engine, so their mistakes stay realistic. The status panel shows which engine answered last.

## API

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/api/games` | Create a game. Body: `mode` (`HUMAN_VS_AI`, `HUMAN_VS_HUMAN` or `BOT_VS_BOT`), `aiDifficulty`, `clockMinutes`, `clockIncrementSeconds`, and for bot games `whiteRating`, `whiteDifficulty`, `blackRating`, `blackDifficulty`, `moveDelayMs`. |
| `GET` | `/api/games/{id}` | Current game state. |
| `POST` | `/api/games/{id}/moves` | Play a move in UCI notation, for example `{"uci": "e2e4"}`. |
| `POST` | `/api/games/{id}/resign` | Resign for the side to move. |
| `POST` | `/api/games/{id}/takeback` | Take back the last move and the computer's reply. |
| `GET` | `/api/games/{id}/hint` | The suggested move for the side to move. |
| `POST` | `/api/games/{id}/pause`, `/resume`, `/speed` | Control a bot game. |
| `WS` | `/ws/games/{id}` | Live game updates for everyone watching. |

## Tests

```powershell
cd server
.\mvnw.cmd test
```

The suite has 32 tests:
- **Rules:** move counts, Fool's mate, castling (including the king-has-moved case), en passant, promotion by capture and check detection.
- **Engine:** the built-in bot's choices and its difficulty settings.
- **Games:** clock timing and increments, resignation, takeback, hints, and the rules for when each is allowed.

The front end builds with `npx ng build --configuration production`.

## Project layout

```
server/                     Spring Boot 4 server (Java 21)
  engine/                   Board, moves, rules and game status (no Spring)
  ai/                       Built-in bot and Stockfish UCI client
  game/                     REST controller, clocks, game service, WebSocket
chess-ui/                   Angular 22 front end
  src/app/board-scene.ts    Three.js board, room, pieces and move animations
  src/app/board-themes.ts   Board and piece finishes and their room palettes
  src/app/pieces.ts         Procedural piece geometry
  src/app/app.ts            Game state, clocks, stats, achievements, REST and WebSocket
```
