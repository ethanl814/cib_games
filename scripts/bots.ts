// Fill a server with bot players for rehearsals and load checks.
//
//   npm run bots -- --url https://your-app.onrender.com --n 12
//   npm run bots -- --url http://localhost:3000 --n 15 --strategy grim
//
// Bots play every game. Default strategy 'mix' spreads behaviours across the bots in each game
// (see scripts/bots/<game>.ts for the names). Bots join as "Bot 1".."Bot N" with PIN 0000,
// rejoin automatically if the connection drops, and run until you press Ctrl-C.

import { Bot } from './botlib.js';

const argv = process.argv.slice(2);
const arg = (name: string, def: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};

const url = arg('url', 'http://localhost:3000');
const n = Number(arg('n', '12'));
const strategy = arg('strategy', 'mix');
const prefix = arg('prefix', 'Bot');
const reactMs = Number(arg('react', '3000'));

const bots: Bot[] = [];
for (let i = 0; i < n; i++) {
  const b = new Bot({ url, name: `${prefix} ${i + 1}`, pin: '0000', strategy, index: i, reactMs });
  try {
    await b.connect();
    bots.push(b);
    console.log(`joined: ${b.name}`);
  } catch (e) {
    console.error(`${b.name}: ${(e as Error).message}`);
  }
}
console.log(`${bots.length} bots connected to ${url}. They play whenever the host starts a round. Ctrl-C to stop.`);

process.on('SIGINT', () => {
  for (const b of bots) b.disconnect();
  process.exit(0);
});
await new Promise(() => {});
