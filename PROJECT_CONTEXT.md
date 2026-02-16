# LiveTranslatorApp - Project Context

## Project Overview

**Name**: Gemini Live Translator  
**Type**: Real-time voice-to-voice translation web application  
**Tech Stack**: React 19, TypeScript, Vite, Google Gemini AI, Web Audio API  
**Purpose**: Enable seamless bidirectional real-time translation between speakers of different languages using Gemini 2.5 Flash Native Audio

The application leverages Google's Gemini AI with native audio support to provide low-latency, voice-to-voice translation without intermediate text processing.

---

## Architecture Overview

### **Technology Stack**

- **Frontend Framework**: React 19.2.4 with TypeScript
- **Build Tool**: Vite 6.2.0
- **Styling**: TailwindCSS (via CDN)
- **AI Integration**: Google Gemini AI (@google/genai ^1.40.0)
- **Audio Processing**: Web Audio API (native browser APIs)
- **Module System**: ES Modules with import maps

### **Project Structure**

```
LiveTranslatorApp/
├── App.tsx                    # Main application component (session management, audio handling)
├── index.tsx                  # React DOM entry point
├── index.html                 # HTML entry with Tailwind CDN and import maps
├── types.ts                   # Shared TypeScript types and constants
├── components/
│   ├── LanguageSelector.tsx   # Language selection UI component
│   ├── TranscriptionLog.tsx   # Conversation history display
│   └── AudioVisualizer.tsx    # Visual audio activity indicator
├── utils/
│   └── audioHelpers.ts        # Audio encoding/decoding utilities
├── package.json               # NPM dependencies
├── tsconfig.json              # TypeScript configuration
└── vite.config.ts             # Vite build configuration
```

---

## Key Architectural Patterns

### **1. Session-Based Real-Time Communication**

The app uses a **persistent WebSocket-style session** with Gemini AI (`ai.live.connect()`) rather than traditional request/response patterns.

**Pattern Location**: `App.tsx` lines 52-194

```typescript
// Session management pattern
const sessionRef = useRef<any>(null);
const startSession = useCallback(async () => {
  const session = await ai.live.connect({
    model: 'gemini-2.5-flash-native-audio-preview-12-2025',
    callbacks: { onopen, onmessage, onerror, onclose },
    config: { responseModalities: [Modality.AUDIO], ... }
  });
  sessionRef.current = session;
}, [sourceLang, targetLang]);
```

**Key Characteristics**:
- Single long-lived connection per translation session
- Bidirectional streaming (user audio → AI, AI audio → user)
- Session lifecycle managed through refs to persist across renders

### **2. Dual Audio Context Architecture**

The app maintains **two separate AudioContexts** with different sample rates for optimal quality.

**Pattern Location**: `App.tsx` lines 19-20, 71-72

```typescript
// Input: 16kHz for voice recognition
audioContextInRef.current = new AudioContext({ sampleRate: 16000 });

// Output: 24kHz for higher quality playback
audioContextOutRef.current = new AudioContext({ sampleRate: 24000 });
```

**Why This Matters**:
- Input audio optimized for speech recognition (lower bandwidth)
- Output audio optimized for natural-sounding playback (higher quality)
- Each context must be properly cleaned up to avoid memory leaks

### **3. PCM Audio Streaming with ScriptProcessorNode**

Real-time audio is captured using the deprecated-but-functional `ScriptProcessorNode` API.

**Pattern Location**: `App.tsx` lines 84-97

```typescript
const scriptProcessor = audioContextInRef.current!.createScriptProcessor(4096, 1, 1);
scriptProcessor.onaudioprocess = (event) => {
  const inputData = event.inputBuffer.getChannelData(0);
  const pcmBlob = createBlob(inputData); // Float32Array → Int16 → base64
  session.sendRealtimeInput({ media: pcmBlob });
};
```

**Key Points**:
- 4096 buffer size balances latency and processing efficiency
- Audio converted from Float32Array to Int16 PCM before transmission
- Real-time streaming requires careful buffer management

### **4. Scheduled Audio Playback Queue**

AI response audio chunks are queued and scheduled to play sequentially without gaps.

**Pattern Location**: `App.tsx` lines 131-159

```typescript
const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
const nextStartTimeRef = useRef(0);

// Schedule each chunk to start when the previous one ends
nextStartTimeRef.current = Math.max(nextStartTimeRef.current, outCtx.currentTime);
sourceNode.start(nextStartTimeRef.current);
nextStartTimeRef.current += audioBuffer.duration;
sourcesRef.current.add(sourceNode);
```

**Why This Pattern**:
- Prevents audio gaps or overlaps between chunks
- Maintains smooth, continuous speech output
- Allows interruption handling (clearing queue on user interruption)

### **5. Auto-Segmentation for Long Utterances**

