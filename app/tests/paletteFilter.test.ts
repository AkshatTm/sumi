import { describe, expect, it } from 'vitest';
import { COMMAND_REGISTRY } from '../src/app/commands';
import { paletteFilter, rankCommands } from '../src/palette/paletteFilter';

function rank(search: string): string[] {
  return rankCommands(COMMAND_REGISTRY, search).map((cmd) => cmd.id);
}

describe('command palette ranking (NV-04)', () => {
  it('ranks a title matching every typed word first', () => {
    expect(rank('move page')[0]).toBe('page.move');
    expect(rank('zoom page')[0]).toBe('view.zoomPageWidth');
    expect(rank('notebook settings')[0]).toBe(
      COMMAND_REGISTRY.find((cmd) => cmd.title === 'Notebook Settings: Fonts')
        ?.id,
    );
  });

  it('still matches fuzzily and by keyword', () => {
    expect(rank('palette')).toContain('nav.palette');
    expect(paletteFilter('Move Page to Section', 'zzzz', [])).toBe(0);
  });

  it('command titles are unique so titles can be palette values', () => {
    const titles = COMMAND_REGISTRY.map((cmd) => cmd.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
});
