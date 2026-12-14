import { useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Toaster } from 'react-hot-toast';
import { ChatLayout } from '@/components/ChatLayout';

function App() {
  const [sessionId] = useState(uuidv4());

  return (
    <main className="flex h-screen w-screen items-center justify-center bg-gradient-to-br from-slate-100 via-slate-50 to-blue-50 p-2 sm:p-6">
      <Toaster position="top-center" />
      <ChatLayout sessionId={sessionId} />
    </main>
  );
}

export default App;
