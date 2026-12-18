import { useEffect, useState } from 'react';
import { useChat, type ModelProvider } from '@/hooks/useChat';
import { MessageList } from './MessageList';
import { ChatInput } from './ChatInput';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from './ui/card';
import { Headphones, BrainCircuit, Activity, Download, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { LiveChatModal } from './LiveChatModal';
import { LocalSetupDialog } from './LocalSetupDialog';
import { cn } from '@/lib/utils';
import type { VoiceTelemetry } from '@/hooks/useLiveVoiceChat';
import { saveSessionState, type PersistedSessionState } from '@/lib/db';
import toast from 'react-hot-toast';

interface ChatLayoutProps {
  sessionId: string;
  initialState?: Partial<PersistedSessionState> | null;
  onClearSession: () => Promise<void>;
}

export function ChatLayout({
  sessionId,
  initialState,
  onClearSession,
}: ChatLayoutProps) {
  const [provider, setProvider] = useState<ModelProvider>(
    initialState?.provider ?? 'auto'
  );
  const {
    messages,
    input,
    setInput,
    isLoading,
    telemetry,
    handleInputChange,
    sendMessage,
    uploadFile,
    clearMessages,
  } = useChat(sessionId, provider, initialState?.messages ?? []);

  const [isTextRagEnabled, setIsTextRagEnabled] = useState(
    initialState?.isTextRagEnabled ?? false
  );
  const [isLiveChatOpen, setIsLiveChatOpen] = useState(false);
  const [isVoiceRagEnabled, setIsVoiceRagEnabled] = useState(
    initialState?.isVoiceRagEnabled ?? false
  );
  const [isLocalSetupOpen, setIsLocalSetupOpen] = useState(false);
  const [voiceTelemetry, setVoiceTelemetry] = useState<VoiceTelemetry>({
    ragRetrievalMs: null,
    voiceRttMs: null,
    provider: null,
  });

  useEffect(() => {
    void saveSessionState({
      provider,
      isTextRagEnabled,
      isVoiceRagEnabled,
    });
  }, [provider, isTextRagEnabled, isVoiceRagEnabled]);

  const handleClearData = async () => {
    if (
      !window.confirm(
        'Delete all saved chat history and uploaded document data for this session?'
      )
    ) {
      return;
    }
    clearMessages();
    await onClearSession();
    toast.success('Chat history and session data deleted.');
  };

  const activeRagMs =
    voiceTelemetry.ragRetrievalMs ?? telemetry.ragRetrievalMs;
  const voiceRttMs = voiceTelemetry.voiceRttMs;
  const activeProvider = voiceTelemetry.provider || telemetry.provider;

  return (
    <Card className="relative z-10 h-full max-h-full w-full max-w-4xl flex flex-col gap-0 py-0 border-indigo-200/80 bg-white/90 backdrop-blur-md shadow-2xl overflow-hidden">
      <CardHeader className="shrink-0 border-b border-indigo-100 bg-gradient-to-r from-indigo-50/95 via-white to-purple-50/95 flex flex-row flex-wrap items-center justify-between gap-2 px-4 py-3 [.border-b]:pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <CardTitle className="text-base sm:text-lg bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 bg-clip-text text-transparent font-bold whitespace-nowrap">
            Multimodal AI Chatbot
          </CardTitle>
          <span
            className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/90 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 whitespace-nowrap"
            title="Active provider, RAG retrieval, and voice round-trip latency"
          >
            <Activity className="h-3 w-3 text-emerald-500" />
            {activeProvider && <span className="uppercase">{activeProvider}</span>}
            {activeProvider && (activeRagMs !== null || voiceRttMs !== null) && ' · '}
            {activeRagMs !== null || voiceRttMs !== null ? (
              <>
                {activeRagMs !== null && `RAG ${activeRagMs}ms`}
                {activeRagMs !== null && voiceRttMs !== null && ' · '}
                {voiceRttMs !== null && `Voice RTT ${voiceRttMs}ms`}
              </>
            ) : (
              !activeProvider && 'Hybrid RAG · Ready'
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as ModelProvider)}
            aria-label="Model provider"
            className="h-8 rounded-md border bg-background px-2 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="auto">Auto</option>
            <option value="gemini">Gemini</option>
            <option value="local">Local (Ollama · Self-Hosted)</option>
          </select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsVoiceRagEnabled(!isVoiceRagEnabled)}
            className={cn(
              'border-indigo-200 hover:bg-indigo-50',
              isVoiceRagEnabled &&
                'bg-violet-100 text-violet-700 border-violet-300 dark:bg-violet-950 dark:text-violet-300 dark:border-violet-800'
            )}
          >
            <BrainCircuit
              className={cn('mr-1.5 h-4 w-4 text-indigo-500', isVoiceRagEnabled && 'text-violet-600')}
            />
            Voice RAG
          </Button>

          <Button
            size="sm"
            onClick={() => setIsLiveChatOpen(true)}
            className="bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:from-indigo-700 hover:to-violet-700 shadow-sm"
          >
            <Headphones className="mr-1.5 h-4 w-4" />
            Live Chat
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setIsLocalSetupOpen(true)}
            title="Download / Run Locally (Ollama + Docker)"
          >
            <Download className="h-4 w-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-destructive"
            onClick={handleClearData}
            disabled={isLoading}
            title="Delete saved chat & session data"
            aria-label="Delete saved chat & session data"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 flex flex-col p-0 overflow-hidden bg-gradient-to-b from-slate-50/70 to-indigo-50/40">
        <MessageList
          messages={messages}
          isLoading={isLoading}
          onSelectPrompt={(prompt) => setInput(prompt)}
        />
      </CardContent>
      <CardFooter className="shrink-0 p-0 [.border-t]:pt-0 border-t border-indigo-100 bg-white/90">
        <ChatInput
          input={input}
          isLoading={isLoading}
          handleInputChange={handleInputChange}
          sendMessage={sendMessage}
          uploadFile={uploadFile}
          isRagEnabled={isTextRagEnabled}
          onRagToggle={setIsTextRagEnabled}
        />
      </CardFooter>
      <LiveChatModal
        isOpen={isLiveChatOpen}
        onOpenChange={setIsLiveChatOpen}
        isRagEnabled={isVoiceRagEnabled}
        sessionId={sessionId}
        provider={provider}
        onTelemetry={setVoiceTelemetry}
      />
      <LocalSetupDialog
        isOpen={isLocalSetupOpen}
        onOpenChange={setIsLocalSetupOpen}
      />
    </Card>
  );
}
