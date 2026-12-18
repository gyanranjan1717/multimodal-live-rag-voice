import { useEffect, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Toaster } from 'react-hot-toast';
import { ChatLayout } from '@/components/ChatLayout';
import apiClient from '@/api/client';
import {
  clearSessionState,
  loadSessionState,
  saveSessionState,
  type PersistedSessionState,
} from '@/lib/db';

function App() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [initialState, setInitialState] =
    useState<Partial<PersistedSessionState> | null>(null);

  useEffect(() => {
    let mounted = true;
    loadSessionState().then((saved) => {
      if (!mounted) return;
      const resolvedId = saved?.sessionId || uuidv4();
      if (!saved?.sessionId) {
        void saveSessionState({ sessionId: resolvedId });
      }
      setInitialState(saved);
      setSessionId(resolvedId);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleClearSession = async () => {
    const currentId = sessionId;
    if (currentId) {
      apiClient.delete(`/session/${currentId}`).catch(() => {
        // Ignore backend cleanup errors if server is unreachable
      });
    }
    await clearSessionState();
    const freshId = uuidv4();
    await saveSessionState({ sessionId: freshId });
    setInitialState(null);
    setSessionId(freshId);
  };

  return (
    <main className="flex h-screen w-screen items-center justify-center bg-gradient-to-br from-slate-100 via-slate-50 to-blue-50 p-2 sm:p-6">
      <Toaster position="top-center" />
      {sessionId && (
        <ChatLayout
          key={sessionId}
          sessionId={sessionId}
          initialState={initialState}
          onClearSession={handleClearSession}
        />
      )}
    </main>
  );
}

export default App;
