import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GEMINI_API_KEY_STORAGE_KEY,
  getStoredGeminiApiKey,
  removeGeminiApiKey,
  saveGeminiApiKey,
} from '../utils/geminiKeyStorage';

interface GeminiKeyContextValue {
  apiKey: string;
  hasKey: boolean;
  isSettingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  saveKey: (key: string) => void;
  deleteKey: () => void;
}

const GeminiKeyContext = createContext<GeminiKeyContextValue | null>(null);

export function GeminiKeyProvider({ children }: { children: React.ReactNode }) {
  const [apiKey, setApiKey] = useState<string>(() => getStoredGeminiApiKey());
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === GEMINI_API_KEY_STORAGE_KEY) {
        setApiKey(getStoredGeminiApiKey());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const openSettings = useCallback(() => setIsSettingsOpen(true), []);
  const closeSettings = useCallback(() => setIsSettingsOpen(false), []);

  const saveKey = useCallback((nextKey: string) => {
    saveGeminiApiKey(nextKey);
    setApiKey(getStoredGeminiApiKey());
  }, []);

  const deleteKey = useCallback(() => {
    removeGeminiApiKey();
    setApiKey('');
  }, []);

  return (
    <GeminiKeyContext.Provider
      value={{
        apiKey,
        hasKey: apiKey.length > 0,
        isSettingsOpen,
        openSettings,
        closeSettings,
        saveKey,
        deleteKey,
      }}
    >
      {children}
    </GeminiKeyContext.Provider>
  );
}

export function useGeminiKey() {
  const ctx = useContext(GeminiKeyContext);
  if (!ctx) {
    throw new Error('useGeminiKey must be used inside GeminiKeyProvider');
  }
  return ctx;
}
