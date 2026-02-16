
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
  const [partialUserText, setPartialUserText] = useState('');
  const [partialModelText, setPartialModelText] = useState('');
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [audioChunksReceived, setAudioChunksReceived] = useState(0);
  const [audioChunksPlaying, setAudioChunksPlaying] = useState(0);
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
  const lastSegmentationTime = useRef(Date.now());
  const translationAbortControllerRef = useRef<AbortController | null>(null);

  // Helper for generating unique IDs
  const generateId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  const commitTurnChunk = useCallback((userText: string, modelText: string) => {
    if (!userText.trim()) return;

    const userEntryId = generateId('user-chunk');
    const modelEntryId = generateId('model-chunk');

    setTranscriptions(prev => [
      ...prev,
      {
        id: userEntryId,
        type: 'user',
        text: userText,
        timestamp: new Date(),
        isPartial: false,
        status: 'success'
      },
      {
        id: modelEntryId,
        type: 'model',
        text: modelText || '(Translating chunk...)',
        timestamp: new Date(),
        isPartial: false,
        status: modelText ? 'success' : 'pending',
        originalText: userText
      }
    ]);

    // Reset accumulators for the next segment
    currentInputTranscription.current = '';
    currentOutputTranscription.current = '';
    setPartialUserText('');
    setPartialModelText('');
    lastSegmentationTime.current = Date.now();
  }, []);

  const retryTranslation = useCallback(async (id: string) => {
    const entry = transcriptions.find(t => t.id === id);
    if (!entry || !entry.originalText) return;

    // Reset entry to pending state
    setTranscriptions(prev => prev.map(t =>
      t.id === id ? { ...t, text: 'Translating...', status: 'pending', isPartial: true } : t
    ));

    try {
      const apiKey = process.env.REACT_APP_API_KEY || process.env.API_KEY || '';
      const ai = new GoogleGenAI({ apiKey });

      const srcName = SUPPORTED_LANGUAGES.find(l => l.code === sourceLang)?.name || 'Source';
      const targetName = SUPPORTED_LANGUAGES.find(l => l.code === targetLang)?.name || 'Target';

      const prompt = `You are a translator between ${srcName} and ${targetName}. 
      If the text is in ${srcName}, translate it to ${targetName}.
      If the text is in ${targetName}, translate it to ${srcName}.
      Output ONLY the translation.
      
      Text: ${entry.originalText}`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: { responseMimeType: "text/plain" }
      });

      const translatedText = response.candidates?.[0]?.content?.parts?.[0]?.text;

      if (translatedText) {
        setTranscriptions(prev => prev.map(t =>
          t.id === id ? { ...t, text: translatedText, status: 'success', isPartial: false } : t
        ));
      } else {
        setTranscriptions(prev => prev.map(t =>
          t.id === id ? { ...t, text: 'Translation failed. Please try again.', status: 'error', isPartial: false } : t
        ));
      }
    } catch (err: any) {
      console.error("Retry translation failed:", err);
      const errorMessage = err?.message || String(err);
      setTranscriptions(prev => prev.map(t =>
        t.id === id ? { ...t, text: `Error: ${errorMessage.substring(0, 50)}...`, status: 'error', isPartial: false } : t
      ));
    }
  }, [transcriptions, sourceLang, targetLang]);

  const cleanup = useCallback(() => {
    // 1. Abort pending translations
    if (translationAbortControllerRef.current) {
      translationAbortControllerRef.current.abort();
      translationAbortControllerRef.current = null;
    }

    // 2. Close session
    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch (e) { }
      sessionRef.current = null;
    }

    // 3. Stop microphone tracks
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch (e) { }
      });
      streamRef.current = null;
    }

    // 4. Disconnect script processor
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
      } catch (e) { }
      scriptProcessorRef.current = null;
    }

    // 5. Close audio contexts properly
    const closeContext = (ctxRef: React.MutableRefObject<AudioContext | null>) => {
      if (ctxRef.current && ctxRef.current.state !== 'closed') {
        try {
          ctxRef.current.close().catch(() => { });
        } catch (e) { }
        ctxRef.current = null;
      }
    };

    closeContext(audioContextInRef);
    closeContext(audioContextOutRef);

    // 6. Stop all playing audio nodes
    sourcesRef.current.forEach(s => {
      try {
        s.stop();
      } catch (e) { }
    });
    sourcesRef.current.clear();

    setIsRecording(false);
    setStatus('idle');
    setAudioChunksReceived(0);
    setAudioChunksPlaying(0);
  }, []);

  const stopSession = useCallback(() => {
    cleanup();
  }, [cleanup]);

  useEffect(() => {
    // Cleanup on unmount
    return () => cleanup();
  }, [cleanup]);

  const startSession = useCallback(async () => {
    try {
      const apiKey = process.env.REACT_APP_API_KEY || process.env.API_KEY || '';
      if (!apiKey || apiKey === 'your_google_api_key_here') {
        alert('Missing API Key. Please configure REACT_APP_API_KEY in your .env file.');
        setStatus('error');
        return;
      }

      setStatus('connecting');
      const ai = new GoogleGenAI({ apiKey });

      const srcName = SUPPORTED_LANGUAGES.find(l => l.code === sourceLang)?.name || 'Source';
      const targetName = SUPPORTED_LANGUAGES.find(l => l.code === targetLang)?.name || 'Target';

      const systemInstruction = `
        You are an expert real-time simultaneous interpreter specializing in ${srcName} and ${targetName}.
        
        GOAL: Provide natural, fluid, and accurate translations for a live conversation.
        
        CORE PRINCIPLES:
        1. NATURAL FLOW: Focus on complete thoughts and phrases. Use natural idioms and speech patterns.
        2. NO COMMENTARY: Output ONLY the translated text. Do not explain, greet, or apologize.
        3. BIDIRECTIONAL: 
           - If user speaks ${srcName}, translate to ${targetName}.
           - If user speaks ${targetName}, translate to ${srcName}.
           - If unclear, default to ${targetName}.
        4. VERBATIM MEANING: Maintain the same tone, intensity, and nuance (formal vs informal) as the speaker.
        5. HANDLES FRAGMENTS: If someone is thinking (ums, ahs), wait for a meaningful phrase, but don't wait forever.
        6. NO TRANSLATION NOTES: Do not use [brackets] or parenthetical explanations.
      `.trim();

      // Optimized audio contexts with state checks
      if (!audioContextInRef.current || audioContextInRef.current.state === 'closed') {
        audioContextInRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
          sampleRate: 16000,
          latencyHint: 'interactive'
        });
      }
      if (!audioContextOutRef.current || audioContextOutRef.current.state === 'closed') {
        audioContextOutRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
          sampleRate: 24000,
          latencyHint: 'interactive'
        });
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        }
      });
      streamRef.current = stream;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            setStatus('connected');
            setIsRecording(true);

            if (!audioContextInRef.current) return;
            const source = audioContextInRef.current.createMediaStreamSource(stream);
            const scriptProcessor = audioContextInRef.current.createScriptProcessor(2048, 1, 1);
            scriptProcessorRef.current = scriptProcessor;

            // Chunk approach: Accumulate audio to improve performance
            let audioBuffer: Float32Array[] = [];
            let samplesAccumulated = 0;
            const SEND_THRESHOLD = 2048; // ~128ms at 16kHz for better responsiveness

            scriptProcessor.onaudioprocess = (audioProcessingEvent) => {
              const inputData = audioProcessingEvent.inputBuffer.getChannelData(0);

              // Only accumulate if we are actually recording
              audioBuffer.push(new Float32Array(inputData));
              samplesAccumulated += inputData.length;

              if (samplesAccumulated >= SEND_THRESHOLD) {
                const merged = new Float32Array(samplesAccumulated);
                let offset = 0;
                for (const chunk of audioBuffer) {
                  merged.set(chunk, offset);
                  offset += chunk.length;
                }

                const pcmBlob = createBlob(merged);

                // Use the promise to ensure we have the session instance
                sessionPromise.then((session) => {
                  if (session) {
                    session.sendRealtimeInput({ media: pcmBlob });
                  }
                }).catch(err => {
                  console.error("Failed to send audio chunk:", err);
                });

                audioBuffer = [];
                samplesAccumulated = 0;
              }
            };

            source.connect(scriptProcessor);
            scriptProcessor.connect(audioContextInRef.current.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            // Handle Transcriptions
            if (message.serverContent?.outputTranscription) {
              currentOutputTranscription.current += message.serverContent.outputTranscription.text;
              setPartialModelText(currentOutputTranscription.current);
            } else if (message.serverContent?.inputTranscription) {
              currentInputTranscription.current += message.serverContent.inputTranscription.text;
              setPartialUserText(currentInputTranscription.current);

              // Auto-Segmentation for presentations:
              // If user talks for > 15 seconds without a break, create a transcript chunk
              const now = Date.now();
              if (now - lastSegmentationTime.current > 15000 && currentInputTranscription.current.length > 100) {
                commitTurnChunk(currentInputTranscription.current, currentOutputTranscription.current);
              }
            }

            if (message.serverContent?.turnComplete) {
              const userText = currentInputTranscription.current;
              const modelText = currentOutputTranscription.current;

              // Identify Conversation Source (User Input)
              if (userText.trim()) {
                // Add USER entry immediately
                setTranscriptions(prev => [...prev, {
                  id: generateId('user'),
                  type: 'user',
                  text: userText,
                  timestamp: new Date(),
                  isPartial: false,
                  status: 'success'
                }]);

                const placeholderId = generateId('model');

                // PRIORITIZE LIVE TRANSLATION (if available and not empty)
                if (modelText.trim()) {
                  setTranscriptions(prev => [...prev, {
                    id: placeholderId,
                    type: 'model',
                    text: modelText,
                    timestamp: new Date(),
                    isPartial: false,
                    status: 'success',
                    originalText: userText
                  }]);
                } else {
                  // ONLY FALLBACK TO EXPLICIT if live was empty
                  setTranscriptions(prev => [...prev, {
                    id: placeholderId,
                    type: 'model',
                    text: 'Translating...',
                    timestamp: new Date(),
                    isPartial: true,
                    status: 'pending',
                    originalText: userText
                  }]);

                  const performExplicitTranslation = async () => {
                    translationAbortControllerRef.current = new AbortController();
                    try {
                      const prompt = `You are a translator between ${srcName} and ${targetName}. 
                      If the text is in ${srcName}, translate it to ${targetName}.
                      If the text is in ${targetName}, translate it to ${srcName}.
                      Output ONLY the translation.
                      
                      Text: ${userText}`;

                      const response = await ai.models.generateContent({
                        model: "gemini-2.5-flash",
                        contents: [{ role: "user", parts: [{ text: prompt }] }],
                        config: { responseMimeType: "text/plain" }
                      });

                      if (translationAbortControllerRef.current.signal.aborted) return;

                      const translatedText = response.candidates?.[0]?.content?.parts?.[0]?.text;

                      if (translatedText) {
                        setTranscriptions(prev => prev.map(t =>
                          t.id === placeholderId
                            ? { ...t, text: translatedText, status: 'success', isPartial: false }
                            : t
                        ));
                      } else {
                        setTranscriptions(prev => prev.map(t =>
                          t.id === placeholderId
                            ? { ...t, text: 'Translation unavailable', status: 'error', isPartial: false }
                            : t
                        ));
                      }
                    } catch (err: any) {
                      if (err.name === 'AbortError') return;
                      console.error("Translation service failed:", err);
                      const errorMessage = err?.message || String(err);
                      setTranscriptions(prev => prev.map(t =>
                        t.id === placeholderId
                          ? { ...t, text: `Error: ${errorMessage.substring(0, 50)}...`, status: 'error', isPartial: false }
                          : t
                      ));
                    }
                  };

                  performExplicitTranslation();
                }
              }

              // Clear partials
              setPartialUserText('');
              setPartialModelText('');
              currentInputTranscription.current = '';
              currentOutputTranscription.current = '';
            }

            // Handle Audio Output - Live streaming with visual feedback
            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio) {
              try {
                const outCtx = audioContextOutRef.current;
                if (!outCtx || outCtx.state === 'closed') {
                  console.warn('Audio output context is closed or missing');
                  return;
                }

                setIsAiSpeaking(true);
                setAudioChunksReceived(prev => prev + 1);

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
                  setAudioChunksPlaying(prev => Math.max(0, prev - 1));
                  if (sourcesRef.current.size === 0) {
                    setIsAiSpeaking(false);
                    setAudioChunksReceived(0);
                    setAudioChunksPlaying(0);
                  }
                });

                sourceNode.start(nextStartTimeRef.current);
                setAudioChunksPlaying(prev => prev + 1);
                nextStartTimeRef.current += audioBuffer.duration;
                sourcesRef.current.add(sourceNode);
              } catch (e) {
                console.error("Audio playback error:", e);
              }
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => s.stop());
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setIsAiSpeaking(false);
              setAudioChunksReceived(0);
              setAudioChunksPlaying(0);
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
    } catch (err: any) {
      console.error('Failed to start session:', err);
      const msg = err?.message || String(err);
      if (msg.includes('mic') || msg.includes('Permission')) {
        alert('Microphone permission denied. Please allow access to use the translator.');
      } else {
        alert(`Failed to start session: ${msg.substring(0, 100)}`);
      }
      setStatus('error');
      cleanup();
    }
  }, [sourceLang, targetLang, cleanup]);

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
          {/* Live Audio Streaming Indicator */}
          {audioChunksReceived > 0 && (
            <>
              <div className="w-px h-4 bg-slate-700 mx-1"></div>
              <div className="flex items-center gap-2">
                <div className="flex h-2 w-2 rounded-full bg-green-500 animate-pulse"></div>
                <span className="text-xs text-green-400 font-mono">
                  {audioChunksPlaying}/{audioChunksReceived} chunks
                </span>
              </div>
            </>
          )}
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
                group relative flex items-center justify-center w-20 h-20 rounded-full transition-all duration-300 transform
                ${isRecording
                  ? 'bg-red-500 hover:bg-red-600 shadow-red-900/30'
                  : 'bg-blue-600 hover:bg-blue-700 shadow-blue-900/40'}
                ${status === 'connecting'
                  ? 'opacity-50 cursor-not-allowed scale-100'
                  : 'shadow-2xl hover:scale-105 active:scale-95'}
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
        <TranscriptionLog
          entries={transcriptions}
          isRecording={isRecording}
          partialUserText={partialUserText}
          partialModelText={partialModelText}
          onRetry={retryTranslation}
        />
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
