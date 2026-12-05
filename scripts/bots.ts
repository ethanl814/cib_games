// Fill a server with bot players for rehearsals and load checks.
//
//   npm run bots -- --url https://your-app.onrender.com --n 12
//   npm run bots -- --url http://localhost:3000 --n 15 --strategy grim
//
// Strategies: mix (default), collude, undercut, grim, random, idle. Bots join as "Bot 1".."Bot N"
// with PIN 0000, rejoin automatically if the connection drops, and run until you press Ctrl-C.

import { Bot, type CartelStrategy } from './botlib.js';

const argv = process.argv.slice(2);
const arg = (name: string, def: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};

const url = arg('url', 'http://localhost:3000');
const n = Number(arg('n', '12'));
const strategy = arg('strategy', 'mix');
const prefix = arg('prefix', 'Bot');
const mix: CartelStrategy[] = ['grim', 'collude', 'undercut', 'random'];

const bots: Bot[] = [];
for (let i = 0; i < n; i++) {
  const strat = (strategy === 'mix' ? mix[i % mix.length] : strategy) as CartelStrategy;
  const b = new Bot({ url, name: `${prefix} ${i + 1}`, pin: '0000', strategy: strat, reactMs: 3000 });
  try {
    await b.connect();
    bots.push(b);
    console.log(`joined: ${b.name} (${strat})`);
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
