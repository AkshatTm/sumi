export function createSketchRevAttribute() {
  return {
    default: 0,
    parseHTML: (element: HTMLElement) => {
      const parsed = Number(element.getAttribute('data-sketch-rev') ?? '0');
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const parsed = Number(attributes.sketchRev ?? 0);
      const rev =
        Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
      return rev > 0 ? { 'data-sketch-rev': String(rev) } : {};
    },
  };
}
