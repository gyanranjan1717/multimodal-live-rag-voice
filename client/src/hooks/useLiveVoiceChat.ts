import { useState, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import type { Citation, ModelProvider } from './useChat';

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
type ConversationStatus = 'idle' | 'recording' | 'processing' | 'speaking';

export interface VoiceTelemetry {
  ragRetrievalMs: number | null;
  voiceRttMs: number | null;
  provider?: string | null;
}

const SAMPLE_RATE_FROM_GEMINI = 24000;
const SAMPLE_RATE_TO_GEMINI = 16000;
const FRAME_INTERVAL_MS = 1500;

const WS_BASE_URL =
  import.meta.env.VITE_WS_URL || 'ws://localhost:8000/ws/v1/live-chat';

function createWavFile(pcmData: ArrayBuffer): ArrayBuffer {
  const sampleRate = SAMPLE_RATE_FROM_GEMINI;
  const numChannels = 1;
  const bytesPerSample = 2;
  const dataSize = pcmData.byteLength;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);
  const pcmView = new Uint8Array(pcmData);
  const dataView = new Uint8Array(buffer, 44);
  dataView.set(pcmView);
  return buffer;
}

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export const useLiveVoiceChat = (
  isRagEnabled: boolean,
  sessionId: string,
  voiceEngine: ModelProvider = 'auto',
  onTelemetry?: (t: VoiceTelemetry) => void
) => {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('disconnected');
  const [conversationStatus, setConversationStatus] =
    useState<ConversationStatus>('idle');
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [voiceCitations, setVoiceCitations] = useState<Citation[]>([]);
  const [lastReplyText, setLastReplyText] = useState<string | null>(null);
  const [voiceTelemetry, setVoiceTelemetry] = useState<VoiceTelemetry>({
    ragRetrievalMs: null,
    voiceRttMs: null,
    provider: null,
  });

  const socketRef = useRef<WebSocket | null>(null);
  const playbackAudioContextRef = useRef<AudioContext | null>(null);
  const audioQueueRef = useRef<ArrayBuffer[]>([]);
  const isPlayingRef = useRef(false);
  const recordingAudioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioWorkletNodeRef = useRef<AudioWorkletNode | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const turnStartRef = useRef<number | null>(null);
  const connectionErrorRef = useRef(false);

  const updateTelemetry = useCallback(
    (patch: Partial<VoiceTelemetry>) => {
      setVoiceTelemetry((prev) => {
        const next = { ...prev, ...patch };
        onTelemetry?.(next);
        return next;
      });
    },
    [onTelemetry]
  );

  const processAudioQueue = useCallback(async () => {
    if (isPlayingRef.current || audioQueueRef.current.length === 0) return;
    isPlayingRef.current = true;
    setConversationStatus('speaking');
    const rawPcmData = audioQueueRef.current.shift();
    if (rawPcmData && playbackAudioContextRef.current) {
      const wavData = createWavFile(rawPcmData);
      try {
        const audioBuffer =
          await playbackAudioContextRef.current.decodeAudioData(wavData);
        const source = playbackAudioContextRef.current.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(playbackAudioContextRef.current.destination);
        source.start();
        source.onended = () => {
          isPlayingRef.current = false;
          if (audioQueueRef.current.length > 0) {
            processAudioQueue();
          } else {
            setConversationStatus('idle');
          }
        };
      } catch (e) {
        console.error('Error playing audio:', e);
        isPlayingRef.current = false;
        setConversationStatus('idle');
      }
    } else {
      isPlayingRef.current = false;
      if (audioQueueRef.current.length === 0) setConversationStatus('idle');
    }
  }, []);

  const sendImageFrame = useCallback((base64Jpeg: string) => {
    if (socketRef.current?.readyState !== WebSocket.OPEN) return;
    const cleanB64 = base64Jpeg.includes(',')
      ? base64Jpeg.split(',', 2)[1]
      : base64Jpeg;
    socketRef.current.send(JSON.stringify({ image_chunk: cleanB64 }));
  }, []);

  const stopCamera = useCallback(() => {
    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOn(false);
  }, []);

  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' },
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setIsCameraOn(true);

      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');

      frameIntervalRef.current = window.setInterval(() => {
        if (
          !videoRef.current ||
          !ctx ||
          socketRef.current?.readyState !== WebSocket.OPEN
        ) {
          return;
        }
        if (videoRef.current.readyState >= 2) {
          ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
          sendImageFrame(dataUrl);
        }
      }, FRAME_INTERVAL_MS);
    } catch (error) {
      toast.error('Could not access camera. Check browser permissions.');
      console.error('Error starting camera:', error);
    }
  }, [sendImageFrame]);

  const toggleCamera = useCallback(() => {
    if (isCameraOn) {
      stopCamera();
    } else {
      startCamera();
    }
  }, [isCameraOn, startCamera, stopCamera]);

  const sendUploadedImage = useCallback(
    (file: File) => {
      if (!file) return;
      if (socketRef.current?.readyState !== WebSocket.OPEN) {
        toast.error('Live session is not connected.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          sendImageFrame(reader.result);
          toast.success(`Sent "${file.name}" to live vision session.`);
        }
      };
      reader.readAsDataURL(file);
    },
    [sendImageFrame]
  );

  const connect = useCallback(() => {
    if (socketRef.current || connectionStatus === 'connecting') return;
    connectionErrorRef.current = false;
    setConnectionStatus('connecting');
    const ws = new WebSocket(WS_BASE_URL);

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          config: {
            isRagEnabled,
            sessionId,
            voiceEngine,
          },
        })
      );
      toast.success('Live connection established!');
      setConnectionStatus('connected');
      setConversationStatus('idle');
      playbackAudioContextRef.current = new window.AudioContext();
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);

      if (data.error) {
        connectionErrorRef.current = true;
        toast.error(data.error);
        setConnectionStatus('error');
        setConversationStatus('idle');
        return;
      }

      if (data.citations) {
        setVoiceCitations(data.citations);
      }

      if (data.telemetry) {
        updateTelemetry({
          ragRetrievalMs:
            typeof data.telemetry.rag_retrieval_ms === 'number'
              ? data.telemetry.rag_retrieval_ms
              : undefined,
          provider: data.telemetry.provider || undefined,
        });
      }

      if (data.assistant_text) {
        if (turnStartRef.current !== null) {
          const rtt = Math.round(performance.now() - turnStartRef.current);
          turnStartRef.current = null;
          updateTelemetry({ voiceRttMs: rtt });
        }
        setLastReplyText(data.assistant_text);
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(data.assistant_text);
          utter.onstart = () => setConversationStatus('speaking');
          utter.onend = () => setConversationStatus('idle');
          window.speechSynthesis.speak(utter);
        } else {
          setConversationStatus('idle');
        }
        return;
      }

      if (data.audio_chunk) {
        if (turnStartRef.current !== null) {
          const rtt = Math.round(performance.now() - turnStartRef.current);
          turnStartRef.current = null;
          updateTelemetry({ voiceRttMs: rtt });
        }

        const byteString = atob(data.audio_chunk);
        const byteArray = new Uint8Array(byteString.length);
        for (let i = 0; i < byteString.length; i++) {
          byteArray[i] = byteString.charCodeAt(i);
        }
        audioQueueRef.current.push(byteArray.buffer);
        processAudioQueue();
      }
    };

    ws.onerror = () => {
      connectionErrorRef.current = true;
      toast.error('Live connection error.');
      setConnectionStatus('error');
    };
    ws.onclose = () => {
      socketRef.current = null;
      if (connectionErrorRef.current) {
        setConnectionStatus('error');
      } else {
        toast.success('Live connection closed.');
        setConnectionStatus('disconnected');
      }
    };
    socketRef.current = ws;
  }, [
    connectionStatus,
    isRagEnabled,
    sessionId,
    voiceEngine,
    processAudioQueue,
    updateTelemetry,
  ]);

  const startRecording = async () => {
    if (audioWorkletNodeRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: SAMPLE_RATE_TO_GEMINI,
        },
      });
      mediaStreamRef.current = stream;
      recordingAudioContextRef.current = new AudioContext({
        sampleRate: SAMPLE_RATE_TO_GEMINI,
      });
      await recordingAudioContextRef.current.audioWorklet.addModule(
        '/worklets/audio-processor.js'
      );
      const workletNode = new AudioWorkletNode(
        recordingAudioContextRef.current,
        'audio-processor',
        { processorOptions: { bufferSize: 4096 } }
      );
      audioWorkletNodeRef.current = workletNode;
      workletNode.port.onmessage = (event) => {
        if (socketRef.current?.readyState === WebSocket.OPEN) {
          const pcmData = new Uint8Array(event.data.pcmData);
          let binary = '';
          for (let i = 0; i < pcmData.byteLength; i++) {
            binary += String.fromCharCode(pcmData[i]);
          }
          const base64Audio = btoa(binary);
          socketRef.current.send(JSON.stringify({ audio_chunk: base64Audio }));
        }
      };
      const source =
        recordingAudioContextRef.current.createMediaStreamSource(stream);
      source.connect(workletNode);
      setConversationStatus('recording');
    } catch (error) {
      toast.error('Could not start recording. Microphone permission needed.');
      console.error('Error starting recording:', error);
    }
  };

  const stopRecording = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    if (audioWorkletNodeRef.current) {
      audioWorkletNodeRef.current.port.close();
      audioWorkletNodeRef.current.disconnect();
      audioWorkletNodeRef.current = null;
    }
    if (recordingAudioContextRef.current) {
      recordingAudioContextRef.current.close().then(() => {
        recordingAudioContextRef.current = null;
      });
    }
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ audio_end: true }));
    }
    turnStartRef.current = performance.now();
    setConversationStatus('processing');
  };

  const toggleRecording = () => {
    if (conversationStatus === 'idle') startRecording();
    else if (conversationStatus === 'recording') stopRecording();
  };

  const disconnect = () => {
    stopRecording();
    stopCamera();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    socketRef.current?.close();
    socketRef.current = null;
    if (playbackAudioContextRef.current) {
      playbackAudioContextRef.current.close().then(() => {
        playbackAudioContextRef.current = null;
      });
    }
  };

  return {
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
  };
};
