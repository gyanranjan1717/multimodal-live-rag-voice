import { cn } from '@/lib/utils';
import { Bot, User, FileWarning, FileText } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import type { Message } from '@/hooks/useChat';

interface ChatMessageProps {
  message: Message;
}

export function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === 'user';
  const isSystem = message.role === 'system';
  const citations = message.citations || [];

  return (
    <div
      className={cn('flex items-start gap-3', {
        'justify-end': isUser,
        'justify-center': isSystem,
      })}
    >
      {!isUser && !isSystem && (
        <Avatar className="h-8 w-8">
          <AvatarImage src="" alt="Bot" />
          <AvatarFallback>
            <Bot className="h-5 w-5" />
          </AvatarFallback>
        </Avatar>
      )}

      {isSystem ? (
        <div className="text-center text-xs text-muted-foreground p-2 rounded-lg bg-secondary">
          <FileWarning className="inline-block h-4 w-4 mr-2" />
          {message.content}
        </div>
      ) : (
        <div className="max-w-[75%] flex flex-col gap-2">
          <div
            className={cn('rounded-lg p-3 text-sm break-words', {
              'bg-primary text-primary-foreground': isUser,
              'bg-muted': !isUser,
            })}
          >
            {message.content}
          </div>

          {!isUser && citations.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-md border bg-background/60 p-2 text-xs">
              <span className="font-medium text-muted-foreground flex items-center gap-1">
                <FileText className="h-3 w-3" />
                Sources ({citations.length})
              </span>
              {citations.map((c) => (
                <div
                  key={`${c.id}-${c.chunk_index ?? c.section}`}
                  className="rounded bg-muted/60 px-2 py-1 text-muted-foreground"
                >
                  <span className="font-semibold text-foreground">
                    [{c.id}] {c.source}
                  </span>
                  {c.section && c.section !== 'General' && (
                    <span className="ml-1 text-[11px] opacity-80">
                      · {c.section}
                    </span>
                  )}
                  <p className="mt-0.5 line-clamp-2 text-[11px] opacity-90">
                    {c.snippet}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isUser && (
        <Avatar className="h-8 w-8">
          <AvatarImage src="" alt="User" />
          <AvatarFallback>
            <User className="h-5 w-5" />
          </AvatarFallback>
        </Avatar>
      )}
    </div>
  );
}
