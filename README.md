# 🎙️ Gemini Live Translator

### Real-time, Voice-to-Voice Bidirectional Translation powered by Gemini 2.5 Flash

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![React](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![Gemini](https://img.shields.io/badge/AI-Gemini%202.5%20Flash-orange.svg)](https://deepmind.google/technologies/gemini/)

<div align="center">
  <img width="400" alt="Gemini Live Translator Interface" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
  <p><em>Seamlessly bridge language gaps with Google's most advanced native audio AI.</em></p>
</div>

---

## ✨ Features

- **🚀 Native Audio Streaming**: Direct voice-to-voice translation using Gemini 2.5 Flash Native Audio. No intermediate text-to-speech or speech-to-text bottlenecks.
- **⚡ Ultra-Low Latency**: Optimized PCM audio streaming with ~128ms latency for near-instantaneous responses.
- **🔄 Bidirectional Interpretation**: Automatically detects which language is being spoken and translates to the other.
- **🛡️ Dual-Model Reliability**: Uses live streaming as the primary mode, with a discrete `gemini-2.5-flash` fallback for maximum reliability.
- **📝 Live Transcription**: See your words and the translation appear in real-time as you speak.
- **🧩 Auto-Segmentation**: Smart turn detection and auto-chunking (every 15s) to handle long-form speech and presentations.
- **🎨 Premium UI**: A beautiful, dark glassmorphic interface built with TailwindCSS and React 19.

---

## 🛠️ Tech Stack

- **Framework**: React 19 (TypeScript)
- **Build Tool**: Vite 6.2
- **AI Engine**: Google Gemini AI (`@google/genai`)
- **Audio Processing**: Web Audio API (Native Browser PCM)
- **Styling**: TailwindCSS with Glassmorphism
- **Model**: `gemini-2.5-flash-native-audio-preview-12-2025`

---

## 🚀 Getting Started

### Prerequisites

- Node.js (v18 or higher)
- A Google Gemini API Key from [Google AI Studio](https://aistudio.google.com/)

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/farithjhg/LiveTranslatorApp.git
   cd LiveTranslatorApp
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure Environment Variables**:
   Create a `.env.local` file in the root directory:
   ```bash
   GEMINI_API_KEY=your_api_key_here
   ```

4. **Launch the app**:
   ```bash
   npm run dev
   ```
   The application will be available at `http://localhost:3001`.

---

## 📐 Architecture Overview

The application follows a **Session-Based Streaming Architecture**:

1.  **Input Context (16kHz)**: Captures user microphone input and chunks it into 2048-sample PCM blobs.
2.  **AI Session**: Maintains a long-lived WebSocket connection to Gemini via `ai.live.connect()`.
3.  **Real-time Logic**: Accumulates transcriptions in refs to prevent unnecessary React re-renders, updating state only on turn completion or segmentation.
4.  **Output Context (24kHz)**: Schedules AI-generated audio chunks for seamless, gapless playback.
5.  **Fallback/Retry**: Integrated discrete translation model calls for handling edge cases where the live session might skip a transcription.

For more technical details, see our [Project Context](./PROJECT_CONTEXT.md) and [Live Features Guide](./LIVE_FEATURES.md).

---

## 🤝 Contributing

Contributions are welcome! Whether it's adding new languages, optimizing audio processing, or improving the UI, feel free to open a Pull Request.

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## 📄 License

Distributed under the **MIT License**. See `LICENSE` for more information.

---

<div align="center">
  Built with ❤️ using Gemini 2.5 Flash
</div>
