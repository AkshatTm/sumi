import { useEditorUiStore } from '../stores/editorUiStore';
import { usePageStore } from '../stores/pageStore';

export function formatPageCreated(timestamp: number): string {
  const ms =
    timestamp > 0 && timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const datePart = date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const timePart = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}      ${timePart}`;
}

export function PageHeader() {
  const title = usePageStore((state) => state.activePage?.title ?? '');
  const createdAt = usePageStore((state) => state.activePage?.createdAt ?? 0);
  const updateTitle = usePageStore((state) => state.updateTitle);

  return (
    <header data-testid="page-header" className="pb-3">
      <input
        type="text"
        data-testid="page-title-input"
        aria-label="Page title"
        value={title}
        onChange={(event) => updateTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
            useEditorUiStore.getState().activeEditor?.commands.focus('start');
          }
        }}
        placeholder="Untitled"
        style={{ fontFamily: 'var(--font-page, var(--font-ui))' }}
        className="w-full bg-transparent border-0 p-0 text-[30px] leading-[1.25] font-light text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none"
      />
      <div
        data-testid="page-title-underline"
        aria-hidden="true"
        className="mt-1 w-[340px] h-px bg-[#4a4a4a]"
      />
      <div
        data-testid="page-date"
        className="mt-2 text-[12px] text-[var(--text-muted)] whitespace-pre"
      >
        {formatPageCreated(createdAt)}
      </div>
    </header>
  );
}
