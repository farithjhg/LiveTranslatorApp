
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage } from '@google/genai';
import LanguageSelector from './components/LanguageSelector';
import TranscriptionLog from './components/TranscriptionLog';
import AudioVisualizer from './components/AudioVisualizer';
import { SUPPORTED_LANGUAGES, TranscriptionEntry } from './types';
import { createBlob, decode, decodeAudioData } from './utils/audioHelpers';

const App: React.FC = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [sourceLang, setSourceLang] = useState('en-US');
  const [targetLang, setTargetLang] = useState('es-ES');
  const [transcriptions, setTranscriptions] = useState<TranscriptionEntry[]>([]);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');

  const sessionRef = useRef<any>(null);
  const audioContextInRef = useRef<AudioContext | null>(null);
  const audioContextOutRef = useRef<AudioContext | null>(null);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);

  const currentInputTranscription = useRef('');
  const currentOutputTranscription = useRef('');

  const stopSession = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.close();
      sessionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (scriptProcessorRef.current) {
      scriptProcessorRef.current.disconnect();
      scriptProcessorRef.current = null;
    }
    if (audioContextInRef.current) {
      audioContextInRef.current.close();
      audioContextInRef.current = null;
    }
    sourcesRef.current.forEach(s => s.stop());
    sourcesRef.current.clear();
    setIsRecording(false);
    setStatus('idle');
  }, []);

  const startSession = useCallback(async () => {
    try {
      setStatus('connecting');
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });

      const srcName = SUPPORTED_LANGUAGES.find(l => l.code === sourceLang)?.name || 'Source';
      const targetName = SUPPORTED_LANGUAGES.find(l => l.code === targetLang)?.name || 'Target';

      const systemInstruction = `
        You are a highly efficient real-time voice translator between ${srcName} and ${targetName}.
        Guidelines:
        1. If the user speaks in ${srcName}, immediately translate it to ${targetName}.
        2. If the user speaks in ${targetName}, immediately translate it to ${srcName}.
        3. Only speak the translation. Do not add conversational fillers, commentary, or say things like "The translation is...".
        4. Maintain the speaker's tone, emotion, and register as closely as possible.
        5. If the user's input is ambiguous, provide the most likely translation.
        6. You are a tool for seamless communication.
      `.trim();

      audioContextInRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      audioContextOutRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            setStatus('connected');
            setIsRecording(true);
            
            const source = audioContextInRef.current!.createMediaStreamSource(stream);
            const scriptProcessor = audioContextInRef.current!.createScriptProcessor(4096, 1, 1);
            scriptProcessorRef.current = scriptProcessor;

            scriptProcessor.onaudioprocess = (audioProcessingEvent) => {
              const inputData = audioProcessingEvent.inputBuffer.getChannelData(0);
              const pcmBlob = createBlob(inputData);
              sessionPromise.then((session) => {
                session.sendRealtimeInput({ media: pcmBlob });
              });
            };

            source.connect(scriptProcessor);
            scriptProcessor.connect(audioContextInRef.current!.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            // Handle Transcriptions
            if (message.serverContent?.outputTranscription) {
              currentOutputTranscription.current += message.serverContent.outputTranscription.text;
            } else if (message.serverContent?.inputTranscription) {
              currentInputTranscription.current += message.serverContent.inputTranscription.text;
            }

            if (message.serverContent?.turnComplete) {
              const userText = currentInputTranscription.current;
              const modelText = currentOutputTranscription.current;
              
              if (userText.trim()) {
                setTranscriptions(prev => [...prev, {
                  id: Math.random().toString(36).substr(2, 9),
                  type: 'user',
                  text: userText,
                  timestamp: new Date()
                }]);
              }
              if (modelText.trim()) {
                setTranscriptions(prev => [...prev, {
                  id: Math.random().toString(36).substr(2, 9),
                  type: 'model',
                  text: modelText,
                  timestamp: new Date()
                }]);
              }
              currentInputTranscription.current = '';
              currentOutputTranscription.current = '';
            }

            // Handle Audio Output
            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio) {
              setIsAiSpeaking(true);
              const outCtx = audioContextOutRef.current!;
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, outCtx.currentTime);
              
              const audioBuffer = await decodeAudioData(
                decode(base64Audio),
                outCtx,
                24000,
                1
              );

              const sourceNode = outCtx.createBufferSource();
              sourceNode.buffer = audioBuffer;
              sourceNode.connect(outCtx.destination);
              
              sourceNode.addEventListener('ended', () => {
                sourcesRef.current.delete(sourceNode);
                if (sourcesRef.current.size === 0) {
                  setIsAiSpeaking(false);
                }
              });

              sourceNode.start(nextStartTimeRef.current);
              nextStartTimeRef.current += audioBuffer.duration;
              sourcesRef.current.add(sourceNode);
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => s.stop());
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setIsAiSpeaking(false);
            }
          },
          onerror: (e) => {
            console.error('Gemini Live error:', e);
            setStatus('error');
            stopSession();
          },
          onclose: () => {
            setStatus('idle');
            setIsRecording(false);
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: systemInstruction,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
          },
          outputAudioTranscription: {},
          inputAudioTranscription: {},
        },
      });

      sessionRef.current = await sessionPromise;
    } catch (err) {
      console.error('Failed to start session:', err);
      setStatus('error');
    }
  }, [sourceLang, targetLang, stopSession]);

  const toggleRecording = () => {
    if (isRecording) {
      stopSession();
    } else {
      startSession();
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col p-4 md:p-8">
      {/* Header */}
      <header className="max-w-5xl mx-auto w-full flex flex-col md:flex-row items-center justify-between mb-8 gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-900/40">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-white leading-tight">Gemini Live</h1>
            <p className="text-xs text-slate-400 font-medium tracking-wide uppercase">Real-time Translator</p>
          </div>
        </div>

        <div className="flex items-center gap-4 bg-slate-900/50 px-4 py-2 rounded-2xl border border-slate-800">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">Mic</span>
            <AudioVisualizer isActive={isRecording && !isAiSpeaking} type="input" />
          </div>
          <div className="w-px h-4 bg-slate-700 mx-1"></div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">AI</span>
            <AudioVisualizer isActive={isAiSpeaking} type="output" />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto w-full flex-1 flex flex-col gap-6">
        {/* Controls Card */}
        <div className="glass rounded-[2rem] p-6 shadow-2xl">
          <LanguageSelector
            sourceLang={sourceLang}
            targetLang={targetLang}
            onSourceChange={setSourceLang}
            onTargetChange={setTargetLang}
            disabled={isRecording || status === 'connecting'}
          />

          <div className="mt-8 flex flex-col items-center">
            <button
              onClick={toggleRecording}
              disabled={status === 'connecting'}
              className={`
                group relative flex items-center justify-center w-20 h-20 rounded-full transition-all duration-500
                ${isRecording 
                  ? 'bg-red-500 hover:bg-red-600 shadow-red-900/30' 
                  : 'bg-blue-600 hover:bg-blue-700 shadow-blue-900/30'}
                ${status === 'connecting' ? 'opacity-50 cursor-not-allowed' : 'shadow-2xl'}
              `}
            >
              {status === 'connecting' ? (
                <div className="w-8 h-8 border-4 border-white/20 border-t-white rounded-full animate-spin"></div>
              ) : isRecording ? (
                <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-white" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8 7a1 1 0 00-1-1H7a1 1 0 00-1 1v6a1 1 0 001 1h1a1 1 0 001-1V7zm5 0a1 1 0 00-1-1h-1a1 1 0 00-1 1v6a1 1 0 001 1h1a1 1 0 001-1V7z" clipRule="evenodd" />
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-white" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd" />
                </svg>
              )}
              {isRecording && (
                <span className="absolute -top-1 -right-1 w-24 h-24 bg-red-500/20 rounded-full animate-ping pointer-events-none"></span>
              )}
            </button>
            <p className="mt-4 text-sm font-medium text-slate-400">
              {status === 'idle' && 'Click to start translating'}
              {status === 'connecting' && 'Connecting to Gemini...'}
              {status === 'connected' && 'Listening... Start speaking!'}
              {status === 'error' && 'Connection failed. Try again.'}
            </p>
          </div>
        </div>

        {/* Translation History */}
        <TranscriptionLog entries={transcriptions} isRecording={isRecording} />
      </main>

      {/* Footer */}
      <footer className="max-w-5xl mx-auto w-full mt-8 flex justify-center">
        <div className="flex items-center gap-6 text-slate-500 text-xs">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-blue-500"></div>
            <span>Powered by Gemini 2.5 Flash</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-500"></div>
            <span>Low-Latency PCM Audio</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-purple-500"></div>
            <span>Live Native Translation</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;