The app implements automatic turn segmentation for continuous speech (e.g., presentations), committing chunks every 15 seconds if the user doesn't pause.

**Pattern Location**: `App.tsx` lines 306-311

```typescript
const now = Date.now();
if (now - lastSegmentationTime.current > 15000 && currentInputTranscription.current.length > 100) {
  commitTurnChunk(currentInputTranscription.current, currentOutputTranscription.current);
}
```

### **6. Explicit Fallback Translation**

When the live streaming session fails to provide a transcription (e.g., due to noise or model gaps), the app falls back to a discrete `generateContent` call using the `gemini-2.5-flash` model.

**Pattern Location**: `App.tsx` lines 345-400

```typescript
const performExplicitTranslation = async () => {
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    // ... prompt with source/target language context
  });
  // ... update transcriptions state
};
```

### **7. Glassmorphic UI Design System**

The UI uses a consistent **dark glassmorphic design pattern** across all components.

The UI uses a consistent **dark glassmorphic design pattern** across all components.

**Pattern Location**: `index.html` lines 16-20, `App.tsx` line 236

```css
.glass {
  background: rgba(30, 41, 59, 0.7);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.1);
}
```

**Design Principles**:
- Dark theme base (`bg-slate-950`)
- Semi-transparent cards with blur effects
- Consistent border-radius (`rounded-2xl`, `rounded-3xl`)
- Accent colors: Blue (primary), Red (recording), Green (AI output)

---

## Component Architecture

### **App.tsx** (Main Container)
**Responsibilities**:
- Gemini session lifecycle management
- Audio input/output handling
- State management (recording status, transcriptions, connection state)
- Cleanup of audio resources

**State Management**:
```typescript
const [isRecording, setIsRecording] = useState(false);
const [sourceLang, setSourceLang] = useState('en-US');
const [targetLang, setTargetLang] = useState('es-ES');
const [transcriptions, setTranscriptions] = useState<TranscriptionEntry[]>([]);
const [isAiSpeaking, setIsAiSpeaking] = useState(false);
const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
```

### **LanguageSelector.tsx**
**Pattern**: Controlled component with disabled state during recording
```typescript
interface LanguageSelectorProps {
  sourceLang: string;
  targetLang: string;
  onSourceChange: (code: string) => void;
  onTargetChange: (code: string) => void;
  disabled: boolean; // Prevents changes during active session
}
```

### **TranscriptionLog.tsx**
**Pattern**: Auto-scrolling list with scroll-to-bottom on new messages
```typescript
useEffect(() => {
  if (scrollRef.current) {
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }
}, [entries]); // Re-scroll on new transcription entries
```

**UI Pattern**: Chat-like interface with user messages aligned right (blue) and AI responses aligned left (slate).

### **AudioVisualizer.tsx**
**Pattern**: Animated bar chart controlled by `isActive` boolean
- 8 bars with staggered animation delays
- CSS keyframe animation (`wave`) for visual feedback
- Different colors for input (blue) vs. output (green)

---

## Configuration & Environment

### **API Key Management**

**Pattern**: Environment variable loaded via Vite's `loadEnv`

**Location**: `vite.config.ts` lines 6, 14-15

```typescript
const env = loadEnv(mode, '.', '');
define: {
  'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
}
```

**Usage**: `process.env.API_KEY` in `App.tsx` line 55

**Setup**: Create `.env.local` file with `GEMINI_API_KEY=your_key_here`

### **TypeScript Configuration**

**Key Settings** (`tsconfig.json`):
- `target: "ES2022"` - Modern JavaScript features
- `jsx: "react-jsx"` - New JSX transform (no React import needed)
- `moduleResolution: "bundler"` - Vite-compatible resolution
- `allowImportingTsExtensions: true` - Import `.tsx` files directly
- `noEmit: true` - Vite handles compilation

### **Vite Configuration**

**Dev Server**: Port 3000, accessible on all network interfaces (`0.0.0.0`)
**Alias**: `@/` resolves to project root for cleaner imports
**Plugin**: React Fast Refresh enabled

---

## Data Flow & State Management

### **Audio Input Flow**

```
User Microphone
  ↓ getUserMedia()
MediaStream
  ↓ createMediaStreamSource()
AudioContext (16kHz)
  ↓ ScriptProcessorNode (4096 buffer)
Float32Array
  ↓ createBlob() helper
Int16 PCM → base64
  ↓ sendRealtimeInput()
Gemini AI Session
```

### **Audio Output Flow**

```
Gemini AI Response
  ↓ onmessage callback
base64 audio data
  ↓ decode() helper
Uint8Array
  ↓ decodeAudioData() helper
AudioBuffer (24kHz)
  ↓ BufferSourceNode
AudioContext.destination
  ↓
User Speakers
```

### **Transcription Flow**

