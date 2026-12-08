import { Mark, mergeAttributes } from '@tiptap/react';

const PAGE_LINK_PREFIX = 'sumi://page/';

export function extractPageIdFromLinkHref(href: string | null): string {
  if (!href?.startsWith(PAGE_LINK_PREFIX)) {
    return '';
  }
  const raw = href.slice(PAGE_LINK_PREFIX.length);
  const stopIdx = raw.search(/[/?#]/);
  return stopIdx === -1 ? raw.trim() : raw.slice(0, stopIdx).trim();
}

export const PageLinkMark = Mark.create({
  name: 'pageLink',
  inclusive: false,
  exitable: true,

  addAttributes() {
    return {
      href: {
        default: '',
        parseHTML: (element: HTMLElement) => element.getAttribute('href') ?? '',
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.href === 'string' && attributes.href.length > 0
            ? { href: attributes.href }
            : {},
      },
      pageId: {
        default: '',
        parseHTML: (element: HTMLElement) => {
          const explicit = element.getAttribute('data-page-id');
          if (explicit && explicit.trim().length > 0) {
            return explicit.trim();
          }
          return extractPageIdFromLinkHref(element.getAttribute('href'));
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.pageId === 'string' && attributes.pageId.length > 0
            ? { 'data-page-id': attributes.pageId }
            : {},
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'a[data-sumi-page-link="true"]' },
      { tag: 'a[href^="sumi://page/"]' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'a',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: 'sumi-page-link',
        'data-sumi-page-link': 'true',
      }),
      0,
    ];
  },
});
