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
    expect(rank('pal')).toContain('nav.palette');
    expect(paletteFilter('Move Page to Section', 'zzzz', [])).toBe(0);
  });

  it('excludes noisy scattered matches when direct or prefix matches exist', () => {
    const moveResults = rank('move page');
    expect(moveResults).toEqual(['page.move']);
    expect(moveResults).not.toContain('block.moveUp');
    expect(moveResults).not.toContain('block.moveDown');

    const zoomResults = rank('zoom page');
    expect(zoomResults).toEqual(['view.zoomPageWidth']);
    expect(zoomResults).not.toContain('view.zoomIn');
    expect(zoomResults).not.toContain('view.zoomOut');

    expect(
      paletteFilter('Move Block Up', 'move page', ['block.moveUp', 'Blocks']),
    ).toBe(0);
  });

  it('command titles are unique so titles can be palette values', () => {
    const titles = COMMAND_REGISTRY.map((cmd) => cmd.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
});
