import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { API_BASE, isResourceImageUrl, resolveResourceImageUrl } from '../canvas/imageUrls';
import { isSafeMarkdownImageSrc } from '../documents/markdown-viewer';

export interface ImageNodeViewConfig {
  getDocumentId: () => string;
  getImageToken: () => string;
  onImageError: (imageId: string, src?: string | null) => Promise<boolean>;
}

function isExternalHttpImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (isResourceImageUrl(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
      if (parsed.origin === window.location.origin) return false;
    }
    if (/^https?:\/\//i.test(API_BASE)) {
      const apiOrigin = new URL(API_BASE).origin;
      if (parsed.origin === apiOrigin) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isSafeHubResourceImageSrc(rawSrc: string): boolean {
  if (!rawSrc || /[\u0000-\u001f\u007f\\]/.test(rawSrc)) return false;
  const trimmed = rawSrc.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return false;
  const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch && schemeMatch[1]?.toLowerCase() !== 'http' && schemeMatch[1]?.toLowerCase() !== 'https') {
    return false;
  }
  return isResourceImageUrl(trimmed);
}

function isAllowedImageSrc(rawSrc: string): boolean {
  return isSafeHubResourceImageSrc(rawSrc) || isSafeMarkdownImageSrc(rawSrc);
}

export function createImageNodeView(config: ImageNodeViewConfig) {
  return (node: ProseMirrorNode) => {
    const dom = document.createElement('img');
    let current = node;

    const getMappedSrc = (rawSrc: string, token: string) => {
      const docId = config.getDocumentId();
      return resolveResourceImageUrl(rawSrc, 'text-documents', docId, token);
    };

    const paint = () => {
      const rawSrc = (current.attrs.src as string) || '';
      if (!isAllowedImageSrc(rawSrc)) {
        dom.removeAttribute('src');
        dom.removeAttribute('referrerpolicy');
      } else {
        const token = config.getImageToken();
        const mapped = getMappedSrc(rawSrc, token);
        dom.src = mapped;
        if (isExternalHttpImageUrl(mapped)) {
          dom.referrerPolicy = 'no-referrer';
        } else {
          dom.removeAttribute('referrerpolicy');
        }
      }
      if (current.attrs.alt) dom.alt = current.attrs.alt;
      else dom.removeAttribute('alt');
      if (current.attrs.title) dom.title = current.attrs.title;
      else dom.removeAttribute('title');
    };

    dom.addEventListener('error', async () => {
      const rawSrc = (current.attrs.src as string) || '';
      if (!rawSrc || !isAllowedImageSrc(rawSrc)) return;
      const refreshed = await config.onImageError(rawSrc, dom.src);
      if (refreshed) {
        const nextToken = config.getImageToken();
        const mapped = getMappedSrc(rawSrc, nextToken);
        dom.src = mapped;
        if (isExternalHttpImageUrl(mapped)) {
          dom.referrerPolicy = 'no-referrer';
        } else {
          dom.removeAttribute('referrerpolicy');
        }
      }
    });

    paint();

    return {
      dom,
      update: (updatedNode: ProseMirrorNode) => {
        if (updatedNode.type.name !== 'image') return false;
        current = updatedNode;
        paint();
        return true;
      },
    };
  };
}

export const TextDocumentImageNodeViewExtension = Extension.create<ImageNodeViewConfig>({
  name: 'textDocumentImageNodeView',

  addOptions() {
    return {
      getDocumentId: () => '',
      getImageToken: () => '',
      onImageError: async () => false,
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          nodeViews: {
            image: createImageNodeView(this.options),
          },
        },
      }),
    ];
  },
});

export default TextDocumentImageNodeViewExtension;
