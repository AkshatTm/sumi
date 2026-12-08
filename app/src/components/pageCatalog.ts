import type { NotebookNode } from '../ipc/types';

export interface PageCatalogItem {
  pageId: string;
  sectionId: string;
  notebookId: string;
  title: string;
  notebookName: string;
  sectionName: string;
  updatedAt: number;
}

export function buildPageCatalog(
  notebooks: readonly NotebookNode[],
): PageCatalogItem[] {
  const items: PageCatalogItem[] = [];
  for (const nb of notebooks) {
    for (const sec of nb.sections) {
      for (const page of sec.pages) {
        items.push({
          pageId: page.id,
          sectionId: sec.id,
          notebookId: nb.id,
          title: page.title || 'Untitled',
          notebookName: nb.name,
          sectionName: sec.name,
          updatedAt: page.updatedAt,
        });
      }
    }
  }
  return items;
}

function subsequenceScore(
  queryLower: string,
  targetLower: string,
): number | null {
  let qi = 0;
  let score = 0;
  let consecutive = 0;

  for (let ti = 0; ti < targetLower.length && qi < queryLower.length; ti += 1) {
    if (targetLower[ti] === queryLower[qi]) {
      consecutive += 1;
      const isBoundary =
        ti === 0 ||
        targetLower[ti - 1] === ' ' ||
        targetLower[ti - 1] === '-' ||
        targetLower[ti - 1] === '_';
      score += 10 + consecutive * 4 + (isBoundary ? 8 : 0);
      qi += 1;
    } else {
      consecutive = 0;
    }
  }

  return qi === queryLower.length ? score : null;
}

export function fuzzyMatchScore(
  query: string,
  primary: string,
  secondary = '',
): number | null {
  const q = query.trim().toLowerCase();
  if (q.length === 0) {
    return 0;
  }

  const p = primary.toLowerCase();
  if (p === q) {
    return 1000;
  }
  if (p.startsWith(q)) {
    return 800 - p.length * 0.1;
  }
  const primarySubIdx = p.indexOf(q);
  if (primarySubIdx !== -1) {
    return 600 - primarySubIdx * 2 - p.length * 0.1;
  }

  const primaryFuzzy = subsequenceScore(q, p);
  if (primaryFuzzy !== null) {
    return 300 + primaryFuzzy - p.length * 0.05;
  }

  if (secondary.length > 0) {
    const combined = `${p} ${secondary.toLowerCase()}`;
    const combinedSubIdx = combined.indexOf(q);
    if (combinedSubIdx !== -1) {
      return 200 - combinedSubIdx * 0.5;
    }
    const combinedFuzzy = subsequenceScore(q, combined);
    if (combinedFuzzy !== null) {
      return 50 + combinedFuzzy * 0.5;
    }
  }

  return null;
}

export function scrollElementIntoViewSafe(element: Element | null): void {
  if (element && typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }
}
