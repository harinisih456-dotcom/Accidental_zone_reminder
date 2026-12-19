/**
 * Reliable Voice Alert & Audio Chime Engine
 *
 * Addresses Chromium/Windows Web Speech API pitfalls:
 * 1. Persistent AudioContext unlocked on user gesture so chimes play during async GPS callbacks.
 * 2. Safe cancel() -> 80ms delay -> resume() -> speak() sequence (avoids silent drop bug).
 * 3. Selects an actually installed English voice (en-IN -> en-GB -> en-US -> default).
 * 4. Keeps a strong reference to activeUtterance so GC cannot terminate speech mid-sentence.
 */

const STORAGE_KEY = "azr_voice_muted";

let sharedAudioCtx: AudioContext | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let speakTimer: number | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];

export function loadMutedPreference(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveMutedPreference(muted: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, muted ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

export function isSpeechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function loadVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSupported()) return [];
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) {
    cachedVoices = voices;
  }
  return cachedVoices;
}

// Preload voices asynchronously (Chromium fires voiceschanged after first call)
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  loadVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
}

function pickBestEnglishVoice(): SpeechSynthesisVoice | null {
  const voices = loadVoices();
  if (voices.length === 0) return null;
  const preferredLangs = ["en-in", "en-gb", "en-us"];
  for (const target of preferredLangs) {
    const match = voices.find((v) => v.lang.toLowerCase() === target);
    if (match) return match;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith("en")) || voices[0] || null;
}

/**
 * Call inside a user click handler (Start Live, Voice ON, Test Voice, Simulate Drive)
 * to unlock both Web Audio API and Web Speech API on strict autoplay browsers.
 */
export function unlockAudio(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === "suspended") {
        sharedAudioCtx.resume().catch(() => {});
      }
    }
  } catch {
    // ignore
  }

  if (isSpeechSupported()) {
    try {
      window.speechSynthesis.resume();
      loadVoices();
    } catch {
      // ignore
    }
  }
}

export function stopSpeaking(): void {
  if (speakTimer !== null) {
    window.clearTimeout(speakTimer);
    speakTimer = null;
  }
  activeUtterance = null;
  if (isSpeechSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function playAlertTone(level: "CAUTION" | "WARNING" | "TEST"): boolean {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return false;

    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioCtx();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const playBeep = (freq: number, start: number, duration: number, gainVal: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    };

    if (level === "WARNING") {
      playBeep(880, 0, 0.14, 0.22);
      playBeep(880, 0.18, 0.14, 0.22);
      playBeep(1046, 0.36, 0.24, 0.25);
    } else if (level === "CAUTION") {
      playBeep(660, 0, 0.16, 0.16);
      playBeep(784, 0.2, 0.16, 0.16);
    } else {
      playBeep(587, 0, 0.12, 0.15);
      playBeep(880, 0.15, 0.2, 0.15);
    }
    return true;
  } catch {
    return false;
  }
}

export interface SpeakResult {
  chimePlayed: boolean;
  speechQueued: boolean;
  reason?: string;
}

export function speakAlert(
  message: string,
  options: {
    muted: boolean;
    level?: "CAUTION" | "WARNING" | "TEST";
    rate?: number;
    interrupt?: boolean;
    onStatus?: (status: string) => void;
  }
): SpeakResult {
  if (options.muted) {
    return { chimePlayed: false, speechQueued: false, reason: "muted" };
  }

  const level = options.level ?? "CAUTION";
  const chimePlayed = playAlertTone(level);

  if (!isSpeechSupported()) {
    options.onStatus?.("Speech synthesis not supported in this browser (audio chime played).");
    return { chimePlayed, speechQueued: false, reason: "unsupported" };
  }

  const startSpeech = () => {
    try {
      const synth = window.speechSynthesis;
      synth.resume();

      const utterance = new SpeechSynthesisUtterance(message);
      const voice = pickBestEnglishVoice();
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      }
      utterance.rate = options.rate ?? (level === "WARNING" ? 0.98 : 0.94);
      utterance.pitch = level === "WARNING" ? 1.04 : 1.0;
      utterance.volume = 1.0;

      utterance.onstart = () => {
        options.onStatus?.(voice ? `Speaking (${voice.name})...` : "Speaking alert...");
      };
      utterance.onend = () => {
        if (activeUtterance === utterance) activeUtterance = null;
        options.onStatus?.("Voice alert ready.");
      };
      utterance.onerror = (event) => {
        if (activeUtterance === utterance) activeUtterance = null;
        if (event.error !== "interrupted" && event.error !== "canceled") {
          options.onStatus?.(`Speech error (${event.error}) — audio chime played.`);
        }
      };

      activeUtterance = utterance;
      synth.speak(utterance);
    } catch {
      options.onStatus?.("Unable to start browser speech (audio chime played).");
    }
  };

  if (speakTimer !== null) {
    window.clearTimeout(speakTimer);
    speakTimer = null;
  }

  const synth = window.speechSynthesis;
  const shouldCancel = options.interrupt !== false && (synth.speaking || synth.pending);

  if (shouldCancel) {
    try {
      synth.cancel();
    } catch {
      // ignore
    }
    // 80ms delay avoids the Chromium bug where speak() right after cancel() is dropped silently
    speakTimer = window.setTimeout(() => {
      speakTimer = null;
      startSpeech();
    }, 80);
  } else {
    startSpeech();
  }

  return { chimePlayed, speechQueued: true };
}

export function testVoiceAlert(
  muted: boolean,
  onStatus?: (status: string) => void
): SpeakResult {
  if (muted) {
    onStatus?.("Unmute voice alerts first to run the test.");
    return { chimePlayed: false, speechQueued: false, reason: "muted" };
  }
  unlockAudio();
  return speakAlert(
    "Voice alerts are working. You will hear a warning when approaching an accident-prone region in Andhra Pradesh.",
    { muted: false, level: "TEST", rate: 0.96, interrupt: true, onStatus }
  );
}