```
Gemini AI Transcription Events
  ↓
Accumulate in refs (inputTranscription/outputTranscription)
  ↓ turnComplete event
Finalize entries
  ↓ setTranscriptions()
React state update
  ↓
TranscriptionLog component re-renders
```

---

## Audio Helpers Utilities

### **Purpose**: Convert between different audio formats required by Web Audio API and Gemini AI

**Location**: `utils/audioHelpers.ts`

### **Key Functions**

#### `encode(bytes: Uint8Array): string`
Converts binary audio data to base64 string for transmission.

#### `decode(base64: string): Uint8Array`
Converts base64 string back to binary audio data.

#### `decodeAudioData(data, ctx, sampleRate, numChannels): Promise<AudioBuffer>`
**Critical Function**: Converts raw PCM Int16 data to Web Audio API `AudioBuffer`.

**Process**:
1. Convert Uint8Array → Int16Array
2. Create AudioBuffer with specified sample rate
3. Normalize Int16 values to Float32 range (-1.0 to 1.0)

#### `createBlob(data: Float32Array)`
Converts microphone Float32 audio to PCM blob for Gemini AI.

**Return Format**:
```typescript
{ 
  data: string,              // base64 encoded
  mimeType: 'audio/pcm;rate=16000' 
}
```

---

## Type Definitions

### **TranscriptionEntry** (`types.ts`)
```typescript
interface TranscriptionEntry {
  id: string;           // Unique ID
  type: 'user' | 'model'; // Sender type
  text: string;         // Transcribed/Translated text
  timestamp: Date;      // Creation timestamp
  isPartial?: boolean;  // True for in-progress transcriptions
  status?: 'pending' | 'success' | 'error';
  originalText?: string; // Captured source text (for retry/fallback)
}
```

### **Language** (`types.ts`)
```typescript
interface Language {
  code: string;        // BCP-47 code (e.g., 'en-US')
  name: string;        // English name
  nativeName: string;  // Native language name
}
```

### **SUPPORTED_LANGUAGES**
Static array of 10 languages: English, Spanish, French, German, Italian, Japanese, Korean, Chinese (Simplified), Portuguese, Russian.

**Usage**: Powers both language selector dropdowns.

---

## System Prompting Strategy

### **Dynamic Bidirectional Translation Prompt**

**Location**: `App.tsx` lines 57-69

```typescript
const systemInstruction = `
  You are a highly efficient real-time voice translator between ${srcName} and ${targetName}.
  Guidelines:
  1. If the user speaks in ${srcName}, immediately translate it to ${targetName}.
  2. If the user speaks in ${targetName}, immediately translate it to ${srcName}.
  3. Only speak the translation. Do not add conversational fillers...
  4. Maintain the speaker's tone, emotion, and register...
`.trim();
```

**Key Principles**:
- **Bidirectional**: Supports translation in both directions automatically
- **Minimal latency**: "Immediately translate" instruction
- **Natural output**: Preserve tone and emotion
- **No meta-commentary**: Avoid "The translation is..." type responses

---

## Critical Implementation Details

### **Resource Cleanup Pattern**

**Problem**: Audio contexts, media streams, and sessions must be cleaned up to prevent memory leaks.

**Solution**: `stopSession()` callback with comprehensive cleanup (lines 29-50).

```typescript
const stopSession = useCallback(() => {
  if (sessionRef.current) sessionRef.current.close();
  if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
  if (scriptProcessorRef.current) scriptProcessorRef.current.disconnect();
  if (audioContextInRef.current) audioContextInRef.current.close();
  sourcesRef.current.forEach(s => s.stop());
  sourcesRef.current.clear();
}, []);
```

### **Interruption Handling**

**Pattern**: When user speaks during AI playback, clear audio queue immediately.

**Location**: `App.tsx` lines 161-166

```typescript
if (message.serverContent?.interrupted) {
  sourcesRef.current.forEach(s => s.stop());
  sourcesRef.current.clear();
  nextStartTimeRef.current = 0;
  setIsAiSpeaking(false);
}
```

### **Module Loading via Import Maps**

**Pattern**: Uses import maps for dependency resolution instead of bundling all dependencies.

**Location**: `index.html` lines 22-31

**Benefit**: Faster development iteration, CDN-based dependencies.

---

## Development Workflow

### **Local Development**

```bash
npm install          # Install dependencies
npm run dev          # Start Vite dev server on port 3001
```

### **Environment Setup**

1. Create `.env.local` file
2. Add `GEMINI_API_KEY=your_api_key_here`
3. Key is injected as `process.env.API_KEY` at build time

### **Production Build**

```bash
npm run build        # Creates optimized production bundle
npm run preview      # Preview production build locally
```

---

## Known Constraints & Considerations

### **Browser Compatibility**

- **Required Features**: Web Audio API, MediaStream API, ES2022
- **Optimal Browsers**: Chrome, Edge (Chromium-based)
- **Limitations**: ScriptProcessorNode is deprecated (but still functional)

