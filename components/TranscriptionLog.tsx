
import React, { useEffect, useRef } from 'react';
import { TranscriptionEntry } from '../types';

interface TranscriptionLogProps {
  entries: TranscriptionEntry[];
  isRecording: boolean;
}

const TranscriptionLog: React.FC<TranscriptionLogProps> = ({ entries, isRecording }) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries]);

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
        {entries.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 opacity-20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
            <p className="text-sm">Start a conversation to see translations</p>
          </div>
        ) : (
          entries.map((entry) => (
            <div
              key={entry.id}
              className={`flex flex-col ${entry.type === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                  entry.type === 'user'
                    ? 'bg-blue-600 text-white rounded-tr-none'
                    : 'bg-slate-700 text-slate-100 rounded-tl-none'
                }`}
              >
                <p className="text-sm leading-relaxed">{entry.text}</p>
                <div className={`text-[10px] mt-1 opacity-60 text-right`}>
                  {entry.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default TranscriptionLog;
