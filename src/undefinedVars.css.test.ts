import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const css = read('src/index.css');

describe('theme variables', () => {
  it('gives the split button with groups a defined background', () => {
    expect(css).toMatch(/\.split-select-inline-btn\.with-dots\s*\{\s*background:\s*var\(--bg\);/);
  });

  it('does not reference the undefined --bg-1 or --card variables', () => {
    expect(css).not.toMatch(/var\(--(bg-1|card)\s*[,)]/);
  });

  it('colours design specimen text accents with the text-safe accent', () => {
    const config = JSON.parse(read('docs/design/specimen.config.json'));
    expect(config.specimenThemeMap['--spec-accent']).toBe('var(--topbar-accent)');
  });
});
