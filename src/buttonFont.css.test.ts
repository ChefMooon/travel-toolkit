import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

describe('button font', () => {
  it('makes every button inherit the surrounding font', () => {
    expect(css).toMatch(/^button\s*\{\s*font-family:\s*inherit;\s*\}/m);
  });
});
