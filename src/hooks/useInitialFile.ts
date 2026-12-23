import { useEffect, useRef } from 'react';

/**
 * Automatically loads a forwarded File once when a tool opens with initialFile.
 * Does not re-trigger if the user resets the tool manually.
 */
export function useInitialFile(
  initialFile: File | null | undefined,
  onLoad: (files: File[]) => void | Promise<void>,
) {
  const handledRef = useRef<File | null>(null);
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  useEffect(() => {
    if (initialFile && handledRef.current !== initialFile) {
      handledRef.current = initialFile;
      void onLoadRef.current([initialFile]);
    }
  }, [initialFile]);
}
