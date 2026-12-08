import type { Editor } from '@tiptap/react';
import { getImage, saveImage } from '../../ipc/client';
import { usePageStore } from '../../stores/pageStore';

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export const IMAGE_MIME_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
];

export interface ImageDimensions {
  width: number;
  height: number;
}

export type ImageMeasurer = (blob: Blob) => Promise<ImageDimensions>;

export class ImageInsertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageInsertError';
  }
}

export function validateImageBlob(blob: Blob): void {
  if (!IMAGE_MIME_TYPES.includes(blob.type)) {
    throw new ImageInsertError(
      'Only PNG, JPEG, GIF and WebP images can be added.',
    );
  }
  if (blob.size > MAX_IMAGE_BYTES) {
    throw new ImageInsertError('Image is larger than 20 MB.');
  }
}

export function measureBlob(blob: Blob): Promise<ImageDimensions> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ImageInsertError('This image could not be read.'));
    };
    image.src = url;
  });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new ImageInsertError('Image read failed.'));
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlob(dataBase64: string, mime: string): Blob {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
}

const objectUrlCache = new Map<string, Promise<string>>();

export function loadImageUrl(imageId: string): Promise<string> {
  const cached = objectUrlCache.get(imageId);
  if (cached) {
    return cached;
  }
  const pending = getImage(imageId)
    .then((payload) =>
      URL.createObjectURL(base64ToBlob(payload.dataBase64, payload.mime)),
    )
    .catch((error: unknown) => {
      objectUrlCache.delete(imageId);
      throw error;
    });
  objectUrlCache.set(imageId, pending);
  return pending;
}

export function clearImageUrlCache(): void {
  for (const pending of objectUrlCache.values()) {
    void pending.then((url) => URL.revokeObjectURL(url)).catch(() => undefined);
  }
  objectUrlCache.clear();
}

function reportImageError(error: unknown): void {
  const message =
    error instanceof Error ? error.message : 'Image could not be added.';
  usePageStore.setState({ saveStatus: 'error', saveError: message });
}

export async function insertImageBlob(
  editor: Editor,
  blob: Blob,
  measure: ImageMeasurer = measureBlob,
): Promise<boolean> {
  const pageId = usePageStore.getState().activePage?.id;
  if (pageId === undefined) {
    return false;
  }
  try {
    validateImageBlob(blob);
    const [dimensions, dataBase64] = await Promise.all([
      measure(blob),
      blobToBase64(blob),
    ]);
    const imageId = await saveImage(
      pageId,
      blob.type,
      dimensions.width,
      dimensions.height,
      dataBase64,
    );
    return editor
      .chain()
      .focus()
      .insertContent({ type: 'image', attrs: { imageId, width: null } })
      .run();
  } catch (error) {
    reportImageError(error);
    return false;
  }
}

export function pickAndInsertImage(editor: Editor): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = IMAGE_MIME_TYPES.join(',');
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) {
      void insertImageBlob(editor, file);
    }
  });
  input.click();
}
