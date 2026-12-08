import { useSavedStore } from './savedStore';

export function SavedIndicator() {
  const visible = useSavedStore((state) => state.visible);
  if (!visible) {
    return null;
  }
  return (
    <span
      data-testid="saved-indicator"
      role="status"
      style={{ color: 'var(--saved)' }}
      className="text-[12px]"
    >
      Saved
    </span>
  );
}
