import React, { useState, useEffect, useRef } from "react";
import { AudioVisualizer } from "./AudioVisualizer";
import { Confetti } from "./Confetti";
import {
  playSuccessSound,
  playFailureSound,
  getSharedAudioContext,
} from "../utils/audioSynth";
import { askExternalAi } from "../utils/aiLauncher";
import { DialoguePreviewView } from "./DialoguePreviewView";
import backChevronSvg from "../assets/figma/back-chevron.svg";

// Helper to prepend standard WAV header to raw 16-bit mono 24kHz PCM data from Gemini
const createWavHeader = (
  pcmLength,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16,
) => {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);

  const writeString = (v, offset, string) => {
    for (let i = 0; i < string.length; i++) {
      v.setUint8(offset + i, string.charCodeAt(i));
    }
  };

  /* RIFF identifier */
  writeString(view, 0, "RIFF");
  /* file length */
  view.setUint32(4, 36 + pcmLength, true);
  /* RIFF type */
  writeString(view, 8, "WAVE");
  /* format chunk identifier */
  writeString(view, 12, "fmt ");
  /* format chunk length */
  view.setUint32(16, 16, true);
  /* sample format (raw PCM) */
  view.setUint16(20, 1, true);
  /* channel count */
  view.setUint16(22, numChannels, true);
  /* sample rate */
  view.setUint32(24, sampleRate, true);
  /* byte rate */
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  /* block align */
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  /* bits per sample */
  view.setUint16(34, bitsPerSample, true);
  /* data chunk identifier */
  writeString(view, 36, "data");
  /* data chunk length */
  view.setUint32(40, pcmLength, true);

  return new Uint8Array(header);
};

// Simple IndexedDB Helper for persistent caching of audio Blobs
const openAudioDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("DailyEnglishAudioDB", 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains("audio_cache")) {
        db.createObjectStore("audio_cache");
      }
    };
    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error);
  });
};

const getCachedAudio = async (key) => {
  try {
    const db = await openAudioDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("audio_cache", "readonly");
      const store = transaction.objectStore("audio_cache");
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.warn("IndexedDB read error", e);
    return null;
  }
};

const saveCachedAudio = async (key, blob) => {
  try {
    const db = await openAudioDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("audio_cache", "readwrite");
      const store = transaction.objectStore("audio_cache");
      const request = store.put(blob, key);
      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.warn("IndexedDB write error", e);
  }
};

// Module-level global caches to prevent duplicate requests from React's StrictMode double-mounting
const globalTtsAudioCache = {};
const globalTtsAudioFetching = {};

const clearGlobalTtsCache = () => {
  Object.values(globalTtsAudioCache).forEach((url) => URL.revokeObjectURL(url));
  for (const key in globalTtsAudioCache) delete globalTtsAudioCache[key];
  for (const key in globalTtsAudioFetching) delete globalTtsAudioFetching[key];
};

const checkTtsSuspension = () => {
  try {
    const suspendedUntil = sessionStorage.getItem(
      "daily_english_tts_suspended_until",
    );
    if (suspendedUntil) {
      const parsed = parseInt(suspendedUntil, 10);
      if (Date.now() < parsed) {
        return parsed;
      }
    }
  } catch (e) {}
  return 0;
};

const setTtsSuspension = (durationMs = 60000) => {
  try {
    const expiresAt = Date.now() + durationMs;
    sessionStorage.setItem(
      "daily_english_tts_suspended_until",
      String(expiresAt),
    );
    return expiresAt;
  } catch (e) {}
  return Date.now() + durationMs;
};

