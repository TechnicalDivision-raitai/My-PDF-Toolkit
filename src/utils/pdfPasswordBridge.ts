export interface PdfPasswordPromptState {
  id: string;
  fileName?: string;
  isIncorrectRetry: boolean;
}

interface QueuedRequest extends PdfPasswordPromptState {
  resolve: (password: string | null) => void;
}

type Listener = (current: PdfPasswordPromptState | null) => void;

const queue: QueuedRequest[] = [];
const listeners = new Set<Listener>();

function notifyListeners() {
  const current = queue[0]
    ? {
        id: queue[0].id,
        fileName: queue[0].fileName,
        isIncorrectRetry: queue[0].isIncorrectRetry,
      }
    : null;
  listeners.forEach((listener) => listener(current));
}

export function subscribePdfPasswordPrompt(listener: Listener): () => void {
  listeners.add(listener);
  listener(
    queue[0]
      ? {
          id: queue[0].id,
          fileName: queue[0].fileName,
          isIncorrectRetry: queue[0].isIncorrectRetry,
        }
      : null,
  );
  return () => {
    listeners.delete(listener);
  };
}

export function requestPdfPassword(params: {
  fileName?: string;
  isIncorrectRetry: boolean;
}): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    queue.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      fileName: params.fileName,
      isIncorrectRetry: params.isIncorrectRetry,
      resolve,
    });
    if (queue.length === 1) {
      notifyListeners();
    }
  });
}

export function submitPdfPasswordResponse(id: string, password: string | null): void {
  const idx = queue.findIndex((item) => item.id === id);
  if (idx === -1) return;
  const [item] = queue.splice(idx, 1);
  item.resolve(password);
  notifyListeners();
}
