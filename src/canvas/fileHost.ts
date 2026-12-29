/** Capabilities supplied by a file editor without a web account. */
export interface CanvasFileHost {
  markdown(text: string): string;
  image(file: string, node: string): string;
  pick(kind: 'image' | 'canvas' | 'document' | 'file'): void;
  exportCopy(): void;
  unavailable(): void;
}
