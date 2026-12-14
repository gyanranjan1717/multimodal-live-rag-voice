import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from './ui/button';
import {
  Mic,
  PhoneOff,
  Loader2,
  Square,
  Camera,
  CameraOff,
  ImagePlus,
  FileText,
} from 'lucide-react';
import { useLiveVoiceChat, type VoiceTelemetry } from '@/hooks/useLiveVoiceChat';
import type { ModelProvider } from '@/hooks/useChat';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

interface LiveChatModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  isRagEnabled: boolean;
  sessionId: string;
  provider: ModelProvider;
  onTelemetry?: (t: VoiceTelemetry) => void;
}

const AudioVisualizer = () => (
  <div className="flex justify-center items-center gap-1 h-6">
    <span className="w-1 h-full bg-blue-500 rounded-full animate-[speak-1_1s_infinite]" />
    <span className="w-1 h-2/3 bg-blue-400 rounded-full animate-[speak-2_1s_infinite]" />
    <span className="w-1 h-full bg-blue-500 rounded-full animate-[speak-3_1s_infinite]" />
    <span className="w-1 h-1/2 bg-blue-400 rounded-full animate-[speak-2_1s_infinite]" />
    <span className="w-1 h-full bg-blue-500 rounded-full animate-[speak-1_1s_infinite]" />
  </div>
);

export function LiveChatModal({
  isOpen,
  onOpenChange,
  isRagEnabled,
  sessionId,
  provider,
  onTelemetry,
}: LiveChatModalProps) {
  const {
    connectionStatus,
    conversationStatus,
    isCameraOn,
    videoRef,
    voiceCitations,
    lastReplyText,
    voiceTelemetry,
    connect,
    disconnect,
    toggleRecording,
    toggleCamera,
    sendUploadedImage,
  } = useLiveVoiceChat(isRagEnabled, sessionId, provider, onTelemetry);

  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen && connectionStatus === 'disconnected') {
      connect();
    }
  }, [isOpen, connectionStatus, connect]);

  const handleEndCall = () => {
    disconnect();
    onOpenChange(false);
  };

  const renderStatusDescription = () => {
    switch (conversationStatus) {
      case 'recording':
        return 'Listening... Click to stop.';
      case 'processing':
        return 'Thinking...';
      case 'speaking':
        return 'Assistant is speaking...';
      default:
        return isRagEnabled
          ? 'Click to ask about your documents or share camera/images'
          : 'Click the mic to speak or share camera/images';
    }
  };

  const canTalk =
    conversationStatus === 'idle' || conversationStatus === 'recording';

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleEndCall()}>
      <DialogContent
        onInteractOutside={(e) => e.preventDefault()}
        className="sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between pr-6">
            <span>
              Live Voice &amp; Vision {isRagEnabled && '(RAG Mode)'}
            </span>
            {(voiceTelemetry.ragRetrievalMs !== null ||
              voiceTelemetry.voiceRttMs !== null) && (
              <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                {voiceTelemetry.ragRetrievalMs !== null &&
                  `RAG ${voiceTelemetry.ragRetrievalMs}ms`}
                {voiceTelemetry.ragRetrievalMs !== null &&
                  voiceTelemetry.voiceRttMs !== null &&
                  ' · '}
                {voiceTelemetry.voiceRttMs !== null &&
                  `RTT ${voiceTelemetry.voiceRttMs}ms`}
              </span>
            )}
          </DialogTitle>
          <DialogDescription>{renderStatusDescription()}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center justify-center gap-4 py-2">
          {connectionStatus === 'connecting' && (
            <Loader2 className="h-12 w-12 animate-spin text-muted-foreground my-12" />
          )}

          {connectionStatus === 'connected' && (
            <>
              <div
                className={cn(
                  'w-full overflow-hidden rounded-lg border bg-black/90 transition-all',
                  isCameraOn ? 'h-44 block' : 'hidden'
                )}
              >
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="flex flex-col items-center gap-3">
                <div className="h-10 flex items-center justify-center">
                  {conversationStatus === 'speaking' && <AudioVisualizer />}
                  {conversationStatus === 'processing' && (
                    <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
                  )}
                </div>

                <div className="flex items-center gap-4">
                  <Button
                    variant={isCameraOn ? 'default' : 'outline'}
                    size="icon"
                    className="h-11 w-11 rounded-full"
                    onClick={toggleCamera}
                    title={isCameraOn ? 'Turn off camera' : 'Stream camera frames'}
                  >
                    {isCameraOn ? (
                      <CameraOff className="h-5 w-5" />
                    ) : (
                      <Camera className="h-5 w-5" />
                    )}
                  </Button>

                  <Button
                    size="lg"
                    className={cn(
                      'w-20 h-20 rounded-full transition-all duration-300 transform active:scale-95',
                      {
                        'bg-blue-500 hover:bg-blue-600':
                          conversationStatus === 'idle',
                        'bg-red-500 hover:bg-red-600 animate-pulse':
                          conversationStatus === 'recording',
                        'bg-gray-400 cursor-not-allowed': !canTalk,
                      }
                    )}
                    onClick={toggleRecording}
                    disabled={!canTalk}
                  >
                    {conversationStatus === 'recording' ? (
                      <Square className="h-7 w-7 fill-white" />
                    ) : (
                      <Mic className="h-9 w-9" />
                    )}
                  </Button>

                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) sendUploadedImage(f);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-11 w-11 rounded-full"
                    onClick={() => imageInputRef.current?.click()}
                    title="Send an image frame"
                  >
                    <ImagePlus className="h-5 w-5" />
                  </Button>
                </div>
              </div>

              {lastReplyText && (
                <div className="w-full rounded-md border bg-muted/50 px-3 py-2 text-xs text-foreground">
                  {lastReplyText}
                </div>
              )}

              {voiceCitations.length > 0 && (
                <div className="w-full max-h-28 overflow-y-auto rounded-md border bg-muted/40 p-2 text-xs space-y-1">
                  <div className="font-medium text-muted-foreground flex items-center gap-1">
                    <FileText className="h-3 w-3" />
                    Cited Sources ({voiceCitations.length})
                  </div>
                  {voiceCitations.map((c) => (
                    <div key={`${c.id}-${c.chunk_index ?? c.section}`}>
                      <span className="font-semibold">
                        [{c.id}] {c.source}
                      </span>
                      {c.section && c.section !== 'General' && (
                        <span className="opacity-75"> · {c.section}</span>
                      )}
                      <p className="text-[11px] text-muted-foreground truncate">
                        {c.snippet}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {connectionStatus === 'error' && (
            <p className="text-red-500">
              Connection failed. Check permissions &amp; console.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="destructive" onClick={handleEndCall}>
            <PhoneOff className="mr-2 h-4 w-4" /> End Call
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
