import { useState } from 'react';
import { useChat } from '@/hooks/useChat';
import { MessageList } from './MessageList';
import { ChatInput } from './ChatInput';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from './ui/card';
import { Headphones, BrainCircuit, Activity } from 'lucide-react';
import { Button } from './ui/button';
import { LiveChatModal } from './LiveChatModal';
import { cn } from '@/lib/utils';
import type { VoiceTelemetry } from '@/hooks/useLiveVoiceChat';

interface ChatLayoutProps {
  sessionId: string;
}

export function ChatLayout({ sessionId }: ChatLayoutProps) {
  const {
    messages,
    input,
    isLoading,
    telemetry,
    handleInputChange,
    sendMessage,
    uploadFile,
  } = useChat(sessionId);

  const [isTextRagEnabled, setIsTextRagEnabled] = useState(false);
  const [isLiveChatOpen, setIsLiveChatOpen] = useState(false);
  const [isVoiceRagEnabled, setIsVoiceRagEnabled] = useState(false);
  const [voiceTelemetry, setVoiceTelemetry] = useState<VoiceTelemetry>({
    ragRetrievalMs: null,
    voiceRttMs: null,
  });

  const activeRagMs =
    voiceTelemetry.ragRetrievalMs ?? telemetry.ragRetrievalMs;
  const voiceRttMs = voiceTelemetry.voiceRttMs;

  return (
    <Card className="h-full w-full max-w-3xl flex flex-col shadow-xl">
      <CardHeader className="border-b flex flex-row items-center justify-between gap-2 p-4">
        <div className="flex items-center gap-3">
          <CardTitle>Multimodal AI Chatbot</CardTitle>
          <span
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
            title="Live RAG retrieval and voice round-trip latency"
          >
            <Activity className="h-3 w-3 text-emerald-500" />
            {activeRagMs !== null || voiceRttMs !== null ? (
              <>
                {activeRagMs !== null && `RAG ${activeRagMs}ms`}
                {activeRagMs !== null && voiceRttMs !== null && ' · '}
                {voiceRttMs !== null && `Voice RTT ${voiceRttMs}ms`}
              </>
            ) : (
              'Hybrid RAG · Ready'
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-4">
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
              className={cn('mr-2 h-4 w-4', isVoiceRagEnabled && 'text-blue-500')}
            />
            Voice RAG
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsLiveChatOpen(true)}
          >
            <Headphones className="mr-2 h-4 w-4" />
            Live Chat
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
        onTelemetry={setVoiceTelemetry}
      />
    </Card>
  );
}
