import { createContext, useContext } from 'react';
import { ToolId } from '../types/tools';

interface ToolNavigationContextValue {
  forwardFile: (targetToolId: ToolId, file: File) => void;
}

export const ToolNavigationContext = createContext<ToolNavigationContextValue | null>(null);

export function useToolNavigation() {
  return useContext(ToolNavigationContext);
}
