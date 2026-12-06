import type { FC } from 'react';
import type { Ack } from '../../../shared/types';
import type { BriefingFn } from '../components/Briefing';
import { cartelBriefing } from './cartel/Briefing';
import { pegBriefing } from './peg/Briefing';
import { throwBriefing } from './throw/Briefing';
import { turfBriefing } from './turf/Briefing';
import { RulesText as CartelRulesText } from './cartel/common';
import { CartelHost } from './cartel/HostView';
import { CartelPlayer } from './cartel/PlayerView';
import { CartelScreen } from './cartel/ScreenView';
import { RulesText as PegRulesText } from './peg/common';
import { PegHost } from './peg/HostView';
import { PegPlayer } from './peg/PlayerView';
import { PegScreen } from './peg/ScreenView';
import { RulesText as ThrowRulesText } from './throw/common';
import { ThrowHost } from './throw/HostView';
import { ThrowPlayer } from './throw/PlayerView';
import { ThrowScreen } from './throw/ScreenView';
import { RulesText as TurfRulesText } from './turf/common';
import { TurfHost } from './turf/HostView';
import { TurfPlayer } from './turf/PlayerView';
import { TurfScreen } from './turf/ScreenView';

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

export interface GameUI {
  Player: FC<PlayerViewProps>;
  Host: FC<HostViewProps>;
  Screen: FC<ScreenViewProps>;
  /** The rules for the settings in force, from the player's game view (shown in the sidebar). */
  Rules: FC<{ g: any }>;
  /** One sentence: what you're trying to do. */
  summary: string;
  /** What players read before the round's clock starts. */
  briefing: BriefingFn;
}

/** Browser-side components for each game. Add new games here (and in server/games/registry.ts). */
export const GAME_UI: Record<string, GameUI> = {
  cartel: {
    Player: CartelPlayer,
    Host: CartelHost,
    Screen: CartelScreen,
    Rules: ({ g }) => <CartelRulesText rules={g.rules} totalPeriods={g.totalPeriods} />,
    briefing: cartelBriefing,
    summary: 'You make a market in one stock (fair value $100) with a few rivals. Customers trade with whoever quotes tightest. Quoting wide together pays; undercutting pays more, once. You only ever see your own fills.',
  },
  throw: {
    Player: ThrowPlayer,
    Host: ThrowHost,
    Screen: ThrowScreen,
    Rules: ({ g }) => <ThrowRulesText rules={g.rules} />,
    briefing: throwBriefing,
    summary: 'Trade contracts on which seat wins the hand. You own one seat, see its hidden card, and decide when it hits, which means you could throw it.',
  },
  turf: {
    Player: TurfPlayer,
    Host: TurfHost,
    Screen: TurfScreen,
    Rules: ({ g }) => <TurfRulesText rules={g.rules} />,
    briefing: turfBriefing,
    summary: 'Everyone puts a store on the same city map at once, and every customer walks to the nearest store. The busiest neighbourhood only pays if not everyone goes there.',
  },
  peg: {
    Player: PegPlayer,
    Host: PegHost,
    Screen: PegScreen,
    Rules: ({ g }) => <PegRulesText rules={g.rules} />,
    briefing: pegBriefing,
    summary: 'Break the currency peg, or defend it. An attack only pays if enough of the room attacks with you; the committee knows how strong the peg really is.',
  },
};
