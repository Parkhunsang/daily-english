// Lightweight TTS playback helper that reuses IndexedDB Gemini audio cache when available
// and falls back to browser SpeechSynthesis.

let activeAudio = null;

const getCachedAudioBlob = async (key) => {
  try {
    if (typeof indexedDB === "undefined") return null;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("DailyEnglishAudioDB", 1);
      request.onupgradeneeded = (e) => {
        const database = e.target.result;
        if (!database.objectStoreNames.contains("audio_cache")) {
          database.createObjectStore("audio_cache");
        }
      };
      request.onsuccess = (e) => resolve(e.target.result);
      request.onerror = (e) => reject(e.target.error);
    });

    return await new Promise((resolve, reject) => {
      const tx = db.transaction("audio_cache", "readonly");
      const store = tx.objectStore("audio_cache");
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
};

export function stopSimpleTts() {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakSimpleTts(text) {
  stopSimpleTts();
  const cleanText = String(text || "").replace(/\*/g, "").trim();
  if (!cleanText) return;

  const playWebSpeech = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = "en-US";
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

      if (usVoice) utterance.voice = usVoice;
      window.speechSynthesis.speak(utterance);
    }
  };

  try {
    const cachedBlob = await getCachedAudioBlob(cleanText);
    if (cachedBlob) {
      const url = URL.createObjectURL(cachedBlob);
      const audio = new Audio(url);
      activeAudio = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        playWebSpeech();
      };
      await audio.play();
      return;
    }
  } catch {
    // Fall back to Web Speech API
  }

  playWebSpeech();
}