### **API Limitations**

- **Model**: `gemini-2.5-flash-native-audio-preview-12-2025` (preview model)
- **Audio Format**: PCM only (16kHz input, 24kHz output)
- **Response Modality**: Audio only (text responses disabled)

### **Performance Considerations**

- **Buffer Size**: 4096 samples balances latency vs. processing overhead
- **Sample Rates**: Fixed at 16kHz (input) and 24kHz (output)
- **Audio Queue**: Unbounded queue may grow if AI generates responses faster than playback

### **Error Handling**

Currently minimal error handling. Connection errors trigger status change but no retry logic implemented.

**Improvement Opportunity**: Add exponential backoff retry for connection failures.

---

## Extension Points

### **Adding New Languages**

**Location**: `types.ts` line 15

Add new language objects to `SUPPORTED_LANGUAGES` array:
```typescript
{ code: 'hi-IN', name: 'Hindi', nativeName: 'हिन्दी' }
```

### **Customizing AI Voice**

**Location**: `App.tsx` line 182

Modify `voiceConfig.voiceName` (currently set to 'Kore').

Available voices depend on Gemini API documentation.

### **Changing UI Theme**

**Global Styles**: `index.html` lines 10-20 (body background, glass effect)  
**Tailwind Classes**: Search for `bg-slate-`, `bg-blue-`, `bg-red-` throughout components

### **Adding Audio Effects**

**Extension Point**: Insert effects between `sourceNode` and `destination` in output flow (line 147).

Example:
```typescript
const gainNode = outCtx.createGain();
sourceNode.connect(gainNode);
gainNode.connect(outCtx.destination);
```

---

## Testing & Validation

### **Manual Testing Checklist**

1. **Microphone Permission**: Verify browser requests microphone access
2. **Language Selection**: Test all 10 language pairs
3. **Bidirectional Translation**: Speak in both languages sequentially
4. **Interruption**: Speak while AI is responding (should interrupt cleanly)
5. **Multiple Sessions**: Start/stop recording multiple times
6. **Transcription Accuracy**: Verify text matches spoken words
7. **Audio Quality**: Check for clicks, pops, or distortion

### **Browser Console Checks**

- No memory leaks (check Chrome DevTools Memory tab)
- No orphaned AudioContexts (should be 0 when idle)
- No uncaught errors in console

---

## Common Pitfalls & Gotchas

### **1. API Key Not Loading**

**Symptom**: Connection fails immediately  
**Cause**: `.env.local` not created or `GEMINI_API_KEY` not set  
**Solution**: Verify environment variable is set correctly

### **2. Audio Distortion**

**Symptom**: Crackling or robotic audio output  
**Cause**: Sample rate mismatch or incorrect PCM decoding  
**Solution**: Verify `sampleRate` matches expected format (16kHz in, 24kHz out)

### **3. Transcriptions Not Appearing**

**Symptom**: Audio works but no text shown  
**Cause**: `turnComplete` event not firing  
**Solution**: Check Gemini session config includes `inputAudioTranscription` and `outputAudioTranscription`

### **4. Session Not Closing Properly**

**Symptom**: Multiple concurrent sessions or resource exhaustion  
**Cause**: Missing cleanup in `stopSession()`  
**Solution**: Ensure all refs are cleared and connections closed

### **5. Language Changes Mid-Session**

**Symptom**: Incorrect translations after changing languages  
**Cause**: System instruction not updated  
**Solution**: Language selectors are disabled during recording (enforced in UI)

---

## Quick Reference: File Purposes

| File | Primary Responsibility |
|------|------------------------|
| `App.tsx` | Session management, audio I/O, main application logic |
| `index.tsx` | React DOM mounting |
| `index.html` | HTML shell, Tailwind CDN, import maps |
| `types.ts` | Shared interfaces, language constants |
| `components/LanguageSelector.tsx` | Language selection UI |
| `components/TranscriptionLog.tsx` | Chat-like conversation display |
| `components/AudioVisualizer.tsx` | Visual audio activity indicator |
| `utils/audioHelpers.ts` | PCM/base64 conversion utilities |
| `vite.config.ts` | Build configuration, env variable injection |
| `tsconfig.json` | TypeScript compiler settings |
| `package.json` | Dependencies and scripts |

---

## Quick Start Context Summary

**For AI Agents**: This app is a React-based real-time voice translator using Gemini AI's native audio capabilities. Key patterns: dual AudioContexts (16kHz in, 24kHz out), session-based WebSocket-style communication, PCM audio streaming, scheduled audio playback queuing, and glassmorphic dark UI design. All audio processing happens client-side with no intermediate text conversion. Sessions are stateful and require proper cleanup. Environment setup requires `GEMINI_API_KEY` in `.env.local`.
