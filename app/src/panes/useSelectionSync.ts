import { useEffect } from 'react';
import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';
import { useLayoutStore } from './layoutStore';

export function useSelectionSync(): void {
  const sectionId = usePageStore(
    (state) => state.activePage?.sectionId ?? null,
  );
  const notebookId = useTreeStore((state) =>
    sectionId === null
      ? null
      : (state.notebooks.find((nb) =>
          nb.sections.some((sec) => sec.id === sectionId),
        )?.id ?? null),
  );

  useEffect(() => {
    if (sectionId !== null) {
      useLayoutStore.getState().selectSection(notebookId, sectionId);
    }
  }, [sectionId, notebookId]);
}
