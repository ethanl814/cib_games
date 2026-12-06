// The stylesheet is shared by every game. One unclosed brace silently swallows every rule after
// it in the browser (this happened once in a merge), so check the structure here.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../client/src/styles.css', import.meta.url), 'utf8');

describe('styles.css', () => {
  it('has balanced braces and no rule opened inside another (outside @media)', () => {
    const stack: string[] = [];
    const lines = css.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\/\*.*?\*\//g, '');
      for (const ch of line) {
        if (ch === '{') {
          const parent = stack.at(-1);
          if (parent !== undefined && !parent.startsWith('@')) throw new Error(`line ${i + 1}: "${line.trim()}" opens inside "${parent}"`);
          stack.push(line.trim());
        } else if (ch === '}') {
          if (!stack.pop()) throw new Error(`line ${i + 1}: unmatched }`);
        }
      }
    }
    expect(stack).toEqual([]);
  });

  it('has no leftover merge-conflict markers', () => {
    expect(css).not.toMatch(/^(<<<<<<<|=======|>>>>>>>)/m);
  });

  it('styles every game and the shared chrome', () => {
    for (const sel of ['.throw-player', '.die', '.turf-layout', '.turf-map', '.peg-strip', '.sidebar', '.ros-step', '.screen']) expect(css).toContain(sel);
  });
});
