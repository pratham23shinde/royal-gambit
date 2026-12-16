# Chess 3D

A 3D chess game with a Java Spring Boot server and an Angular + Three.js front end.

- **Rules engine (Java):** full legal move generation, check, checkmate, stalemate, castling, en passant, promotion, and the fifty-move rule.
- **AI opponent:** uses Stockfish over UCI when a Stockfish binary is installed. Otherwise it uses a built-in alpha-beta engine.
- **Live play:** WebSocket channel per game. Anyone with the invite link sees every move as it happens.
- **3D board:** procedural pieces, with a full animation for every move:
  - The attacking piece travels to the victim's square and strikes it.
  - Each piece type moves differently: pawns lunge, knights hop in a high arc, bishops spin, rooks slide, queens swoop and spin, kings step.
  - Captured pieces tip over and sink; queens collapse.
  - Castling moves the rook with the king, en passant removes the pawn from the square it stood on, and promotion shrinks the pawn while a new piece rises.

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

The status panel shows which engine answered last.

## Tests

```powershell
cd server
.\mvnw.cmd test
```

The rules tests cover move counts, Fool's mate, castling (including the king-has-moved case), en passant, promotion by capture, check detection and the built-in engine.

## Project layout

```
server/                     Spring Boot 4 server (Java 21)
  engine/                   Board, moves, rules and game status (no Spring)
  ai/                       Built-in engine and Stockfish UCI client
  game/                     REST controller, WebSocket handler, broadcaster
chess-ui/                   Angular 22 front end
  src/app/board-scene.ts    Three.js board, pieces and move animations
  src/app/app.ts            Game state, clicks, REST and WebSocket wiring
```
