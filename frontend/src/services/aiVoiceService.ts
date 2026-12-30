import api from './api';
import { getActiveUserEmail } from './cardService';

export interface GeminiPresetVoice {
  id: string;
  label: string;
  description: string;
}

export interface CustomSavedVoice {
  id: string; // local unique id
  displayName: string;
  geminiVoiceId?: string; // 'voice_...' returned by Gemini /v1beta/voices
  createdAt: string;
  replicated: boolean;
  statusNote?: string;
}

export const GEMINI_PRESET_VOICES: GeminiPresetVoice[] = [
  { id: 'Kore', label: 'Kore (Natural Female)', description: 'Warm, fluent, conversational' },
  { id: 'Aoede', label: 'Aoede (Expressive Female)', description: 'Clear, expressive & friendly' },
  { id: 'Leda', label: 'Leda (Calm Female)', description: 'Soft, composed & articulate' },
  { id: 'Zephyr', label: 'Zephyr (Bright Female)', description: 'Upbeat & energetic' },
  { id: 'Puck', label: 'Puck (Conversational Male)', description: 'Natural, lively & friendly' },
  { id: 'Charon', label: 'Charon (Deep Male)', description: 'Calm, confident & steady' },
  { id: 'Fenrir', label: 'Fenrir (Warm Male)', description: 'Rich & engaging' }
];

export const VOICE_PREVIEW_TEXT = 'Hi! I am FinTrack AI, ready to help.';

const getSelectedVoiceKey = (email?: string) => `fintrack_ai_selected_voice_${getActiveUserEmail(email)}`;
const getCustomVoicesKey = (email?: string) => `fintrack_ai_custom_voices_${getActiveUserEmail(email)}`;

let activeAudio: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
const ttsBlobCache = new Map<string, Blob>();
const inFlightTts = new Map<string, Promise<Blob | null>>();

async function fetchTtsBlob(clean: string, chosenVoice: string): Promise<Blob | null> {
  const cacheKey = `${chosenVoice}|${clean}`;
  const cached = ttsBlobCache.get(cacheKey);
  if (cached) return cached;

  const existing = inFlightTts.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<Blob | null> => {
    try {
      const res = await api.post('/ai/tts', {
        text: clean,
        voice: chosenVoice,
        style: 'warm, fluent, natural human conversational'
      }, { timeout: 15000 });

      const audioB64: string | undefined = res.data?.data?.audioBase64;
      const mimeType: string = res.data?.data?.mimeType || 'audio/wav';
      if (!audioB64) return null;

      let bytes = base64ToUint8Array(audioB64);
      let playMime = mimeType;
      if (mimeType.toLowerCase().includes('l16') || mimeType.toLowerCase().includes('pcm')) {
        bytes = wrapPcm16ToWav(bytes, 24000, 1);
        playMime = 'audio/wav';
      }
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: playMime });
      if (clean.length <= 140) {
        if (ttsBlobCache.size >= 40) {
          const oldestKey = ttsBlobCache.keys().next().value;
          if (oldestKey) ttsBlobCache.delete(oldestKey);
        }
        ttsBlobCache.set(cacheKey, blob);
      }
      return blob;
    } catch {
      return null;
    } finally {
      inFlightTts.delete(cacheKey);
    }
  })();

  inFlightTts.set(cacheKey, promise);
  return promise;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function wrapPcm16ToWav(pcmBytes: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const dataLen = pcmBytes.byteLength;
  const buffer = new ArrayBuffer(44 + dataLen);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataLen, true);
  new Uint8Array(buffer, 44).set(pcmBytes);
  return new Uint8Array(buffer);
}

/**
 * Converts a recorded browser audio Blob (webm/ogg/mp4) into 24kHz mono 16-bit WAV base64
 * matching Gemini Voice Replication's recommended format.
 */
export async function blobTo24kMonoWavBase64(blob: Blob): Promise<string> {
  const arrayBuf = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    const targetRate = 24000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const channelData = rendered.getChannelData(0);
    const pcmBytes = new Uint8Array(channelData.length * 2);
    const pcmView = new DataView(pcmBytes.buffer);
    for (let i = 0; i < channelData.length; i++) {
      const s = Math.max(-1, Math.min(1, channelData[i]));
      pcmView.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    const wavBytes = wrapPcm16ToWav(pcmBytes, targetRate, 1);
    return uint8ArrayToBase64(wavBytes);
  } finally {
    try { await ctx.close(); } catch {}
  }
}

