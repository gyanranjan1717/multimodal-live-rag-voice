import { useEffect, useRef } from 'react';
import { ChatMessage } from './ChatMessage';
import { Loader2, Sparkles, FileSearch, Headphones } from 'lucide-react';
import type { Message } from '@/hooks/useChat';

interface MessageListProps {
  messages: Message[];
  isLoading: boolean;
  onSelectPrompt?: (prompt: string) => void;
}

const STARTER_PROMPTS = [
  {
    label: 'Summarize my uploaded document',
    icon: FileSearch,
    style: 'border-emerald-200 bg-emerald-50/80 text-emerald-700 hover:bg-emerald-100',
  },
  {
    label: 'Give me 3 quick interview tips',
    icon: Sparkles,
    style: 'border-indigo-200 bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100',
  },
  {
    label: 'Explain how Hybrid RAG works here',
    icon: Headphones,
    style: 'border-purple-200 bg-purple-50/80 text-purple-700 hover:bg-purple-100',
  },
];

export function MessageList({
  messages,
  isLoading,
  onSelectPrompt,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, isLoading]);

  return (
    <div
      ref={containerRef}
      className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4"
    >
      {messages.length === 0 && !isLoading ? (
        <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10">
          <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-purple-500 flex items-center justify-center text-white shadow-lg mb-4">
            <Sparkles className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold bg-gradient-to-r from-indigo-700 via-violet-700 to-purple-700 bg-clip-text text-transparent">
            Ready to chat, search &amp; talk
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mt-1.5 mb-5">
            Ask anything, attach a PDF/DOCX/CSV for Hybrid RAG citations, or click{' '}
            <span className="font-medium text-indigo-600">Live Chat</span> for real-time voice &amp; vision.
          </p>

          {onSelectPrompt && (
            <div className="flex flex-wrap items-center justify-center gap-2 max-w-lg">
              {STARTER_PROMPTS.map(({ label, icon: Icon, style }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => onSelectPrompt(label)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${style}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        messages.map((msg) => <ChatMessage key={msg.id} message={msg} />)
      )}

      {isLoading &&
        messages.length > 0 &&
        messages[messages.length - 1].role === 'user' && (
          <div className="flex justify-start">
            <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl rounded-tl-sm border border-indigo-100 bg-white text-indigo-700 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              <span className="text-sm font-medium">Thinking...</span>
            </div>
          </div>
        )}
    </div>
  );
}
