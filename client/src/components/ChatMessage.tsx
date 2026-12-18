import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';
import { Bot, User, FileWarning, FileText, Copy, Check } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import type { Message } from '@/hooks/useChat';

interface ChatMessageProps {
  message: Message;
}

export function ChatMessage({ message }: ChatMessageProps) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';
  const isSystem = message.role === 'system';
  const citations = message.citations || [];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div
      className={cn('flex items-start gap-3', {
        'justify-end': isUser,
        'justify-center': isSystem,
      })}
    >
      {!isUser && !isSystem && (
        <Avatar className="h-8 w-8 shrink-0 shadow-sm">
          <AvatarImage src="" alt="Bot" />
          <AvatarFallback className="bg-gradient-to-br from-indigo-500 via-violet-500 to-purple-500 text-white">
            <Bot className="h-4 w-4" />
          </AvatarFallback>
        </Avatar>
      )}

      {isSystem ? (
        <div className="text-center text-xs text-indigo-700 px-3 py-2 rounded-full border border-indigo-200/80 bg-indigo-50/80 shadow-xs">
          <FileWarning className="inline-block h-3.5 w-3.5 mr-1.5 text-indigo-500" />
          {message.content}
        </div>
      ) : (
        <div className="max-w-[82%] flex flex-col gap-2">
          <div
            className={cn('group relative rounded-2xl px-4 py-3 text-sm break-words', {
              'bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md rounded-tr-sm':
                isUser,
              'bg-white border border-indigo-100 text-slate-800 shadow-sm rounded-tl-sm':
                !isUser,
            })}
          >
            {isUser ? (
              <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
            ) : (
              <div className="space-y-2 leading-relaxed">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                    ul: ({ children }) => (
                      <ul className="list-disc pl-5 space-y-1 my-2">{children}</ul>
                    ),
                    ol: ({ children }) => (
                      <ol className="list-decimal pl-5 space-y-1 my-2">{children}</ol>
                    ),
                    li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                    strong: ({ children }) => (
                      <strong className="font-semibold text-slate-950">{children}</strong>
                    ),
                    h1: ({ children }) => (
                      <h1 className="text-base font-bold text-indigo-950 mt-3 mb-1">
                        {children}
                      </h1>
                    ),
                    h2: ({ children }) => (
                      <h2 className="text-sm font-bold text-indigo-950 mt-3 mb-1">
                        {children}
                      </h2>
                    ),
                    h3: ({ children }) => (
                      <h3 className="text-sm font-semibold text-indigo-900 mt-2 mb-1">
                        {children}
                      </h3>
                    ),
                    blockquote: ({ children }) => (
                      <blockquote className="border-l-3 border-indigo-400 bg-indigo-50/50 pl-3 py-1 my-2 italic text-slate-700 rounded-r">
                        {children}
                      </blockquote>
                    ),
                    a: ({ href, children }) => (
                      <a
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-600 underline hover:text-indigo-800"
                      >
                        {children}
                      </a>
                    ),
                    code: ({ className, children, ...props }) => {
                      const isBlock = Boolean(className);
                      if (isBlock) {
                        return (
                          <pre className="my-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
                            <code className={className} {...props}>
                              {children}
                            </code>
                          </pre>
                        );
                      }
                      return (
                        <code
                          className="rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-mono text-indigo-700"
                          {...props}
                        >
                          {children}
                        </code>
                      );
                    },
                  }}
                >
                  {message.content}
                </ReactMarkdown>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 transition-colors"
                    title="Copy response"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        <span className="text-emerald-600">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {!isUser && citations.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-xl border border-indigo-200/70 bg-indigo-50/70 p-2.5 text-xs">
              <span className="font-medium text-indigo-700 flex items-center gap-1">
                <FileText className="h-3 w-3" />
                Sources ({citations.length})
              </span>
              {citations.map((c) => (
                <div
                  key={`${c.id}-${c.chunk_index ?? c.section}`}
                  className="rounded-lg bg-white/80 border border-indigo-100 px-2.5 py-1.5 text-slate-600"
                >
                  <span className="font-semibold text-indigo-950">
                    [{c.id}] {c.source}
                  </span>
                  {c.section && (
                    <span className="text-indigo-600"> · {c.section}</span>
                  )}
                  {c.snippet && (
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
                      {c.snippet}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isUser && (
        <Avatar className="h-8 w-8 shrink-0 shadow-sm">
          <AvatarImage src="" alt="User" />
          <AvatarFallback className="bg-gradient-to-br from-blue-600 to-indigo-600 text-white">
            <User className="h-4 w-4" />
          </AvatarFallback>
        </Avatar>
      )}
    </div>
  );
}
