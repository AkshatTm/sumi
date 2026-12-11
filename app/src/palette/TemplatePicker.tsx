import { useCallback, useEffect, useState } from 'react';
import { AtelierModal } from '../components/AtelierModal';
import { createEmptyDocJson } from '../ipc/client';
import type { TemplateRecord } from '../ipc/types';
import { usePageStore } from '../stores/pageStore';
import { PlusIcon } from '../theme/icons';

export interface TemplatePickerProps {
  open: boolean;
  onClose: () => void;
}

const BUILTIN_TEMPLATE_IDS = new Set([
  'blank',
  'algorithm',
  'rust-concept',
  'system-design',
]);

function formatTemplateJson(docJson: string): string {
  try {
    return JSON.stringify(JSON.parse(docJson), null, 2);
  } catch {
    return docJson;
  }
}

function slugifyTemplateId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function focusPageTitleInput(): void {
  window.setTimeout(() => {
    const titleEl = document.querySelector<HTMLInputElement>(
      '[data-testid="page-title-input"]',
    );
    if (titleEl) {
      titleEl.focus();
      titleEl.select();
    }
  }, 0);
}

export function TemplatePicker({ open, onClose }: TemplatePickerProps) {
  const templates = usePageStore((state) => state.templates);
  const loadTemplates = usePageStore((state) => state.loadTemplates);
  const upsertTemplate = usePageStore((state) => state.upsertTemplate);
  const deleteTemplate = usePageStore((state) => state.deleteTemplate);
  const createPageFromTemplate = usePageStore(
    (state) => state.createPageFromTemplate,
  );

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [editing, setEditing] = useState<{
    isNew: boolean;
    id: string;
    name: string;
    docJson: string;
  } | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setEditing(null);
      setEditorError(null);
      return;
    }
    setSelectedIndex(0);
    void loadTemplates();
  }, [open, loadTemplates]);

  const handleSelectTemplate = useCallback(
    async (template: TemplateRecord) => {
      await createPageFromTemplate(template.id, 'Untitled');
      onClose();
      focusPageTitleInput();
    },
    [createPageFromTemplate, onClose],
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (editing !== null) {
          event.preventDefault();
          event.stopPropagation();
          setEditing(null);
          setEditorError(null);
        }
        return;
      }

      if (editing !== null || templates.length === 0) {
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex((prev) => (prev + 1) % templates.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex(
          (prev) => (prev - 1 + templates.length) % templates.length,
        );
      } else if (event.key === 'Enter') {
        const activeTarget = document.activeElement;
        if (
          activeTarget instanceof HTMLElement &&
          activeTarget.closest('[data-template-action="true"]') !== null
        ) {
          return;
        }
        const chosen = templates[selectedIndex];
        if (chosen) {
          event.preventDefault();
          event.stopPropagation();
          void handleSelectTemplate(chosen);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, editing, templates, selectedIndex, handleSelectTemplate]);

  if (!open) {
    return null;
  }

  const startNewTemplate = () => {
    setEditorError(null);
    setEditing({
      isNew: true,
      id: '',
      name: '',
      docJson: formatTemplateJson(createEmptyDocJson()),
    });
  };

  const startEditTemplate = (template: TemplateRecord) => {
    setEditorError(null);
    setEditing({
      isNew: false,
      id: template.id,
      name: template.name,
      docJson: formatTemplateJson(template.docJson),
    });
  };

  const handleSaveTemplate = async () => {
    if (!editing) {
      return;
    }
    const cleanName = editing.name.trim();
    const cleanId =
      editing.id.trim().length > 0
        ? editing.id.trim()
        : slugifyTemplateId(cleanName);
    if (cleanName.length === 0) {
      setEditorError('Template name is required.');
      return;
    }
    if (cleanId.length === 0) {
      setEditorError('Template id is required.');
      return;
    }
    try {
      const parsed = JSON.parse(editing.docJson) as unknown;
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        (parsed as { type?: unknown }).type !== 'doc'
      ) {
        setEditorError('Document JSON must have "type": "doc".');
        return;
      }
      const compactJson = JSON.stringify(parsed);
      await upsertTemplate(cleanId, cleanName, compactJson);
      setEditing(null);
      setEditorError(null);
    } catch (error) {
      setEditorError(
        error instanceof Error ? error.message : 'Invalid template JSON',
      );
    }
  };

  return (
    <AtelierModal
      open={open}
      onClose={onClose}
      ariaLabel="New page from template"
      testId="template-picker"
      backdropTestId="template-picker-backdrop"
      width="560px"
      topOffset="pt-[14vh]"
      closeLabel="Close template picker"
      allowEscape={editing === null}
    >
      <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-3">
        <h2 className="m-0 text-[14px] font-semibold tracking-[-0.01em] text-[var(--text)]">
          {editing
            ? editing.isNew
              ? 'New Template'
              : `Edit Template: ${editing.name}`
            : 'New Page from Template'}
        </h2>
        {editing === null && (
          <button
            type="button"
            data-testid="new-template-btn"
            data-template-action="true"
            onClick={startNewTemplate}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-page)] text-[12px] text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-[0.98] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
          >
            <PlusIcon size={13} />
            <span>New Template</span>
          </button>
        )}
      </div>

      {editing !== null ? (
        <div data-testid="template-editor" className="p-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-[12px] text-[var(--text-muted)]">
            <span>Name</span>
            <input
              type="text"
              data-testid="template-editor-name"
              value={editing.name}
              onChange={(event) =>
                setEditing((prev) =>
                  prev ? { ...prev, name: event.target.value } : null,
                )
              }
              placeholder="Template name"
              className="px-2.5 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="flex flex-col gap-1 text-[12px] text-[var(--text-muted)]">
            <span>ID</span>
            <input
              type="text"
              data-testid="template-editor-id"
              value={editing.id}
              disabled={!editing.isNew}
              onChange={(event) =>
                setEditing((prev) =>
                  prev ? { ...prev, id: event.target.value } : null,
                )
              }
              placeholder="custom-template"
              className="px-2.5 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
          </label>

          <label className="flex flex-col gap-1 text-[12px] text-[var(--text-muted)]">
            <span>Document JSON</span>
            <textarea
              data-testid="template-editor-json"
              rows={8}
              value={editing.docJson}
              onChange={(event) =>
                setEditing((prev) =>
                  prev ? { ...prev, docJson: event.target.value } : null,
                )
              }
              style={{ fontFamily: 'var(--font-code)' }}
              className="px-2.5 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[12px] text-[var(--text)] resize-y focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          {editorError !== null && (
            <div
              data-testid="template-editor-error"
              className="text-[12px] text-[var(--mode-erase)]"
            >
              {editorError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              data-testid="template-editor-cancel"
              onClick={() => {
                setEditing(null);
                setEditorError(null);
              }}
              className="px-3 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--line-strong)] active:scale-[0.98] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="template-editor-save"
              onClick={() => void handleSaveTemplate()}
              className="px-3 py-1.5 rounded-[6px] border border-transparent bg-[var(--accent)] text-[12px] font-medium text-[#0F1013] hover:bg-[var(--accent-hover)] active:scale-[0.98] cursor-pointer transition-[transform,background-color] duration-[140ms]"
            >
              Save Template
            </button>
          </div>
        </div>
      ) : (
        <div className="p-2 flex flex-col gap-1 max-h-[380px] overflow-y-auto">
          {templates.length === 0 ? (
            <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
              No templates found.
            </div>
          ) : (
            templates.map((tpl, index) => {
              const isSelected = index === selectedIndex;
              return (
                <div
                  key={tpl.id}
                  className={`rounded-[6px] px-2.5 py-1.5 flex items-center justify-between gap-2 transition-colors duration-[120ms] ${
                    isSelected
                      ? 'bg-[var(--bg-selected)]'
                      : 'bg-transparent hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`template-item-${tpl.id}`}
                    onMouseEnter={() => setSelectedIndex(index)}
                    onClick={() => void handleSelectTemplate(tpl)}
                    className="flex-1 min-w-0 text-left bg-transparent border-0 p-0 cursor-pointer flex items-center justify-between gap-3"
                  >
                    <span
                      className={`text-[13px] truncate ${
                        isSelected
                          ? 'font-medium text-[var(--text)]'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {tpl.name}
                    </span>
                    <span
                      style={{ fontFamily: 'var(--font-code)' }}
                      className="text-[11px] text-[var(--text-faint)] shrink-0"
                    >
                      {tpl.id}
                    </span>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      data-testid={`template-edit-${tpl.id}`}
                      data-template-action="true"
                      onClick={() => startEditTemplate(tpl)}
                      className="px-2 py-0.5 rounded-[5px] border border-[var(--line)] bg-[var(--bg-page)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--line-strong)] active:scale-[0.98] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
                    >
                      Edit
                    </button>

                    {!BUILTIN_TEMPLATE_IDS.has(tpl.id) && (
                      <button
                        type="button"
                        data-testid={`template-delete-${tpl.id}`}
                        data-template-action="true"
                        onClick={() => void deleteTemplate(tpl.id)}
                        className="px-2 py-0.5 rounded-[5px] border border-[var(--line)] bg-[var(--bg-page)] text-[11px] text-[var(--text-muted)] hover:text-[var(--mode-erase)] hover:border-[var(--mode-erase)] active:scale-[0.98] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
                      >
                        Del
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </AtelierModal>
  );
}