export const aiVoiceService = {
  getSelectedVoice(email?: string): string {
    try {
      return localStorage.getItem(getSelectedVoiceKey(email)) || 'Kore';
    } catch {
      return 'Kore';
    }
  },

  setSelectedVoice(voiceId: string, email?: string): void {
    try {
      localStorage.setItem(getSelectedVoiceKey(email), voiceId);
      window.dispatchEvent(new CustomEvent('fintrack-ai-voice-changed', { detail: voiceId }));
    } catch {}
  },

  getCustomVoices(email?: string): CustomSavedVoice[] {
    try {
      const raw = localStorage.getItem(getCustomVoicesKey(email));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  },

  saveCustomVoices(voices: CustomSavedVoice[], email?: string): void {
    try {
      localStorage.setItem(getCustomVoicesKey(email), JSON.stringify(voices));
      window.dispatchEvent(new CustomEvent('fintrack-ai-voice-changed'));
    } catch {}
  },

  async createAndSaveCustomVoice(
    displayName: string,
    sourceBlob: Blob,
    consentBlob: Blob,
    email?: string
  ): Promise<CustomSavedVoice> {
    const [sourceAudioBase64, consentAudioBase64] = await Promise.all([
      blobTo24kMonoWavBase64(sourceBlob),
      blobTo24kMonoWavBase64(consentBlob)
    ]);

    const res = await api.post('/ai/voices/replicated', {
      displayName,
      sourceAudioBase64,
      consentAudioBase64
    }, { timeout: 40000 });

    const geminiVoiceId = res.data?.data?.voiceId;
    if (!geminiVoiceId) {
      throw new Error(res.data?.message || 'Could not create replicated voice.');
    }

    const entry: CustomSavedVoice = {
      id: `cv-${Date.now()}`,
      displayName: displayName.trim() || 'My Voice',
      geminiVoiceId,
      createdAt: new Date().toISOString(),
      replicated: true
    };
    const next = [entry, ...this.getCustomVoices(email)];
    this.saveCustomVoices(next, email);
    this.setSelectedVoice(geminiVoiceId, email);
    return entry;
  },

  async deleteCustomVoice(id: string, email?: string): Promise<void> {
    const current = this.getCustomVoices(email);
    const target = current.find(v => v.id === id);
    const next = current.filter(v => v.id !== id);
    this.saveCustomVoices(next, email);
    if (target?.geminiVoiceId && this.getSelectedVoice(email) === target.geminiVoiceId) {
      this.setSelectedVoice('Kore', email);
    }
    if (target?.geminiVoiceId) {
      api.delete(`/ai/voices/${encodeURIComponent(target.geminiVoiceId)}`).catch(() => {});
    }
  },

  stopSpeaking(): void {
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch {}
      activeAudio = null;
    }
    if (activeAudioUrl) {
      try { URL.revokeObjectURL(activeAudioUrl); } catch {}
      activeAudioUrl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  },

  preloadPreview(voiceId: string, text: string = VOICE_PREVIEW_TEXT): void {
    const clean = text.trim();
    if (!clean || !voiceId) return;
    void fetchTtsBlob(clean, voiceId);
  },

  async speak(
    text: string,
    options?: {
      voice?: string;
      email?: string;
      onStart?: () => void;
      onEnd?: () => void;
    }
  ): Promise<void> {
    this.stopSpeaking();
    const clean = text
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
      .replace(/[*_`#]/g, '')
      .trim();
    if (!clean) {
      options?.onEnd?.();
      return;
    }

    const chosenVoice = options?.voice || this.getSelectedVoice(options?.email);

    try {
      const blob = await fetchTtsBlob(clean, chosenVoice);
      if (blob) {
        const url = URL.createObjectURL(blob);
        activeAudioUrl = url;
        const audio = new Audio(url);
        activeAudio = audio;
        audio.onplay = () => options?.onStart?.();
        audio.onended = () => {
          this.stopSpeaking();
          options?.onEnd?.();
        };
        audio.onerror = () => {
          this.stopSpeaking();
          options?.onEnd?.();
        };
        options?.onStart?.();
        await audio.play();
        return;
      }
    } catch {
      // Fallback to browser SpeechSynthesis if Gemini TTS is unavailable
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const hasTamil = /[\u0B80-\u0BFF]/.test(clean);
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = hasTamil ? 'ta-IN' : 'en-IN';
        utter.rate = hasTamil ? 1.2 : 1.05;
        const voices = window.speechSynthesis.getVoices();
        const langPrefix = utter.lang.slice(0, 2).toLowerCase();
        const matching = voices.filter(v => v.lang.toLowerCase().startsWith(langPrefix));
        const best = matching.find(v => /google|natural|neural|online/i.test(v.name)) || matching[0];
        if (best) utter.voice = best;
        utter.onstart = () => options?.onStart?.();
        utter.onend = () => options?.onEnd?.();
        utter.onerror = () => options?.onEnd?.();
        window.speechSynthesis.speak(utter);
        return;
      } catch {}
    }

    options?.onEnd?.();
  }
};
