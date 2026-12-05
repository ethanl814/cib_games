import type { FC } from 'react';
import type { Ack } from '../../../shared/types';
import { CartelHost } from './cartel/HostView';
import { CartelPlayer } from './cartel/PlayerView';
import { CartelScreen } from './cartel/ScreenView';
import { PegHost } from './peg/HostView';
import { PegPlayer } from './peg/PlayerView';
import { PegScreen } from './peg/ScreenView';
import { ThrowHost } from './throw/HostView';
import { ThrowPlayer } from './throw/PlayerView';
import { ThrowScreen } from './throw/ScreenView';

export interface PlayerViewProps {
  g: any;
  emit: (event: string, payload?: unknown) => Promise<Ack>;
  roundId: string;
  label: string;
  practice: boolean;
}
export interface HostViewProps {
  g: any;
  cmd: (cmd: string, args?: unknown) => Promise<Ack>;
  connected: Record<string, boolean>;
}
export interface ScreenViewProps {
  g: any;
  label: string;
  practice: boolean;
}

/** Browser-side components for each game. Add new games here (and in server/games/registry.ts). */
export const GAME_UI: Record<string, { Player: FC<PlayerViewProps>; Host: FC<HostViewProps>; Screen: FC<ScreenViewProps> }> = {
  cartel: { Player: CartelPlayer, Host: CartelHost, Screen: CartelScreen },
  throw: { Player: ThrowPlayer, Host: ThrowHost, Screen: ThrowScreen },
  peg: { Player: PegPlayer, Host: PegHost, Screen: PegScreen },
};
