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
    <Card className="h-full w-full max-w-3xl flex flex-col shadow-xl">
      <CardHeader className="border-b flex flex-row flex-wrap items-center justify-between gap-2 p-4">
        <div className="flex items-center gap-2.5">
          <CardTitle>Multimodal AI Chatbot</CardTitle>
          <span
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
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
              isVoiceRagEnabled &&
                'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800'
            )}
          >
            <BrainCircuit
              className={cn('mr-1.5 h-4 w-4', isVoiceRagEnabled && 'text-blue-500')}
            />
            Voice RAG
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsLiveChatOpen(true)}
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
      <CardContent className="flex-1 p-0 overflow-hidden">
        <MessageList messages={messages} isLoading={isLoading} />
      </CardContent>
      <CardFooter className="p-0 border-t">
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
