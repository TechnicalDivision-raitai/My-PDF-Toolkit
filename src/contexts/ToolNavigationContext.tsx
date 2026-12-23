import { createContext, useContext } from 'react';
import { ToolId } from '../types/tools';

export interface UpdatedSourceDocument {
  bytes: Uint8Array;
  filename?: string;
  summary?: string;
}

export interface ReaderToolResultPayload {
  data: Uint8Array | Blob;
  filename: string;
  mimeType: string;
  summary?: string;
  updatedSource?: UpdatedSourceDocument;
}

export interface ToolNavigationContextValue {
  forwardFile: (targetToolId: ToolId, file: File) => void;
  isInsideReader?: boolean;
  onBackToReader?: () => void;
  onReaderResult?: (result: ReaderToolResultPayload) => void;
}

export const ToolNavigationContext = createContext<ToolNavigationContextValue | null>(null);

export function useToolNavigation() {
  return useContext(ToolNavigationContext);
}
