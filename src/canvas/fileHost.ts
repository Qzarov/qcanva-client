/** Capabilities supplied by a file editor without a web account. */
export interface CanvasFileHost {
  /** Passive preview exposes the camera only, without selection or editor shortcuts. */
  previewOnly?: boolean;
  markdown(text: string): string;
  image(file: string, node: string): string;
  pick(kind: 'image' | 'canvas' | 'document' | 'file'): void;
  exportCopy(): void;
  unavailable(): void;
}
