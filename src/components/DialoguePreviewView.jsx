import React, { useState, useEffect, useRef, useCallback } from "react";
import backChevronSvg from "../assets/figma/back-chevron.svg";
import speakerBtnASvg from "../assets/figma/speaker-btn.svg";
import speakerBtnBSvg from "../assets/figma/speaker-btn-b.svg";

const MIN_TYPING_MS = 700;
const BETWEEN_SENTENCE_MS = 280;
const AUTOPLAY_FALLBACK_READ_MS = 1800;

export function DialoguePreviewView({
  dayData,
  resolveAudioUrl,
  onSpeakSingle,
  onStopAudio,
  onBack,
  onStepComplete,
  onSwitchToSpeak,
}) {
  const dialogue = Array.isArray(dayData?.dialogue) ? dayData.dialogue : [];

  const [visibleCount, setVisibleCount] = useState(0);
  const [typingIndex, setTypingIndex] = useState(null);
  const [playbackMode, setPlaybackMode] = useState("idle"); // "revealing" | "autoPlaying" | "idle"
  const [isPaused, setIsPaused] = useState(false);
  const [hasFinishedReveal, setHasFinishedReveal] = useState(false);

  const runIdRef = useRef(0);
  const activeAudioRef = useRef(null);
  const currentIndexRef = useRef(0);
  const visibleCountRef = useRef(0);
  const pausedStateRef = useRef(null); // { mode, index }
  const chatEndRef = useRef(null);
  const completedNotifiedRef = useRef(false);

  const resolveAudioUrlRef = useRef(resolveAudioUrl);
  const onStopAudioRef = useRef(onStopAudio);
  const onStepCompleteRef = useRef(onStepComplete);
  const dialogueRef = useRef(dialogue);

  useEffect(() => {
    resolveAudioUrlRef.current = resolveAudioUrl;
    onStopAudioRef.current = onStopAudio;
    onStepCompleteRef.current = onStepComplete;
    dialogueRef.current = dialogue;
  });

  useEffect(() => {
    visibleCountRef.current = visibleCount;
  }, [visibleCount]);

  // Smooth auto-scroll when new bubble or typing indicator appears
  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [visibleCount, typingIndex, hasFinishedReveal]);

  const stopLocalPlayback = useCallback(() => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.onended = null;
        activeAudioRef.current.onerror = null;
        activeAudioRef.current.pause();
      } catch {
        // Ignore pause errors
      }
      activeAudioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (onStopAudioRef.current) {
      onStopAudioRef.current();
    }
  }, []);

  const waitMs = (ms, runId) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve(runIdRef.current === runId);
      }, ms);
      // Fast exit polling isn't needed; callers always check runIdRef after await
      void timer;
    });

  const playSentenceAndWait = useCallback(
    (audioUrl, cleanText, runId) => {
      return new Promise((resolve) => {
        if (runIdRef.current !== runId) {
          resolve(false);
          return;
        }

        stopLocalPlayback();

        const playFallbackSpeech = () => {
          if (runIdRef.current !== runId) {
            resolve(false);
            return;
          }
          if (typeof window !== "undefined" && "speechSynthesis" in window) {
            const utterance = new SpeechSynthesisUtterance(cleanText);
            utterance.lang = "en-US";
            const voices = window.speechSynthesis.getVoices();
            const usVoice =
              voices.find(
                (v) => v.lang === "en-US" && v.name.includes("Google"),
              ) ||
              voices.find(
                (v) =>
                  v.name.includes("Online") &&
                  (v.lang === "en-US" || v.lang.startsWith("en")),
              ) ||
              voices.find((v) => v.lang === "en-US") ||
              voices.find((v) => v.lang.startsWith("en"));

            if (usVoice) utterance.voice = usVoice;

            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              resolve(runIdRef.current === runId);
            };

            utterance.onend = finish;
            utterance.onerror = finish;
            window.speechSynthesis.speak(utterance);

            // Safety fallback in case SpeechSynthesis stalls on some mobile browsers
            setTimeout(finish, Math.max(4000, cleanText.length * 140));
          } else {
            setTimeout(() => {
              resolve(runIdRef.current === runId);
            }, AUTOPLAY_FALLBACK_READ_MS);
          }
        };

        if (audioUrl) {
          const audio = new Audio(audioUrl);
          activeAudioRef.current = audio;

          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (activeAudioRef.current === audio) {
              activeAudioRef.current = null;
            }
            resolve(runIdRef.current === runId);
          };

          audio.onended = finish;
          audio.onerror = () => {
            if (activeAudioRef.current === audio) {
              activeAudioRef.current = null;
            }
            playFallbackSpeech();
          };

          audio.play().catch((err) => {
            if (runIdRef.current !== runId) {
              finish();
              return;
            }
            if (err && err.name === "NotAllowedError") {
              // Autoplay blocked — keep reveal sequence moving smoothly
              setTimeout(finish, AUTOPLAY_FALLBACK_READ_MS);
              return;
            }
            playFallbackSpeech();
          });
        } else {
          playFallbackSpeech();
        }
      });
    },
    [stopLocalPlayback],
  );

  const runSequence = useCallback(
    async (mode, startIndex) => {
      const lines = dialogueRef.current;
      if (lines.length === 0) {
        setHasFinishedReveal(true);
        setPlaybackMode("idle");
        return;
      }

      const myRunId = ++runIdRef.current;
      stopLocalPlayback();
      pausedStateRef.current = null;
      setIsPaused(false);
      setPlaybackMode(mode);

      if (mode === "revealing" && startIndex === 0) {
        setVisibleCount(0);
        visibleCountRef.current = 0;
        setHasFinishedReveal(false);
      } else if (mode === "autoPlaying") {
        setVisibleCount(lines.length);
        visibleCountRef.current = lines.length;
        setTypingIndex(null);
      }

      for (let i = startIndex; i < lines.length; i++) {
        if (runIdRef.current !== myRunId) return;

        currentIndexRef.current = i;
        const item = lines[i];
        const cleanText = String(item.en || "")
          .replace(/\*/g, "")
          .trim();

        let audioUrl = null;
        const resolver = resolveAudioUrlRef.current;

        if (mode === "revealing") {
          const alreadyVisible = visibleCountRef.current > i;
          if (!alreadyVisible) {
            setTypingIndex(i);
            const [resolvedUrl] = await Promise.all([
              resolver ? resolver(cleanText) : Promise.resolve(null),
              waitMs(MIN_TYPING_MS, myRunId),
            ]);
            if (runIdRef.current !== myRunId) return;
            audioUrl = resolvedUrl;
            setTypingIndex(null);
            setVisibleCount((prev) => {
              const next = Math.max(prev, i + 1);
              visibleCountRef.current = next;
              return next;
            });
          } else {
            audioUrl = resolver ? await resolver(cleanText) : null;
            if (runIdRef.current !== myRunId) return;
          }
        } else {
          audioUrl = resolver ? await resolver(cleanText) : null;
          if (runIdRef.current !== myRunId) return;
        }

        const completedLine = await playSentenceAndWait(
          audioUrl,
          cleanText,
          myRunId,
        );
        if (!completedLine || runIdRef.current !== myRunId) return;

        if (i < lines.length - 1) {
          const stillActive = await waitMs(BETWEEN_SENTENCE_MS, myRunId);
          if (!stillActive || runIdRef.current !== myRunId) return;
        }
      }

      if (runIdRef.current !== myRunId) return;

      setTypingIndex(null);
      setVisibleCount(lines.length);
      visibleCountRef.current = lines.length;
      setHasFinishedReveal(true);
      setPlaybackMode("idle");
      setIsPaused(false);
      pausedStateRef.current = null;

      if (!completedNotifiedRef.current) {
        completedNotifiedRef.current = true;
        if (onStepCompleteRef.current) {
          onStepCompleteRef.current();
        }
      }
    },
    [playSentenceAndWait, stopLocalPlayback],
  );

  // Kick off initial sequential reveal whenever entering Step 1 for a Day
  useEffect(() => {
    completedNotifiedRef.current = false;
    runSequence("revealing", 0);
    return () => {
      runIdRef.current += 1;
      stopLocalPlayback();
    };
  }, [dayData?.day, runSequence, stopLocalPlayback]);

  // Frame 48: 전체 자동 재생 (all bubbles stay visible, replay audio sequentially)
  const handleAutoPlayAll = () => {
    if (!hasFinishedReveal || playbackMode === "revealing") return;
    runSequence("autoPlaying", 0);
  };

  // Frame 60: 처음부터 (reset reveal animation from start)
  const handleRestartFromBeginning = () => {
    runSequence("revealing", 0);
  };

  // Frame 62: 일시정지 / 계속 재생
  const handleTogglePause = () => {
    if (playbackMode === "idle" && !isPaused) return;

    if (!isPaused) {
      pausedStateRef.current = {
        mode: playbackMode,
        index: currentIndexRef.current,
      };
      runIdRef.current += 1;
      stopLocalPlayback();
      setTypingIndex(null);
      setIsPaused(true);
    } else {
      const saved = pausedStateRef.current;
      if (saved) {
        runSequence(saved.mode, saved.index);
      } else {
        setIsPaused(false);
        setPlaybackMode("idle");
      }
    }
  };

  // Group 3: Individual sentence speaker button (disabled during reveal/autoPlay unless paused or idle)
  const isIndividualDisabled = playbackMode !== "idle" && !isPaused;

  const handlePlaySingleLine = (text, event) => {
    event.stopPropagation();
    if (isIndividualDisabled) return;
    stopLocalPlayback();
    if (onSpeakSingle) {
      onSpeakSingle(text, event);
    }
  };

  const handleBackClick = () => {
    runIdRef.current += 1;
    stopLocalPlayback();
    if (onBack) onBack();
  };

  const handleGoToNextStep = () => {
    runIdRef.current += 1;
    stopLocalPlayback();
    if (onStepComplete && !completedNotifiedRef.current) {
      completedNotifiedRef.current = true;
      onStepComplete();
    }
    if (onSwitchToSpeak) onSwitchToSpeak();
  };

  const dayNumStr = String(dayData?.day ?? 1).padStart(2, "0");
  const isAutoPlayDisabled = !hasFinishedReveal || playbackMode === "revealing";
  const isPauseDisabled = playbackMode === "idle" && !isPaused;
  const displayedLines = dialogue.slice(0, visibleCount);
  const typingItem = typingIndex !== null ? dialogue[typingIndex] : null;

  return (
    <div className="step1-layout">
      {/* Sticky Top Header & Controls */}
      <div className="step1-sticky-top">
        <div className="detail-top-nav">
          <button
            type="button"
            className="detail-back-btn"
            onClick={handleBackClick}
            aria-label="단계 목록으로 돌아가기"
          >
            <img src={backChevronSvg} alt="" width="24" height="24" />
            <span className="detail-top-title">1단계 · 대화문 미리보기</span>
          </button>

          <span className="detail-progress-pill">1/5</span>
        </div>

        <div className="step1-subbar">
          <p className="step1-day-caption">
            Day {dayNumStr} · {dayData?.title}
          </p>

          <div className="step1-controls">
            {/* Frame 48: 전체 자동 재생 */}
            <button
              type="button"
              className={`step1-ctrl-btn step1-ctrl-btn--outline ${
                playbackMode === "autoPlaying" && !isPaused ? "active" : ""
              }`}
              disabled={isAutoPlayDisabled}
              onClick={handleAutoPlayAll}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M4 14V12C4 7.58172 7.58172 4 12 4C16.4183 4 20 7.58172 20 12V14"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <rect
                  x="3"
                  y="13"
                  width="4"
                  height="7"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <rect
                  x="17"
                  y="13"
                  width="4"
                  height="7"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="2"
                />
              </svg>
              <span>전체 자동 재생</span>
            </button>

            {/* Frame 60: 처음부터 */}
            <button
              type="button"
              className="step1-ctrl-btn step1-ctrl-btn--outline"
              onClick={handleRestartFromBeginning}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M4 12C4 7.58172 7.58172 4 12 4C15.3949 4 18.2959 6.11466 19.4576 9.1M20 12C20 16.4183 16.4183 20 12 20C8.60508 20 5.70412 17.8853 4.54242 14.9"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path
                  d="M16 9H20V5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>처음부터</span>
            </button>

            {/* Frame 62: 일시정지 / 계속 재생 */}
            <button
              type="button"
              className="step1-ctrl-btn step1-ctrl-btn--primary"
              disabled={isPauseDisabled}
              onClick={handleTogglePause}
            >
              {isPaused ? (
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M8 5.5V18.5L18.5 12L8 5.5Z"
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <rect
                    x="3"
                    y="4"
                    width="18"
                    height="16"
                    rx="3"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  />
                  <path
                    d="M10 9V15M14 9V15"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              )}
              <span>{isPaused ? "계속 재생" : "일시정지"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Chat Dialogue Stream */}
      <div className="step1-chat-scroll">
        {displayedLines.map((item) => {
          const isSpeakerA = item.speaker === "A";
          const cleanEn = String(item.en || "").replace(/\*/g, "");
          return (
            <div
              key={item.id}
              className={`step1-bubble-row ${
                isSpeakerA ? "speaker-A" : "speaker-B"
              }`}
            >
              <div className="step1-bubble">
                <div className="step1-bubble-texts">
                  <p className="step1-bubble-en">&ldquo;{cleanEn}&rdquo;</p>
                  <p className="step1-bubble-ko">{item.ko}</p>
                </div>

                {/* Group 3: Individual Listen Button */}
                <button
                  type="button"
                  className="step1-speaker-btn"
                  disabled={isIndividualDisabled}
                  onClick={(e) => handlePlaySingleLine(item.en, e)}
                  aria-label={`${cleanEn} 듣기`}
                  title={
                    isIndividualDisabled
                      ? "재생이 끝나거나 일시정지 후 들을 수 있어요"
                      : "문장 듣기"
                  }
                >
                  <img
                    src={isSpeakerA ? speakerBtnASvg : speakerBtnBSvg}
                    alt=""
                    width="28"
                    height="28"
                  />
                </button>
              </div>
            </div>
          );
        })}

        {/* Typing Preparation Bubble (Frame 64 left / Frame 59 right) */}
        {typingItem && (
          <div
            className={`step1-bubble-row ${
              typingItem.speaker === "A" ? "speaker-A" : "speaker-B"
            }`}
            aria-label="다음 대화 준비 중"
          >
            <div className="step1-typing-bubble">
              <span className="step1-typing-dot" />
              <span className="step1-typing-dot" />
              <span className="step1-typing-dot" />
            </div>
          </div>
        )}

        {/* Next Step CTA (shown once all sentences have appeared) */}
        {hasFinishedReveal && (
          <div className="step1-next-footer">
            <button
              type="button"
              className="step1-next-btn"
              onClick={handleGoToNextStep}
            >
              <span>2단계 실전 스피킹으로</span>
              <span>→</span>
            </button>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>
    </div>
  );
}
