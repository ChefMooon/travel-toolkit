/// <reference types="vitest" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

function mediaContents(query: string): string[] {
  const contents: string[] = [];
  const marker = `@media ${query}`;
  let offset = 0;

  while (true) {
    const start = css.indexOf(marker, offset);
    if (start < 0) break;
    const open = css.indexOf('{', start + marker.length);
    if (open < 0) break;

    let depth = 1;
    let end = open + 1;
    while (end < css.length && depth > 0) {
      if (css[end] === '{') depth += 1;
      if (css[end] === '}') depth -= 1;
      end += 1;
    }
    contents.push(css.slice(open + 1, end - 1));
    offset = end;
  }

  return contents;
}

describe('EditRow responsive CSS', () => {
  it('keeps every P2 edit-row text control at least 16px through 767px', () => {
    const blocks = mediaContents('(max-width: 767px)');
    const expectedSelectors = [
      '.edit-row .ef-inp',
      '.edit-row .shared-select.ef-select',
      '.edit-row .type-trigger-btn.type-picker-form-trigger',
      '.edit-row .segmented-field .segmented-option',
      '.edit-row .date-picker-control input',
      '.edit-row .markup-row label',
      '.edit-row .markup-reset-btn',
      '.edit-row .edit-acts .btn-save',
      '.edit-row .edit-acts .btn-cancel',
    ];
    const sizesBySelector = new Map<string, number[]>();

    for (const block of blocks) {
      const rules = block.matchAll(/([^{}]+)\{([^{}]*)\}/g);
      for (const [, selector, body] of rules) {
        const selectors = (selector ?? '').split(',').map((part) => part.trim());
        const sizes = [...(body ?? '').matchAll(/font-size\s*:\s*([\d.]+)px\s*;/g)];
        for (const part of selectors) {
          if (!expectedSelectors.includes(part)) continue;
          const recorded = sizesBySelector.get(part) ?? [];
          recorded.push(...sizes.map(([, size]) => Number(size)));
          sizesBySelector.set(part, recorded);
        }
      }
    }

    for (const selector of expectedSelectors) {
      const sizes = sizesBySelector.get(selector) ?? [];
      expect(sizes.length, `${selector} has a mobile font-size declaration`).toBeGreaterThan(0);
      for (const size of sizes) expect(size, `${selector} font-size`).toBeGreaterThanOrEqual(16);
    }
  });
});
