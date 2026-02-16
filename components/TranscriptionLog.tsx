
import React, { useEffect, useRef } from 'react';
import { TranscriptionEntry } from '../types';

interface TranscriptionLogProps {
  entries: TranscriptionEntry[];
  isRecording: boolean;
  partialUserText?: string;
  partialModelText?: string;
  onRetry?: (id: string) => void;
}

const TranscriptionLog: React.FC<TranscriptionLogProps> = ({
  entries,
  isRecording,
  partialUserText = '',
  partialModelText = '',
  onRetry
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, partialUserText, partialModelText]);

  return (
    <div className="flex-1 overflow-hidden flex flex-col glass rounded-3xl p-6 min-h-[400px]">
      <div className="flex items-center justify-between mb-4 border-b border-slate-700 pb-3">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          Conversation
          {isRecording && (
            <span className="flex h-2 w-2 rounded-full bg-red-500 animate-pulse"></span>
          )}
        </h2>
        <span className="text-xs text-slate-400">{entries.length} entries</span>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto space-y-4 pr-2 scroll-smooth">
        {entries.length === 0 && !partialUserText && !partialModelText ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 opacity-20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
            <p className="text-sm">Start a conversation to see translations</p>
          </div>
        ) : (
          <>
            {entries.map((entry) => (
              <div
                key={entry.id}
                className={`flex flex-col ${entry.type === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 relative group ${entry.type === 'user'
                    ? 'bg-blue-600 text-white rounded-tr-none'
                    : entry.status === 'error'
                      ? 'bg-red-900/40 border border-red-500/50 text-red-200 rounded-tl-none'
                      : 'bg-slate-700 text-slate-100 rounded-tl-none'
                    }`}
                >
                  <p className="text-sm leading-relaxed">{entry.text}</p>

                  {entry.type === 'model' && entry.status === 'error' && onRetry && (
                    <button
                      onClick={() => onRetry(entry.id)}
                      className="mt-2 text-xs bg-red-500 hover:bg-red-600 text-white px-3 py-1 rounded-lg transition-colors flex items-center gap-1 shadow-lg shadow-red-900/20"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      Retry Translation
                    </button>
                  )}

                  <div className={`text-[10px] mt-1 opacity-60 text-right`}>
                    {entry.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </div>
            ))}

            {/* Partial User Transcription */}
            {partialUserText && (
              <div className="flex flex-col items-end">
                <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-blue-500/60 text-white rounded-tr-none border-2 border-blue-400/40">
                  <p className="text-sm leading-relaxed italic opacity-90">
                    {partialUserText}
                    <span className="inline-block w-1 h-4 bg-white ml-1 animate-pulse"></span>
                  </p>
                  <div className="text-[10px] mt-1 opacity-50 text-right">typing...</div>
                </div>
              </div>
            )}

            {/* Partial Model Transcription */}
            {partialModelText && (
              <div className="flex flex-col items-start">
                <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-slate-600/60 text-slate-100 rounded-tl-none border-2 border-slate-500/40">
                  <p className="text-sm leading-relaxed italic opacity-90">
                    {partialModelText}
                    <span className="inline-block w-1 h-4 bg-slate-300 ml-1 animate-pulse"></span>
                  </p>
                  <div className="text-[10px] mt-1 opacity-50">translating...</div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default TranscriptionLog;
