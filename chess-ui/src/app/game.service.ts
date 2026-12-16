import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { BotDifficulty, BotSetup, GameView, Hint } from './chess.models';

export type GameMode = 'HUMAN_VS_AI' | 'HUMAN_VS_HUMAN' | 'BOT_VS_BOT';

/** Options for a new game against a person or the computer. */
export interface NewGameOptions {
  aiDifficulty?: BotDifficulty;
  /** 0 or absent for no clock. */
  clockMinutes?: number;
  clockIncrementSeconds?: number;
}

@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly http = inject(HttpClient);

  create(mode: GameMode, options: NewGameOptions = {}): Observable<GameView> {
    return this.http.post<GameView>('/api/games', { mode, ...options });
  }

  createBotGame(setup: BotSetup): Observable<GameView> {
    return this.http.post<GameView>('/api/games', {
      mode: 'BOT_VS_BOT',
      whiteRating: setup.whiteRating,
      whiteDifficulty: setup.whiteDifficulty,
      blackRating: setup.blackRating,
      blackDifficulty: setup.blackDifficulty,
      moveDelayMs: setup.moveDelayMs,
    });
  }

  setPaused(id: string, paused: boolean): Observable<GameView> {
    return this.http.post<GameView>(`/api/games/${encodeURIComponent(id)}/${paused ? 'pause' : 'resume'}`, {});
  }

  setSpeed(id: string, moveDelayMs: number): Observable<GameView> {
    return this.http.post<GameView>(`/api/games/${encodeURIComponent(id)}/speed`, { moveDelayMs });
  }

  get(id: string): Observable<GameView> {
    return this.http.get<GameView>(`/api/games/${encodeURIComponent(id)}`);
  }

  move(id: string, uci: string): Observable<GameView> {
    return this.http.post<GameView>(`/api/games/${encodeURIComponent(id)}/moves`, { uci });
  }

  resign(id: string): Observable<GameView> {
    return this.http.post<GameView>(`/api/games/${encodeURIComponent(id)}/resign`, {});
  }

  takeBack(id: string): Observable<GameView> {
    return this.http.post<GameView>(`/api/games/${encodeURIComponent(id)}/takeback`, {});
  }

  hint(id: string): Observable<Hint> {
    return this.http.get<Hint>(`/api/games/${encodeURIComponent(id)}/hint`);
  }

  /** Live updates for everyone watching the game, including the other player. */
  watch(id: string, onView: (view: GameView) => void, onState: (open: boolean) => void): WebSocket {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${scheme}://${location.host}/ws/games/${encodeURIComponent(id)}`);
    socket.onopen = () => onState(true);
    socket.onclose = () => onState(false);
    socket.onmessage = (event: MessageEvent<string>) => {
      const data = JSON.parse(event.data);
      if (Array.isArray(data.pieces)) {
        onView(data as GameView);
      }
    };
    return socket;
  }
}
