import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from './ui/button';
import { Check, Copy, Download, ExternalLink, Terminal } from 'lucide-react';

interface LocalSetupDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

const REPO_URL = 'https://github.com/gyanranjan1717/multimodal-live-rag-voice';
const ZIP_URL = `${REPO_URL}/archive/refs/heads/main.zip`;

const DOCKER_COMMANDS = `git clone ${REPO_URL}.git
cd multimodal-live-rag-voice
docker compose up --build -d
docker compose exec ollama ollama pull qwen2.5:7b
cd client && npm install && npm run dev`;

export function LocalSetupDialog({
  isOpen,
  onOpenChange,
}: LocalSetupDialogProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(DOCKER_COMMANDS);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-blue-600" />
            Run 100% Locally (No API Keys)
          </DialogTitle>
          <DialogDescription>
            Download the source or clone the repo to run completely offline with
            Ollama, FastEmbed, ChromaDB + BM25, and faster-whisper.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button asChild className="flex-1">
              <a href={ZIP_URL} target="_blank" rel="noreferrer">
                <Download className="mr-2 h-4 w-4" />
                Download ZIP
              </a>
            </Button>
            <Button variant="outline" asChild className="flex-1">
              <a href={REPO_URL} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-2 h-4 w-4" />
                View on GitHub
              </a>
            </Button>
          </div>

          <div className="rounded-lg border bg-muted/60 p-3">
            <div className="mb-2 flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Quickstart (Docker Compose)</span>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={handleCopy}
              >
                {copied ? (
                  <>
                    <Check className="mr-1 h-3 w-3 text-emerald-500" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="mr-1 h-3 w-3" />
                    Copy
                  </>
                )}
              </Button>
            </div>
            <pre className="overflow-x-auto text-[11px] leading-relaxed text-foreground">
              {DOCKER_COMMANDS}
            </pre>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
