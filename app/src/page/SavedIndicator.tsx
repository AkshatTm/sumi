import { CheckIcon } from '../theme/icons';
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
      className="inline-flex items-center gap-1 text-[12px] font-medium tabular-nums"
    >
      <CheckIcon size={12} />
      <span>Saved</span>
    </span>
  );
}
