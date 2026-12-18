import { useEffect, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import apiClient from '@/api/client';
import toast from 'react-hot-toast';
import { saveSessionState } from '@/lib/db';

export type ModelProvider = 'auto' | 'gemini' | 'local';

export interface Citation {
  id: number;
  source: string;
  section: string;
  chunk_index?: number | null;
  snippet: string;
}

export interface ChatTelemetry {
  ragRetrievalMs: number | null;
  totalMs: number | null;
  provider?: string | null;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  citations?: Citation[];
}

export const useChat = (
  sessionId: string,
  provider: ModelProvider = 'auto',
  initialMessages: Message[] = []
) => {
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [telemetry, setTelemetry] = useState<ChatTelemetry>({
    ragRetrievalMs: null,
    totalMs: null,
    provider: null,
  });

  useEffect(() => {
    void saveSessionState({ sessionId, messages });
  }, [sessionId, messages]);

  const clearMessages = () => {
    setMessages([]);
    setTelemetry({
      ragRetrievalMs: null,
      totalMs: null,
      provider: null,
    });
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInput(e.target.value);
  };

  const sendMessage = async (
    e: React.FormEvent<HTMLFormElement>,
    isRagEnabled: boolean
  ) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    const currentInput = input;
    const userMessage: Message = { id: uuidv4(), role: 'user', content: currentInput };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const response = await apiClient.post('/chat', {
        session_id: sessionId,
        message: currentInput,
        use_rag: isRagEnabled,
        provider,
      });

      const respTelemetry = response.data.telemetry;
      if (respTelemetry) {
        setTelemetry({
          ragRetrievalMs:
            typeof respTelemetry.rag_retrieval_ms === 'number' &&
            respTelemetry.rag_retrieval_ms > 0
              ? respTelemetry.rag_retrieval_ms
              : null,
          totalMs:
            typeof respTelemetry.total_ms === 'number'
              ? respTelemetry.total_ms
              : null,
          provider: respTelemetry.provider || null,
        });
      }

      const rawResponse = response.data.response;
      const textResponse =
        typeof rawResponse === 'string'
          ? rawResponse
          : Array.isArray(rawResponse)
            ? rawResponse
                .map((part: unknown) =>
                  typeof part === 'string'
                    ? part
                    : typeof part === 'object' && part !== null && 'text' in part
                      ? String((part as { text: unknown }).text)
                      : ''
                )
                .filter(Boolean)
                .join('\n')
            : String(rawResponse ?? '');

      const botMessage: Message = {
        id: uuidv4(),
        role: 'assistant',
        content: textResponse,
        citations: response.data.citations || [],
      };
      setMessages((prev) => [...prev, botMessage]);
    } catch {
      const errorMessage: Message = {
        id: uuidv4(),
        role: 'system',
        content: 'Error: Could not get a response. Please try again.',
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const uploadFile = async (file: File) => {
    if (!file || isLoading) return;

    const uploadToastId = toast.loading(`Uploading ${file.name}...`);
    setIsLoading(true);

    const formData = new FormData();
    formData.append('file', file);
    formData.append('session_id', sessionId);
    formData.append('provider', provider);

    try {
      const response = await apiClient.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const result = response.data;
      toast.success(result.message || 'File uploaded successfully!', {
        id: uploadToastId,
      });

      const systemMessage: Message = {
        id: uuidv4(),
        role: 'system',
        content: `File "${file.name}" (${result.chunks_added} chunks) indexed. Enable "Query Uploaded Files" or "Voice RAG" to query it.`,
      };
      setMessages((prev) => [...prev, systemMessage]);
    } catch (error: unknown) {
      const errMsg =
        (error as { response?: { data?: { detail?: string } }; message?: string })
          ?.response?.data?.detail ||
        (error as { message?: string })?.message ||
        'An error occurred during upload.';
      toast.error(errMsg, { id: uploadToastId });
    } finally {
      setIsLoading(false);
    }
  };

  return {
    messages,
    input,
    setInput,
    isLoading,
    telemetry,
    handleInputChange,
    sendMessage,
    uploadFile,
    clearMessages,
  };
};