export function DayPractice({
  dayData,
  progress,
  onMarkSentenceCorrect,
  onBack,
  mode,
  onSwitchToSpeak,
  onSwitchToBlocks,
  onSaveMedal,
  passingThreshold = 70,
  onDayCompleted,
  onStepComplete,
  preferredAi,
  geminiApiKey,
  isFirstCompleted,
}) {
  const dialogue = dayData.dialogue;
  const dayProgress = progress[dayData.day] || {};

  const handleRequestAiExplanation = (sentenceEn, sentenceKo) => {
    askExternalAi(sentenceEn, sentenceKo, preferredAi);
  };

  // Find the first uncompleted sentence index
  const getInitialTurnIndex = () => {
    // If training was already completed once before, re-entering starts at sentence 0 for smooth retraining
    if (isFirstCompleted) {
      return 0;
    }
    for (let i = 0; i < dialogue.length; i++) {
      if (dayProgress[dialogue[i].id] !== true) {
        return i;
      }
    }
    return dialogue.length; // All completed
  };

  const [activeTurnIndex, setActiveTurnIndex] = useState(() => {
    return mode === "test" ? 0 : getInitialTurnIndex();
  });
  const [revealedHints, setRevealedHints] = useState({}); // { index: boolean }
  const [isRecording, setIsRecording] = useState(false);
  const [stream, setStream] = useState(null);
  const [result, setResult] = useState(null); // { success: boolean, transcript: string }
  const [isTyping, setIsTyping] = useState(false); // Typing indicator state
  const [isTtsPlaying, setIsTtsPlaying] = useState(false);
  const ttsRippleTimerRef = useRef(null);

  // Test Mode States
  const [hearts, setHearts] = useState(3);
  const [testStatus, setTestStatus] = useState("playing"); // "playing" | "passed" | "failed"
  const [ttsLoadStatus, setTtsLoadStatus] = useState({
    loaded: 0,
    total: dialogue.length,
    finished: false,
  });
  const [isRateLimited, setIsRateLimited] = useState(false);
  const ttsSuspendedRef = useRef(false); // Ref for immediate sync checks inside loops

  const recognitionInstanceRef = useRef(null);
  const streamRef = useRef(null);
  const ttsAudioRef = useRef(null);
  // Caching refs moved to module-level globals to prevent StrictMode double-fetch issues

  const activeSentence =
    activeTurnIndex < dialogue.length ? dialogue[activeTurnIndex] : null;
  const isCompleted = activeTurnIndex === dialogue.length;

  // Clear TTS audio cache only when dayData (date) changes, to preserve cache across mode switches (preview <-> speak)
  useEffect(() => {
    clearGlobalTtsCache();
    const suspendedUntil = checkTtsSuspension();
    if (suspendedUntil > 0) {
      setIsRateLimited(true);
      ttsSuspendedRef.current = true;
      const remaining = suspendedUntil - Date.now();
      setTimeout(() => {
        setIsRateLimited(false);
        ttsSuspendedRef.current = false;
      }, remaining);
    } else {
      setIsRateLimited(false);
      ttsSuspendedRef.current = false;
    }
    setTtsLoadStatus({ loaded: 0, total: dialogue.length, finished: false });
  }, [dayData]);

  const completedTriggeredRef = useRef(false);
  const hasCompletedViaPracticeRef = useRef(false);

  // Update active turn index and UI states if dayData changes or mode changes
  useEffect(() => {
    const initialIndex = mode === "test" ? 0 : getInitialTurnIndex();
    completedTriggeredRef.current = initialIndex === dialogue.length;

    if (mode === "test") {
      setActiveTurnIndex(0);
      setHearts(3);
      setTestStatus("playing");
    } else {
      setActiveTurnIndex(initialIndex);
    }
    setResult(null);
    setRevealedHints({});
    setIsTyping(false);
  }, [dayData, mode]);

  // Trigger typing indicator on B's turn change
  useEffect(() => {
    if (activeTurnIndex > 0 && activeTurnIndex < dialogue.length) {
      const currentSentence = dialogue[activeTurnIndex];
      // Only simulate typing if it's Speaker B (reply)
      if (currentSentence && currentSentence.speaker === "B") {
        setIsTyping(true);
        const timer = setTimeout(() => {
          setIsTyping(false);
        }, 750); // 0.75 seconds typing simulation
        return () => clearTimeout(timer);
      }
    }
  }, [activeTurnIndex]);

  // Trigger day completion callback (streak) when completed in Practice mode via actual user progress
  useEffect(() => {
    if (
      isCompleted &&
      mode !== "test" &&
      !completedTriggeredRef.current &&
      hasCompletedViaPracticeRef.current
    ) {
      completedTriggeredRef.current = true;
      onStepComplete?.("speak");
      if (onDayCompleted) {
        onDayCompleted(dayData.day, dayData.title);
      }
    }
  }, [isCompleted, mode, dayData.day, dayData.title, onDayCompleted, onStepComplete]);

  // Clean up recording and TTS on unmount
  useEffect(() => {
    return () => {
      stopRecordingSession();
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
      if (ttsRippleTimerRef.current) {
        clearTimeout(ttsRippleTimerRef.current);
      }
    };
  }, []);

  // Unified audio prefetch helper (downloads and persists to IndexedDB)
  const prefetchTTSAsync = async (cleanText) => {
    if (ttsSuspendedRef.current) {
      throw new Error("429");
    }
    if (
      !cleanText ||
      !geminiApiKey ||
      globalTtsAudioCache[cleanText] ||
      globalTtsAudioFetching[cleanText]
    ) {
      return (
        globalTtsAudioCache[cleanText] || globalTtsAudioFetching[cleanText]
      );
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${geminiApiKey}`;
    const payload = {
      contents: [
        {
          parts: [
            {
              text: cleanText,
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: "Aoede",
            },
          },
        },
      },
    };

    const fetchPromise = fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    })
      .then(async (res) => {
        if (!res.ok) {
          if (res.status === 429) {
            ttsSuspendedRef.current = true;
            setIsRateLimited(true);
            const expiresAt = setTtsSuspension(60000);
            // Auto-resume after remaining cooldown
            setTimeout(() => {
              if (Date.now() >= expiresAt) {
                ttsSuspendedRef.current = false;
                setIsRateLimited(false);
              }
            }, 60000);
            throw new Error("429");
          }
          try {
            const errJson = await res.json();
            console.error("Gemini API Error Response:", errJson);
          } catch (e) {}
          throw new Error(`Gemini API error: ${res.status}`);
        }
        return res.json();
      })
      .then(async (data) => {
        const candidate = data.candidates?.[0];
        const partWithAudio = candidate?.content?.parts?.find(
          (p) => p.inlineData,
        );
        if (!partWithAudio || !partWithAudio.inlineData?.data) {
          throw new Error("No audio data returned");
        }
        const base64Data = partWithAudio.inlineData.data;
        const binaryString = atob(base64Data);
        const pcmBytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          pcmBytes[i] = binaryString.charCodeAt(i);
        }
        const wavHeader = createWavHeader(pcmBytes.length, 24000, 1, 16);
        const wavBytes = new Uint8Array(wavHeader.length + pcmBytes.length);
        wavBytes.set(wavHeader, 0);
        wavBytes.set(pcmBytes, wavHeader.length);

        const blob = new Blob([wavBytes], { type: "audio/wav" });

        // Persist to IndexedDB
        await saveCachedAudio(cleanText, blob);

        const audioUrl = URL.createObjectURL(blob);
        globalTtsAudioCache[cleanText] = audioUrl;
        console.log(`Prefetched & Cached in IndexedDB: "${cleanText}"`);

        delete globalTtsAudioFetching[cleanText];
        return audioUrl;
      })
      .catch((err) => {
        console.warn(`Prefetch failed for: "${cleanText}"`, err);
        delete globalTtsAudioFetching[cleanText];
        throw err;
      });

    globalTtsAudioFetching[cleanText] = fetchPromise;
    return fetchPromise;
  };

  // Background loader: Loads IndexedDB audio and sequentially prefetches missing sentences
  useEffect(() => {
    if (!geminiApiKey || !dialogue) return;

    let isCancelled = false;
    const total = dialogue.length;

    const loadAndPrefetchAll = async () => {
      // If already suspended due to 429 rate limits, do not invoke API queries to prevent extending rate-limit window
      if (ttsSuspendedRef.current) {
        setIsRateLimited(true);
        setTtsLoadStatus((prev) => ({ ...prev, finished: true }));
        return;
      }

      let loadedCount = 0;

      // 1. Scan and load existing audio from IndexedDB to memory (instant)
      for (const item of dialogue) {
        if (isCancelled) return;
        const cleanText = item.en.replace(/\*/g, "").trim();
        if (!globalTtsAudioCache[cleanText]) {
          const cachedBlob = await getCachedAudio(cleanText);
          if (cachedBlob && !isCancelled) {
            globalTtsAudioCache[cleanText] = URL.createObjectURL(cachedBlob);
            console.log(`Loaded from IndexedDB Cache: "${cleanText}"`);
          }
        }
        if (globalTtsAudioCache[cleanText]) {
          loadedCount++;
          if (!isCancelled) {
            setTtsLoadStatus({
              loaded: loadedCount,
              total,
              finished: loadedCount === total,
            });
          }
        }
      }

      // If already fully loaded from cache, we're done!
      if (loadedCount === total) {
        if (!isCancelled) {
          setTtsLoadStatus({ loaded: total, total, finished: true });
        }
        return;
      }

      // 2. Prefetch any missing sentences sequentially with a 4.0s delay to avoid rate limits
      for (const item of dialogue) {
        if (isCancelled) return;
        if (ttsSuspendedRef.current) {
          if (!isCancelled) {
            setTtsLoadStatus({ loaded: total, total, finished: true });
          }
          break;
        }
        const cleanText = item.en.replace(/\*/g, "").trim();
        if (
          !globalTtsAudioCache[cleanText] &&
          !globalTtsAudioFetching[cleanText]
        ) {
          try {
            await prefetchTTSAsync(cleanText);
            loadedCount++;
            if (!isCancelled) {
              setTtsLoadStatus({
                loaded: loadedCount,
                total,
                finished: loadedCount === total,
              });
            }
            // Space calls by 5.5s to safely respect the 15 RPM free tier & burst limits
            await new Promise((resolve) => setTimeout(resolve, 5500));
          } catch (e) {
            if (e.message.includes("429")) {
              console.warn("Rate limit hit, stopping prefetch loop.");
              if (!isCancelled) {
                setTtsLoadStatus({ loaded: total, total, finished: true });
              }
              break; // Halt background loop completely
            }
            console.warn(`Sequential prefetch failed for "${cleanText}"`, e);
            loadedCount++;
            if (!isCancelled) {
              setTtsLoadStatus({
                loaded: loadedCount,
                total,
                finished: loadedCount === total,
              });
            }
          }
        }
      }
    };

    // Initialize state & Reset rate limit status when dialogue or API key changes
    const suspendedUntil = checkTtsSuspension();
    if (suspendedUntil > 0) {
      setTtsLoadStatus({ loaded: total, total, finished: true });
      setIsRateLimited(true);
      ttsSuspendedRef.current = true;
      const remaining = suspendedUntil - Date.now();
      setTimeout(() => {
        setIsRateLimited(false);
        ttsSuspendedRef.current = false;
      }, remaining);
      return;
    }

    setTtsLoadStatus({ loaded: 0, total, finished: false });
    setIsRateLimited(false);
    ttsSuspendedRef.current = false;

    loadAndPrefetchAll();

    return () => {
      isCancelled = true;
    };
  }, [dialogue, geminiApiKey]);

  const handleSpeakTTS = async (text, e) => {
    if (e) e.stopPropagation();

    // Stop any currently playing TTS audio
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
    }

    // Stop any ongoing native speech synthesis
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    const cleanText = text.replace(/\*/g, "").trim();
    if (!cleanText) return;

    // Fallback SpeechSynthesis voice playback
    const playFallback = () => {
      if ("speechSynthesis" in window) {
        const actualUtterance = new SpeechSynthesisUtterance(cleanText);
        actualUtterance.lang = "en-US";
        const voices = window.speechSynthesis.getVoices();

        const usVoice =
          voices.find((v) => v.lang === "en-US" && v.name.includes("Google")) ||
          voices.find(
            (v) =>
              v.name.includes("Online") &&
              (v.lang === "en-US" || v.lang.startsWith("en")),
          ) ||
          voices.find((v) => v.lang === "en-US") ||
          voices.find((v) => v.lang.startsWith("en"));

        if (usVoice) {
          actualUtterance.voice = usVoice;
        }
        window.speechSynthesis.speak(actualUtterance);
      } else {
        alert("이 브라우저는 음성 합성(TTS)을 지원하지 않습니다.");
      }
    };

    const playAudioUrl = (audioUrl) => {
      const audio = new Audio(audioUrl);
      ttsAudioRef.current = audio;
      audio.play().catch((err) => {
        if (err.name === "AbortError") {
          console.log(
            "Audio playback interrupted by a new play request (normal).",
          );
          return;
        }
        console.warn("Audio play failed, falling back.", err);
        playFallback();
      });
    };

    // 1. Play from in-memory cache if available (Prioritized first, ignores rate limits as it's local)
    if (globalTtsAudioCache[cleanText]) {
      console.log(`Playing from memory cache for: "${cleanText}"`);
      playAudioUrl(globalTtsAudioCache[cleanText]);
      return;
    }

    // 2. Check IndexedDB cache before making API calls or falling back
    try {
      const cachedBlob = await getCachedAudio(cleanText);
      if (cachedBlob) {
        const audioUrl = URL.createObjectURL(cachedBlob);
        globalTtsAudioCache[cleanText] = audioUrl;
        console.log(`Loaded and playing from IndexedDB Cache: "${cleanText}"`);
        playAudioUrl(audioUrl);
        return;
      }
    } catch (err) {
      console.warn("IndexedDB read failed in handleSpeakTTS", err);
    }

    // If rate limited or suspended, directly play fallback to save API requests
    if (isRateLimited || ttsSuspendedRef.current) {
      console.log(
        "TTS suspended due to rate limit, playing fallback directly.",
      );
      playFallback();
      return;
    }

    // 3. Wait for ongoing background fetch if available
    if (globalTtsAudioFetching[cleanText]) {
      console.log(`Waiting for ongoing fetch for: "${cleanText}"`);
      try {
        const audioUrl = await globalTtsAudioFetching[cleanText];
        playAudioUrl(audioUrl);
      } catch (err) {
        console.warn("Ongoing fetch failed, falling back.", err);
        playFallback();
      }
      return;
    }

    // 4. Fallback to on-demand fetch (or native SpeechSynthesis if key is missing)
    if (geminiApiKey) {
      console.log(`On-demand fetch for: "${cleanText}"`);
      try {
        const audioUrl = await prefetchTTSAsync(cleanText);
        playAudioUrl(audioUrl);
      } catch (err) {
        console.warn("On-demand fetch failed, falling back.", err);
        playFallback();
      }
    } else {
      playFallback();
    }
  };

  const toggleHint = (index) => {
    setRevealedHints((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const startRecordingSession = () => {
    setResult(null);
    setIsRecording(true);

    // Stop any playing TTS audio when recording starts
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    try {
      const ctx = getSharedAudioContext();
      if (ctx && ctx.state === "suspended") {
        ctx.resume();
      }
    } catch (e) {
      console.log("AudioContext resume error on user gesture:", e);
    }

    const SpeechRecognitionClass =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionClass) {
      alert(
        "이 브라우저는 음성 인식을 지원하지 않습니다. 크롬이나 사파리를 사용해 주세요.",
      );
      setIsRecording(false);
      return;
    }

    try {
      const rec = new SpeechRecognitionClass();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      recognitionInstanceRef.current = rec;

      rec.onstart = () => {
        console.log("Speech recognition started");
      };

      rec.onerror = (event) => {
        console.error("Speech recognition error", event.error);
        if (event.error !== "no-speech") {
          setIsRecording(false);
          stopMicStream();
        }
      };

      rec.onend = () => {
        console.log("Speech recognition ended");
        setIsRecording(false);
        stopMicStream();
      };

      rec.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        processSpeechResult(transcript);
      };

      rec.start();
    } catch (err) {
      console.error("Failed to start SpeechRecognition", err);
      setIsRecording(false);
      stopMicStream();
      return;
    }

    // Delay visualizer's getUserMedia request by 150ms to prevent iOS hardware mic lockup
    setTimeout(() => {
      if (!recognitionInstanceRef.current) return;
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((audioStream) => {
          streamRef.current = audioStream;
          setStream(audioStream);
        })
        .catch((err) => {
          console.error("Failed to get microphone stream for visualizer", err);
        });
    }, 150);
  };

  const stopRecordingSession = () => {
    if (recognitionInstanceRef.current) {
      try {
        recognitionInstanceRef.current.stop();
      } catch (e) {}
      recognitionInstanceRef.current = null;
    }
    setIsRecording(false);
    stopMicStream();
  };

  const stopMicStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setStream(null);
  };

  const normalizeText = (text) => {
    if (!text) return "";
    let clean = text
      .toLowerCase()
      .replace(/\*/g, "") // Remove asterisks
      .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "") // Strip punctuation
      .replace(/\s+/g, " ") // Clean double spaces
      .trim();

    const contractions = {
      "i'll": "i will",
      ill: "i will",
      "don't": "do not",
      dont: "do not",
      "isn't": "is not",
      isnt: "is not",
      "i'm": "i am",
      im: "i am",
      "you're": "you are",
      youre: "you are",
      "let's": "let us",
      lets: "let us",
      "we've": "we have",
      weve: "we have",
      "can't": "cannot",
      cant: "can not",
      "it's": "it is",
      its: "it is",
    };

    const words = clean.split(" ");
    const expanded = words.map((w) => contractions[w] || w);
    return expanded.join(" ");
  };

  // Word-level Levenshtein Distance similarity
  const getSimilarity = (s1, s2) => {
    if (!s1 || !s2) return 0;
    const words1 = s1.split(" ");
    const words2 = s2.split(" ");

    const track = Array(words2.length + 1)
      .fill(null)
      .map(() => Array(words1.length + 1).fill(null));
    for (let i = 0; i <= words1.length; i += 1) track[0][i] = i;
    for (let j = 0; j <= words2.length; j += 1) track[j][0] = j;

    for (let j = 1; j <= words2.length; j += 1) {
      for (let i = 1; i <= words1.length; i += 1) {
        const indicator = words1[i - 1] === words2[j - 1] ? 0 : 1;
        track[j][i] = Math.min(
          track[j - 1][i] + 1, // deletion
          track[j][i - 1] + 1, // insertion
          track[j - 1][i - 1] + indicator, // substitution
        );
      }
    }
    const distance = track[words2.length][words1.length];
    const maxLength = Math.max(words1.length, words2.length);
    return (maxLength - distance) / maxLength;
  };

  // Helper to render color-coded word highlights for speech diagnostics
  const renderWordHighlights = (correctSentence, spokenText) => {
    if (!spokenText)
      return (
        <div
          style={{
            fontSize: "14.5px",
            fontWeight: "500",
            color: "var(--text-muted)",
            opacity: 0.4,
            marginTop: "4px",
          }}
        >
          {correctSentence}
        </div>
      );

    const cleanSpokenWords = spokenText
      .toLowerCase()
      .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "")
      .trim()
      .split(/\s+/);

    const correctWords = correctSentence.split(/\s+/);

    return (
      <div
        className="word-highlights-container"
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "6px 4px",
          marginTop: "8px",
        }}
      >
        {correctWords.map((word, idx) => {
          const cleanWord = word
            .toLowerCase()
            .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "");

          const isMatched = cleanSpokenWords.includes(cleanWord);

          return (
            <span
              key={idx}
              className={`word-hl-item ${isMatched ? "correct" : "incorrect"}`}
              style={{
                fontSize: "14.5px",
                fontWeight: isMatched ? "800" : "500",
                color: isMatched ? "var(--accent-color)" : "var(--text-muted)",
                textDecoration: isMatched ? "underline" : "none",
                textDecorationColor: isMatched
                  ? "rgba(124, 58, 237, 0.4)"
                  : "transparent",
                opacity: isMatched ? 1 : 0.35,
                padding: "2px 4px",
                display: "inline-block",
                transition: "all 0.2s",
              }}
            >
              {word}
            </span>
          );
        })}
      </div>
    );
  };

  const processSpeechResult = (spokenText) => {
    const activeSentence = dialogue[activeTurnIndex];
    if (!activeSentence) return;

    const normalizedSpoken = normalizeText(spokenText);
    const normalizedCorrect = normalizeText(activeSentence.en);

    const similarity = getSimilarity(normalizedSpoken, normalizedCorrect);
    const thresholdVal = passingThreshold || 70;
    const isCorrect = similarity >= thresholdVal / 100;

    if (isCorrect) {
      playSuccessSound();
      onMarkSentenceCorrect(dayData.day, activeSentence.id, true);

      setResult({
        success: true,
        transcript: spokenText,
        score: Math.round(similarity * 100),
      });

      setTimeout(() => {
        if (mode === "test" && activeTurnIndex === dialogue.length - 1) {
          let medalType = "bronze";
          if (hearts === 3) medalType = "gold";
          else if (hearts === 2) medalType = "silver";

          if (onSaveMedal) {
            onSaveMedal(dayData.day, medalType);
          }
          onStepComplete?.("test");
          if (onDayCompleted && !completedTriggeredRef.current) {
            completedTriggeredRef.current = true;
            onDayCompleted(dayData.day, dayData.title);
          }
          setTestStatus("passed");
        } else {
          if (activeTurnIndex === dialogue.length - 1) {
            hasCompletedViaPracticeRef.current = true;
          }
          setActiveTurnIndex((prev) => prev + 1);
        }
        setResult(null);
      }, 1400);
    } else {
      playFailureSound();

      if (mode === "test") {
        setHearts((prev) => {
          const nextHearts = prev - 1;
          if (nextHearts === 0) {
            setTimeout(() => {
              setTestStatus("failed");
            }, 1400);
          }
          return nextHearts;
        });
      }

      setResult({
        success: false,
        transcript: spokenText,
        score: Math.round(similarity * 100),
      });
    }
  };

  const handleReset = () => {
    dialogue.forEach((item) => {
      onMarkSentenceCorrect(dayData.day, item.id, false);
    });
    setActiveTurnIndex(0);
    completedTriggeredRef.current = false;
    setResult(null);
    setRevealedHints({});
    setIsTyping(false);
  };

  if (mode === "test" && testStatus !== "playing") {
    const isPassed = testStatus === "passed";
    let score = 0;
    let medal = "";
    let medalText = "";

    if (isPassed) {
      if (hearts === 3) {
        score = 100;
        medal = "🥇";
        medalText = "금메달 (완벽해요!)";
      } else if (hearts === 2) {
        score = 85;
        medal = "🥈";
        medalText = "은메달 (훌륭해요!)";
      } else {
        score = 70;
        medal = "🥉";
        medalText = "동메달 (패스!)";
      }
    }

    return (
      <div className="practice-layout" style={{ overflowY: "auto" }}>
        <div
          className="duo-report-container"
          style={{
            padding: "30px 20px calc(var(--safe-bottom) + 50px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            width: "100%",
            boxSizing: "border-box",
          }}
        >
          <div className="duo-report-card">
            {isPassed ? (
              <>
                <div
                  className="duo-report-medal"
                  style={{ fontSize: "70px", textAlign: "center" }}
                >
                  {medal}
                </div>
                <h2
                  className="duo-report-title"
                  style={{
                    color: "var(--success-color)",
                    fontSize: "22px",
                    fontWeight: "850",
                    textAlign: "center",
                    marginTop: "10px",
                  }}
                >
                  스피킹 시험 합격!
                </h2>
                <p
                  style={{
                    textAlign: "center",
                    color: "var(--text-secondary)",
                    fontSize: "14px",
                    marginTop: "4px",
                  }}
                >
                  {medalText}
                </p>

                <div
                  className="duo-report-stats"
                  style={{
                    display: "flex",
                    gap: "12px",
                    justifyContent: "center",
                    margin: "20px 0",
                    width: "100%",
                  }}
                >
                  <div
                    className="duo-stat-card"
                    style={{
                      flex: 1,
                      padding: "14px 10px",
                      borderRadius: "18px",
                      border: "2px solid #E2E8F0",
                      borderBottom: "5px solid #CBD5E1",
                      textAlign: "center",
                      background: "#FFFFFF",
                    }}
                  >
                    <div
                      className="duo-stat-label"
                      style={{
                        fontSize: "10px",
                        color: "var(--text-muted)",
                        fontWeight: "750",
                      }}
                    >
                      최종 점수
                    </div>
                    <div
                      className="duo-stat-val"
                      style={{
                        fontSize: "22px",
                        fontWeight: "850",
                        color: "var(--success-color)",
                        marginTop: "4px",
                      }}
                    >
                      {score}점
                    </div>
                  </div>
                  <div
                    className="duo-stat-card"
                    style={{
                      flex: 1,
                      padding: "14px 10px",
                      borderRadius: "18px",
                      border: "2px solid #E2E8F0",
                      borderBottom: "5px solid #CBD5E1",
                      textAlign: "center",
                      background: "#FFFFFF",
                    }}
                  >
                    <div
                      className="duo-stat-label"
                      style={{
                        fontSize: "10px",
                        color: "var(--text-muted)",
                        fontWeight: "750",
                      }}
                    >
                      남은 하트
                    </div>
                    <div
                      className="duo-stat-val"
                      style={{
                        fontSize: "22px",
                        fontWeight: "850",
                        color: "#FF9500",
                        marginTop: "4px",
                      }}
                    >
                      {hearts} / 3
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div
                  className="duo-report-medal"
                  style={{ fontSize: "70px", textAlign: "center" }}
                >
                  😢
                </div>
                <h2
                  className="duo-report-title"
                  style={{
                    color: "#FF3B30",
                    fontSize: "22px",
                    fontWeight: "850",
                    textAlign: "center",
                    marginTop: "10px",
                  }}
                >
                  아쉽게도 탈락했습니다...
                </h2>
                <p
                  style={{
                    textAlign: "center",
                    color: "var(--text-secondary)",
                    fontSize: "14px",
                    marginTop: "4px",
                  }}
                >
                  하트 3개를 모두 잃었습니다. 조금만 더 연습해 볼까요?
                </p>
              </>
            )}

            <div
              className="duo-review-card"
              style={{
                background: "#F2F2F7",
                borderRadius: "20px",
                padding: "16px",
                marginTop: "12px",
                width: "100%",
                boxSizing: "border-box",
              }}
            >
              <h3
                style={{
                  fontSize: "14px",
                  fontWeight: "750",
                  marginBottom: "12px",
                  textAlign: "left",
                  width: "100%",
                }}
              >
                오늘의 대화 복습
              </h3>
              <div
                className="duo-review-list"
                style={{
                  maxHeight: "200px",
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  width: "100%",
                }}
              >
                {dialogue.map((item) => (
                  <div
                    key={item.id}
                    className="duo-review-item"
                    style={{
                      background: "#FFFFFF",
                      padding: "10px 12px",
                      borderRadius: "12px",
                      border: "1px solid rgba(0,0,0,0.04)",
                      width: "100%",
                      boxSizing: "border-box",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: "2px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "10px",
                        fontWeight: "750",
                        color: "var(--text-muted)",
                      }}
                    >
                      {item.speaker === "A" ? "Hun Sang" : "Han Bi"}
                    </span>
                    <div
                      style={{
                        fontSize: "13px",
                        fontWeight: "600",
                        color: "var(--text-secondary)",
                        textAlign: "left",
                      }}
                    >
                      {item.ko}
                    </div>
                    <div
                      style={{
                        fontSize: "13.5px",
                        fontWeight: "700",
                        color: "var(--accent-color)",
                        marginTop: "2px",
                        textAlign: "left",
                      }}
                    >
                      {item.en.replace(/\*/g, "")}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div
              className="duo-report-actions"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                marginTop: "20px",
                width: "100%",
              }}
            >
              <button
                className="duo-btn-primary"
                onClick={() => {
                  setHearts(3);
                  setActiveTurnIndex(0);
                  setTestStatus("playing");
                }}
              >
                {isPassed ? "다시 도전하기 🏆" : "재시험 치기 🔄"}
              </button>
              <button className="duo-btn-secondary" onClick={onBack}>
                Day 상세로 돌아가기
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Resolve cached or fetched TTS audio URL for Step 1 sequential preview
  const resolveSentenceAudioUrl = async (cleanText) => {
    if (!cleanText) return null;

    if (globalTtsAudioCache[cleanText]) {
      return globalTtsAudioCache[cleanText];
    }

    try {
      const cachedBlob = await getCachedAudio(cleanText);
      if (cachedBlob) {
        const audioUrl = URL.createObjectURL(cachedBlob);
        globalTtsAudioCache[cleanText] = audioUrl;
        return audioUrl;
      }
    } catch {
      // Ignore IndexedDB read error and continue
    }

    if (isRateLimited || ttsSuspendedRef.current) {
      return null;
    }

    if (globalTtsAudioFetching[cleanText]) {
      try {
        return await globalTtsAudioFetching[cleanText];
      } catch {
        return null;
      }
    }

    if (geminiApiKey) {
      try {
        return await prefetchTTSAsync(cleanText);
      } catch {
        return null;
      }
    }

    return null;
  };

  const stopDayPracticeAudio = () => {
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  };

  if (mode === "preview") {
    return (
      <DialoguePreviewView
        dayData={dayData}
        resolveAudioUrl={resolveSentenceAudioUrl}
        onSpeakSingle={handleSpeakTTS}
        onStopAudio={stopDayPracticeAudio}
        onBack={onBack}
        onStepComplete={() => onStepComplete?.("preview")}
        onSwitchToSpeak={onSwitchToSpeak}
      />
    );
  }

  if (mode === "speak") {
    const progressPct =
      dialogue.length > 0
        ? Math.round((activeTurnIndex / dialogue.length) * 100)
        : 0;
    const isActiveHintRevealed = Boolean(revealedHints[activeTurnIndex]);

    const handleStep2SpeakTTS = () => {
      if (!activeSentence) return;
      setIsTtsPlaying(true);
      if (ttsRippleTimerRef.current) {
        clearTimeout(ttsRippleTimerRef.current);
      }
      ttsRippleTimerRef.current = setTimeout(() => {
        setIsTtsPlaying(false);
      }, 2200);
      handleSpeakTTS(activeSentence.en);
    };

    return (
      <div className="step2-layout">
        {/* Background Aurora Blobs (Layer Blur: 90px) */}
        <div className="step2-aurora-top-left" aria-hidden="true" />
        <div className="step2-aurora-right" aria-hidden="true" />

        {/* Confetti Celebration Particle Effect */}
        <Confetti active={isCompleted} />

        {/* 1. Top Navigation Bar (Unified with Stage 1 & Detail Page) */}
        <div className="step2-top-wrap">
          <div className="detail-top-nav">
            <button
              type="button"
              className="detail-back-btn"
              onClick={onBack}
              aria-label="단계 목록으로 돌아가기"
            >
              <img src={backChevronSvg} alt="" width="24" height="24" />
              <span className="detail-top-title">2단계 · 실전 스피킹 훈련</span>
            </button>

            <span className="detail-progress-pill">2/5</span>
          </div>
        </div>

        {/* 2. Slim Progress Bar Row (No Close Button) */}
        {!isCompleted && (
          <section className="step2-progress-row" aria-label="문장 학습 진행률">
            <div className="step2-progress-track">
              <div
                className="step2-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="step2-progress-counter">
              {activeTurnIndex}/{dialogue.length}
            </span>
          </section>
        )}

        {/* AI Pronunciation Cache Loader status badge (Warm Theme) */}
        {geminiApiKey &&
          !isCompleted &&
          (isRateLimited ? (
            <div className="step2-tts-status rate-limited">
              <span>⚠️ 시스템 음성 대체 (호출 한도 초과)</span>
            </div>
          ) : (
            <div
              className={`step2-tts-status ${
                ttsLoadStatus.finished ? "ready" : "loading"
              }`}
            >
              {ttsLoadStatus.finished ? (
                <span>🎙️ AI 발음 준비 완료 ✓</span>
              ) : (
                <>
                  <span className="step2-tts-dot" />
                  <span>
                    🎙️ AI 발음 준비 중... ({ttsLoadStatus.loaded}/
                    {ttsLoadStatus.total})
                  </span>
                </>
              )}
            </div>
          ))}

        {/* 3. Center Hero Stage (Single Liquid Glass Card) */}
        {!isCompleted ? (
          <section className="step2-hero-stage">
            {dialogue.map((item, index) => {
              const isActive = index === activeTurnIndex;
              const isPassed = index < activeTurnIndex;

              let transformClass = "future";
              if (isActive) transformClass = "active";
              else if (isPassed) transformClass = "passed";

              const isRevealed = revealedHints[index] === true;
              const cleanEn = item.en.replace(/\*/g, "");

              return (
                <div
                  key={item.id}
                  className={`step2-liquid-card ${transformClass}`}
                >
                  {/* Top-Right [💬 AI 질문] Pill Chip */}
                  {isActive && !isTyping && (
                    <button
                      type="button"
                      className="step2-ai-chip"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRequestAiExplanation(item.en, item.ko);
                      }}
                    >
                      <span>💬</span>
                      <span>AI 질문</span>
                    </button>
                  )}

                  {/* Speaker Avatar */}
                  <div className="step2-avatar-wrap">
                    <div className={`step2-avatar-circle ${item.speaker}`}>
                      {item.speaker === "A" ? "HS" : "HB"}
                    </div>
                    <span className="step2-avatar-name">
                      {item.speaker === "A" ? "Hun Sang" : "Han Bi"}
                    </span>
                  </div>

                  {isActive && isTyping ? (
                    <div className="step2-card-typing">
                      <span className="step2-typing-label">
                        대답을 생각하는 중
                      </span>
                      <div className="step2-typing-dots">
                        <span />
                        <span />
                        <span />
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Single Korean Target Sentence Placement */}
                      <p className="step2-ko-sentence">&ldquo;{item.ko}&rdquo;</p>

                      {/* English Hint Slot (No backdrop-filter inside card) */}
                      <button
                        type="button"
                        className={`step2-hint-slot ${
                          isRevealed ? "is-revealed" : "is-hidden"
                        }`}
                        onClick={() => isActive && toggleHint(index)}
                      >
                        {isRevealed ? (
                          <span className="step2-hint-en">{cleanEn}</span>
                        ) : (
                          <span className="step2-hint-placeholder">
                            🔒 터치하여 영어 힌트 보기
                          </span>
                        )}
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </section>
        ) : (
          /* Step 2 Completion Screen */
          <section className="step2-completion">
            <div className="step2-complete-icon">🎉</div>
            <span className="step2-complete-badge">
              {dialogue.length}/{dialogue.length} 문장 완료!
            </span>
            <h2 className="step2-complete-title">
              2단계 · 실전 스피킹 훈련 완료
            </h2>
            <p className="step2-complete-desc">
              Day {dayData.day}의 {dialogue.length}문장을 모두 입으로 소리 내어
              연습했어요.
              <br />
              이제 3단계 단어 블록 조립으로 넘어가 볼까요?
            </p>

            <div className="step2-complete-actions">
              <button
                type="button"
                className="step2-complete-primary"
                onClick={onSwitchToBlocks || onBack}
              >
                {onSwitchToBlocks
                  ? "3단계 · 단어 블록 조립으로 이동 →"
                  : "Day 상세로 돌아가기"}
              </button>
              <button
                type="button"
                className="step2-complete-secondary"
                onClick={handleReset}
              >
                다시 한 번 처음부터 훈련하기
              </button>
            </div>
          </section>
        )}

        {/* 4. Bottom Control Dock (Slim & Clean, No Duplicate Korean Prompt) */}
        {!isCompleted && (
          <footer className="step2-bottom-dock">
            {/* Feedback / Vertical Bar Equalizer Slot */}
            <div className="step2-feedback-slot">
              {isTyping ? (
                <div className="step2-card-typing" style={{ padding: 0, flexDirection: "row", gap: "8px" }}>
                  <span className="step2-idle-prompt">
                    상대방이 대답할 말을 적는 중
                  </span>
                  <div className="step2-typing-dots">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              ) : isRecording ? (
                <AudioVisualizer
                  stream={stream}
                  isRecording={isRecording}
                  variant="bars"
                />
              ) : !result ? (
                <p className="step2-idle-prompt">
                  아래 마이크 버튼을 눌러 말해보세요
                </p>
              ) : result.success ? (
                <div className="step2-feedback-success">
                  <span>
                    {activeTurnIndex + 1 >= dialogue.length
                      ? "훌륭해요! 🎉 마지막 문장까지 완료!"
                      : "완벽해요! 🎉 다음 문장으로 이동합니다"}
                  </span>
                </div>
              ) : (
                <div className="step2-feedback-error">
                  <div className="step2-feedback-transcript">
                    인식 결과: &ldquo;
                    {result.transcript || "(아무 소리도 인식 안 됨)"}&rdquo;
                  </div>
                  <div className="step2-feedback-sub">발음 매칭 분석:</div>
                  {renderWordHighlights(
                    activeSentence?.en.replace(/\*/g, ""),
                    result.transcript,
                  )}
                  <button
                    type="button"
                    className="step2-feedback-ai-btn"
                    onClick={() =>
                      activeSentence &&
                      handleRequestAiExplanation(
                        activeSentence.en,
                        activeSentence.ko,
                      )
                    }
                  >
                    💬 AI에게 이 문장 질문하기
                  </button>
                </div>
              )}
            </div>

            {/* Bottom 3-Button Row */}
            {!isTyping && (
              <div className="step2-btn-row">
                {/* Left: 48px Circular Eye Icon Button (Hint Toggle) */}
                <button
                  type="button"
                  className={`step2-side-btn ${
                    isActiveHintRevealed ? "hint-active" : ""
                  }`}
                  onClick={() => toggleHint(activeTurnIndex)}
                  aria-label="영어 힌트 보기/숨기기"
                  title="영어 힌트 보기/숨기기"
                >
                  {isActiveHintRevealed ? (
                    <svg
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                      />
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                      />
                    </svg>
                  ) : (
                    <svg
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
                      />
                    </svg>
                  )}
                </button>

                {/* Center: Pill (999px) Main CTA Button */}
                <button
                  type="button"
                  className={`step2-cta-btn ${isRecording ? "recording" : ""}`}
                  onClick={
                    isRecording ? stopRecordingSession : startRecordingSession
                  }
                >
                  {isRecording ? (
                    <>
                      <svg
                        width="20"
                        height="20"
                        fill="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path d="M8 6a2 2 0 012 2v8a2 2 0 11-4 0V8a2 2 0 012-2zm8 0a2 2 0 012 2v8a2 2 0 11-4 0V8a2 2 0 012-2z" />
                      </svg>
                      <span>완료하기</span>
                    </>
                  ) : (
                    <>
                      <svg
                        width="20"
                        height="20"
                        fill="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path d="M12 14a3 3 0 003-3V5a3 3 0 10-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0H5a7 7 0 006 6.92V21h2v-3.08A7 7 0 0019 11h-2z" />
                      </svg>
                      <span>말하기</span>
                    </>
                  )}
                </button>

                {/* Right: 48px Circular Speaker Icon Button (TTS Audio) */}
                <button
                  type="button"
                  className={`step2-side-btn tts-btn ${
                    isTtsPlaying ? "tts-playing" : ""
                  }`}
                  onClick={handleStep2SpeakTTS}
                  aria-label="원어민 발음 듣기"
                  title="원어민 발음 듣기"
                >
                  <svg
                    width="20"
                    height="20"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path d="M13.5 4.06c0-1.336-1.616-2.005-2.56-1.06l-4.5 4.5H4.508c-1.141 0-2.318.664-2.66 1.905A9.76 9.76 0 001.5 12c0 .898.121 1.768.35 2.595.341 1.24 1.518 1.905 2.659 1.905h1.93l4.5 4.5c.945.945 2.561.276 2.561-1.06V4.06zM18.584 5.106a.75.75 0 011.06 0c3.808 3.807 3.808 9.98 0 13.788a.75.75 0 11-1.06-1.06 8.25 8.25 0 000-11.668.75.75 0 010-1.06z" />
                    <path d="M15.932 7.757a.75.75 0 011.061 0 6 6 0 010 8.486.75.75 0 01-1.06-1.061 4.5 4.5 0 000-6.364.75.75 0 010-1.06z" />
                  </svg>
                </button>
              </div>
            )}
          </footer>
        )}
      </div>
    );
  }

  return (
    <div className="practice-layout">
      {/* Confetti Celebration Particle Effect */}
      <Confetti active={isCompleted} />

      {/* Stepper Header (Duolingo Style) */}
      {!isCompleted && (
        <div className="duo-stepper-header">
          <button className="duo-close-btn" onClick={onBack} title="종료">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M19 6.41L17.59 5L12 10.59L6.41 5L5 6.41L10.59 12L5 17.59L6.41 19L12 13.41L17.59 19L19 17.59L13.41 12L19 6.41Z"
                fill="currentColor"
              />
            </svg>
          </button>

          <div className="duo-progress-container">
            <div
              className="duo-progress-fill"
              style={{ width: `${(activeTurnIndex / dialogue.length) * 100}%` }}
            />
          </div>

          <span className="duo-progress-text">
            {activeTurnIndex}/{dialogue.length}
          </span>

          {mode === "test" && (
            <div
              className="duo-hearts-display"
              style={{
                display: "flex",
                gap: "4px",
                marginLeft: "12px",
                alignItems: "center",
              }}
            >
              {Array(3)
                .fill(null)
                .map((_, i) => (
                  <span
                    key={i}
                    style={{
                      fontSize: "16px",
                      opacity: i < hearts ? 1 : 0.25,
                      transition: "opacity 0.2s",
                    }}
                  >
                    ❤️
                  </span>
                ))}
            </div>
          )}
        </div>
      )}

      {/* AI Pronunciation Cache Loader status badge */}
      {geminiApiKey &&
        !isCompleted &&
        (isRateLimited ? (
          <div
            className="ai-tts-status-badge rate-limited"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
              fontSize: "11px",
              fontWeight: "750",
              padding: "5px 12px",
              borderRadius: "20px",
              alignSelf: "center",
              marginTop: "8px",
              marginBottom: "-4px",
              background: "rgba(245, 158, 11, 0.08)",
              color: "var(--warning-color, #F59E0B)",
              border: "1px solid rgba(245, 158, 11, 0.15)",
              boxShadow: "0 2px 6px rgba(0,0,0,0.02)",
              zIndex: 10,
            }}
          >
            <span>⚠️ 시스템 음성 대체 (호출 한도 초과)</span>
          </div>
        ) : (
          <div
            className="ai-tts-status-badge"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
              fontSize: "11px",
              fontWeight: "750",
              padding: "5px 12px",
              borderRadius: "20px",
              alignSelf: "center",
              marginTop: "8px",
              marginBottom: "-4px",
              background: ttsLoadStatus.finished
                ? "rgba(16, 185, 129, 0.08)"
                : "rgba(124, 58, 237, 0.08)",
              color: ttsLoadStatus.finished
                ? "var(--success-color, #10B981)"
                : "var(--accent-color, #7C3AED)",
              border: ttsLoadStatus.finished
                ? "1px solid rgba(16, 185, 129, 0.15)"
                : "1px solid rgba(124, 58, 237, 0.15)",
              boxShadow: "0 2px 6px rgba(0,0,0,0.02)",
              animation: ttsLoadStatus.finished
                ? "none"
                : "ai-pulse 2s infinite ease-in-out",
              transition: "all 0.4s ease",
              zIndex: 10,
            }}
          >
            {ttsLoadStatus.finished ? (
              <>
                <span>🎙️ AI 발음 준비 완료</span>
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M9 16.17L4.83 12L3.41 13.41L9 19L21 7L19.59 5.59L9 16.17Z"
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                </svg>
              </>
            ) : (
              <>
                <span
                  className="spinner-dot"
                  style={{
                    display: "inline-block",
                    width: "6px",
                    height: "6px",
                    borderRadius: "50%",
                    background: "currentColor",
                    animation: "ping 1.5s infinite",
                  }}
                ></span>
                <span>
                  🎙️ AI 발음 준비 중... ({ttsLoadStatus.loaded}/
                  {ttsLoadStatus.total})
                </span>
              </>
            )}
          </div>
        ))}

      <style>{`
        @keyframes ai-pulse {
          0%, 100% { opacity: 0.8; transform: scale(0.98); }
          50% { opacity: 1; transform: scale(1); }
        }
        @keyframes ping {
          0% { transform: scale(1); opacity: 1; }
          75%, 100% { transform: scale(2.5); opacity: 0; }
        }
      `}</style>

      {/* Card Stage / Carousel View */}
      {!isCompleted ? (
        <div className="duo-card-stage">
          {dialogue.map((item, index) => {
            const isActive = index === activeTurnIndex;
            const isPassed = index < activeTurnIndex;

            let transformClass = "";
            if (isActive) transformClass = "active";
            else if (isPassed) transformClass = "passed";
            else transformClass = "future";

            const isRevealed = revealedHints[index] === true;

            return (
              <div
                key={item.id}
                className={`duo-dialogue-card ${transformClass} ${item.speaker}`}
              >
                <div className="hunsang-avatar-profile">
                  <div className={`hunsang-avatar-circle ${item.speaker}`}>
                    {item.speaker === "A" ? "HS" : "HB"}
                  </div>
                  <span className="hunsang-avatar-name">
                    {item.speaker === "A" ? "Hun Sang" : "Han Bi"}
                  </span>
                </div>

                {isActive && isTyping ? (
                  /* B Typing Indicator inside B's Card */
                  <div className="duo-card-typing">
                    <span className="duo-typing-label">대답을 생각하는 중</span>
                    <div className="typing-indicator">
                      <span></span>
                      <span></span>
                      <span></span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="duo-ko-text">"{item.ko}"</div>

                    {/* English Hint / Target reveal */}
                    {mode !== "test" && (
                      <div
                        className="duo-en-hint-box"
                        onClick={() => isActive && toggleHint(index)}
                      >
                        {isRevealed ? (
                          <div className="duo-en-text">
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              xmlns="http://www.w3.org/2000/svg"
                            >
                              <path
                                d="M12 2C6.48 2 2 6.48 2 12C2 17.52 6.48 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2ZM13 17H11V15H13V17ZM13 13H11V7H13V13Z"
                                fill="currentColor"
                              />
                            </svg>
                            {item.en.replace(/\*/g, "")}
                          </div>
                        ) : (
                          <>
                            <div className="duo-en-text blurred">
                              {item.en.replace(/\*/g, "")}
                            </div>
                            <div className="duo-lock-hint">
                              <svg
                                width="12"
                                height="12"
                                viewBox="0 0 24 24"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                              >
                                <path
                                  d="M18 8H17V6C17 3.24 14.76 1 12 1C9.24 1 7 3.24 7 6V8H6C4.9 8 4 8.9 4 10V20C4 21.1 4.9 22 6 22H18C19.1 22 20 21.1 20 20V10C20 8.9 19.1 8 18 8ZM9 6C9 4.34 10.34 3 12 3C13.66 3 15 4.34 15 6V8H9V6ZM18 20H6V10H18V20ZM12 13C10.9 13 10 13.9 10 15C10 16.1 10.9 17 12 17C13.1 17 14 16.1 14 15C14 13.9 13.1 13 12 13Z"
                                  fill="currentColor"
                                />
                              </svg>
                              터치하여 영어 힌트 보기
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Floating AI Explain Button inside card */}
                    {isActive && mode !== "test" && (
                      <button
                        className="card-ai-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRequestAiExplanation(item.en, item.ko);
                        }}
                        style={{
                          position: "absolute",
                          bottom: "12px",
                          right: "12px",
                          background:
                            "linear-gradient(135deg, rgba(124, 58, 237, 0.12) 0%, rgba(255, 90, 95, 0.12) 100%)",
                          color: "var(--accent-color)",
                          border: "none",
                          borderRadius: "12px",
                          padding: "5px 12px",
                          fontSize: "11.5px",
                          fontWeight: "800",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          cursor: "pointer",
                          boxShadow: "0 2px 6px rgba(124, 58, 237, 0.08)",
                          transition: "all 0.2s",
                        }}
                      >
                        💬 AI 질문
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* ---------------------------------------------------- */
        /* Step 2 Speaking Completion View                      */
        /* ---------------------------------------------------- */
        <div className="duo-completion-view">
          <div className="duo-report-card expr-summary-card">
            <div className="expr-summary-badge">
              STEP 2 완료 · Day {dayData.day}
            </div>
            <h2 className="expr-summary-title">실전 스피킹 훈련 완료! 🎙️</h2>
            <p className="expr-summary-sub">
              Day {dayData.day}의 {dialogue.length}문장을 모두 성공적으로 말했어요.
            </p>

            <div className="duo-report-stats" style={{ display: "flex", gap: "12px", width: "100%", margin: "10px 0" }}>
              <div
                className="duo-report-stat-item"
                style={{
                  flex: 1,
                  background: "#FFFFFF",
                  border: "2px solid #E2E8F0",
                  borderBottom: "5px solid #CBD5E1",
                  borderRadius: "18px",
                  padding: "14px 10px",
                  textAlign: "center",
                }}
              >
                <div style={{ fontSize: "10px", color: "var(--text-muted)", fontWeight: "750" }}>
                  연습 문장
                </div>
                <div style={{ fontSize: "22px", fontWeight: "850", color: "var(--accent-color)", marginTop: "4px" }}>
                  {dialogue.length} / {dialogue.length}
                </div>
              </div>
              <div
                className="duo-report-stat-item"
                style={{
                  flex: 1,
                  background: "#FFFFFF",
                  border: "2px solid #E2E8F0",
                  borderBottom: "5px solid #CBD5E1",
                  borderRadius: "18px",
                  padding: "14px 10px",
                  textAlign: "center",
                }}
              >
                <div style={{ fontSize: "10px", color: "var(--text-muted)", fontWeight: "750" }}>
                  달성률
                </div>
                <div style={{ fontSize: "22px", fontWeight: "850", color: "var(--success-color)", marginTop: "4px" }}>
                  100%
                </div>
              </div>
            </div>

            <div className="expr-summary-actions">
              <button
                type="button"
                className="duo-btn-primary"
                onClick={onBack}
              >
                Day 상세로 돌아가기
              </button>
              <button
                type="button"
                className="duo-btn-secondary"
                onClick={handleReset}
              >
                다시 연습하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fixed Bottom Control Bar (Hidden when complete) */}
      {!isCompleted && (
        <div
          className={`bottom-control-panel ${isRecording || result || isTyping ? "expanded" : ""}`}
        >
          {isTyping ? (
            /* B is Typing Placeholder */
            <div className="prompt-box" style={{ background: "none" }}>
              <div
                style={{
                  fontSize: "14px",
                  fontWeight: "600",
                  color: "var(--text-muted)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                }}
              >
                <span>상대방이 대답할 말을 적는 중</span>
                <span
                  className="typing-indicator"
                  style={{ display: "inline-flex" }}
                >
                  <span></span>
                  <span></span>
                  <span></span>
                </span>
              </div>
            </div>
          ) : (
            /* Normal Interactive Controls */
            <>
              {/* Active Prompt */}
              <div className="prompt-box">
                <div className="prompt-title">말해야 할 한글 문장</div>
                <div className="prompt-text">"{activeSentence?.ko}"</div>
              </div>

              {/* Dynamic Audio Visualizer or Speech Feedbacks */}
              <div className={`visualizer-box ${result ? "has-result" : ""}`}>
                {isRecording && (
                  <AudioVisualizer stream={stream} isRecording={isRecording} />
                )}

                {!isRecording && !result && (
                  <span className="visualizer-placeholder">
                    아래 마이크 버튼을 눌러 말해보세요
                  </span>
                )}

                {!isRecording && result && (
                  <div style={{ width: "100%" }}>
                    {result.success ? (
                      <div
                        className="panel-feedback success"
                        style={{
                          color: "var(--success-color)",
                          fontWeight: "bold",
                          textAlign: "center",
                        }}
                      >
                        정답입니다!
                      </div>
                    ) : (
                      <div className="panel-feedback error">
                        <strong>
                          인식 결과: "
                          {result.transcript || "(아무 소리도 인식 안 됨)"}"
                        </strong>
                        {mode !== "test" ? (
                          <>
                            <div
                              style={{
                                fontSize: "12px",
                                color: "var(--text-muted)",
                                fontWeight: "750",
                                marginTop: "8px",
                                borderTop: "1px solid rgba(0,0,0,0.05)",
                                paddingTop: "8px",
                              }}
                            >
                              발음 매칭 분석:
                            </div>
                            {renderWordHighlights(
                              activeSentence?.en.replace(/\*/g, ""),
                              result.transcript,
                            )}
                            <button
                              onClick={() =>
                                activeSentence &&
                                handleRequestAiExplanation(
                                  activeSentence.en,
                                  activeSentence.ko,
                                )
                              }
                              style={{
                                marginTop: "12px",
                                background:
                                  "linear-gradient(135deg, rgba(124, 58, 237, 0.12) 0%, rgba(255, 90, 95, 0.12) 100%)",
                                color: "var(--accent-color)",
                                border: "none",
                                borderRadius: "10px",
                                padding: "8px 14px",
                                fontSize: "12px",
                                fontWeight: "800",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                cursor: "pointer",
                                width: "100%",
                                justifyContent: "center",
                                boxShadow: "0 2px 6px rgba(124, 58, 237, 0.05)",
                                transition: "all 0.2s",
                              }}
                            >
                              💬 AI에게 이 문장 질문하기
                            </button>
                          </>
                        ) : null}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Action Row */}
              <div className="actions-row">
                {/* Hint Button */}
                <button
                  className={`btn-action-side hint ${revealedHints[activeTurnIndex] ? "hint-active" : ""}`}
                  onClick={() => toggleHint(activeTurnIndex)}
                  title="힌트 보기"
                  style={{ visibility: mode === "test" ? "hidden" : "visible" }}
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M12 4.5C7 4.5 2.73 7.61 1 12C2.73 16.39 7 19.5 12 19.5C17 19.5 21.27 16.39 23 12C21.27 7.61 17 4.5 12 4.5ZM12 17C9.24 17 7 14.76 7 12C7 9.24 9.24 7 12 7C14.76 7 17 9.24 17 12C17 14.76 14.76 17 12 17ZM12 9C10.34 9 9 10.34 9 12C9 13.66 10.34 15 12 15C13.66 15 15 13.66 15 12C15 10.34 13.66 9 12 9Z"
                      fill="currentColor"
                    />
                  </svg>
                </button>

                {/* Mic Toggle Button */}
                <button
                  className={`btn-mic-main ${isRecording ? "recording" : ""}`}
                  onClick={
                    isRecording ? stopRecordingSession : startRecordingSession
                  }
                >
                  {isRecording ? (
                    <>
                      <svg
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          d="M6 19H10V5H6V19ZM14 5v14h4V5h-4Z"
                          fill="currentColor"
                        />
                      </svg>
                      완료하기
                    </>
                  ) : (
                    <>
                      <svg
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          d="M12 14C13.66 14 15 12.66 15 11V5C15 3.34 13.66 2 12 2C10.34 2 9 3.34 9 5V11C9 12.66 10.34 14 12 14ZM17.3 11C17.3 14 14.76 16.1 12 16.1C9.24 16.1 6.7 14 6.7 11H5C5 14.41 7.72 17.23 11 17.72V21H13V17.72C16.28 17.23 19 14.41 19 11H17.3Z"
                          fill="currentColor"
                        />
                      </svg>
                      말하기
                    </>
                  )}
                </button>

                {/* Listen Pronunciation Button */}
                <button
                  className="btn-action-side listen"
                  onClick={() =>
                    activeSentence && handleSpeakTTS(activeSentence.en)
                  }
                  title="원어민 발음 듣기"
                  style={{ visibility: mode === "test" ? "hidden" : "visible" }}
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M3 9V15H7L12 20V4L7 9H3ZM16.5 12C16.5 10.23 15.48 8.71 14 8V16C15.48 15.29 16.5 13.77 16.5 12ZM14 3.23V5.29C16.89 6.15 19 8.83 19 12C19 15.17 16.89 17.85 14 18.71V20.77C18.01 19.86 21 16.28 21 12C21 7.72 18.01 4.14 14 3.23Z"
                      fill="currentColor"
                    />
                  </svg>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
