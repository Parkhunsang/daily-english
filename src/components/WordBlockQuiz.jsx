import React, { useState, useMemo, useEffect } from "react";
import { playSuccessSound, playFailureSound } from "../utils/audioSynth";
import { speakSimpleTts, stopSimpleTts } from "../utils/simpleTts";
import { Confetti } from "./Confetti";

const cleanSentence = (text = "") =>
  String(text).replace(/\*/g, "").replace(/\s+/g, " ").trim();

const shuffleWithOriginalIndex = (tokens) => {
  const items = tokens.map((word, idx) => ({ id: `${idx}_${word}`, word }));
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  // Ensure order differs from original when length > 1
  if (
    items.length > 1 &&
    items.every((item, idx) => item.word === tokens[idx])
  ) {
    [items[0], items[1]] = [items[1], items[0]];
  }
  return items;
};

export function WordBlockQuiz({ dayData, onComplete, onBack }) {
  const questions = useMemo(() => {
    const dialogue = Array.isArray(dayData?.dialogue) ? dayData.dialogue : [];
    return dialogue
      .map((line, idx) => {
        const cleanEn = cleanSentence(line.en);
        const tokens = cleanEn.split(/\s+/).filter(Boolean);
        return {
          id: line.id || `${dayData?.day}_blk_${idx}`,
          ko: line.ko,
          en: cleanEn,
          tokens,
        };
      })
      .filter((q) => q.tokens.length > 0);
  }, [dayData]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedIds, setSelectedIds] = useState([]);
  const [status, setStatus] = useState("idle"); // "idle" | "correct" | "wrong"
  const [results, setResults] = useState([]); // [{ question, firstTryCorrect }]
  const [isFinished, setIsFinished] = useState(questions.length === 0);
  const [hasMissedCurrent, setHasMissedCurrent] = useState(false);
  const [shakeTick, setShakeTick] = useState(0);

  const currentQuestion = questions[currentIndex] || null;

  const shuffledTiles = useMemo(() => {
    if (!currentQuestion) return [];
    return shuffleWithOriginalIndex(currentQuestion.tokens);
  }, [currentQuestion]);

  useEffect(() => {
    return () => {
      stopSimpleTts();
    };
  }, []);

  const tileById = useMemo(() => {
    const map = new Map();
    shuffledTiles.forEach((t) => map.set(t.id, t));
    return map;
  }, [shuffledTiles]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const availableTiles = shuffledTiles.filter((t) => !selectedIdSet.has(t.id));
  const selectedTiles = selectedIds
    .map((id) => tileById.get(id))
    .filter(Boolean);

  const handleSelectTile = (tileId) => {
    if (status === "correct") return;
    if (status === "wrong") setStatus("idle");
    setSelectedIds((prev) => [...prev, tileId]);
  };

  const handleRemoveTile = (tileId) => {
    if (status === "correct") return;
    if (status === "wrong") setStatus("idle");
    setSelectedIds((prev) => prev.filter((id) => id !== tileId));
  };

  const handleClearSelection = () => {
    if (status === "correct") return;
    setStatus("idle");
    setSelectedIds([]);
  };

  const handleCheck = () => {
    if (!currentQuestion || selectedTiles.length === 0) return;

    const assembled = selectedTiles.map((t) => t.word).join(" ");
    const isMatch =
      assembled.toLowerCase() === currentQuestion.en.toLowerCase();

    if (isMatch) {
      playSuccessSound();
      setStatus("correct");
      setResults((prev) => [
        ...prev,
        { question: currentQuestion, firstTryCorrect: !hasMissedCurrent },
      ]);
    } else {
      playFailureSound();
      setHasMissedCurrent(true);
      setStatus("wrong");
      setShakeTick((t) => t + 1);
    }
  };

  const handleNext = () => {
    if (currentIndex + 1 >= questions.length) {
      setIsFinished(true);
      onComplete?.();
      return;
    }
    setCurrentIndex((prev) => prev + 1);
    setSelectedIds([]);
    setStatus("idle");
    setHasMissedCurrent(false);
  };

  const handleRestart = () => {
    setCurrentIndex(0);
    setSelectedIds([]);
    setStatus("idle");
    setResults([]);
    setIsFinished(questions.length === 0);
    setHasMissedCurrent(false);
  };

  if (isFinished) {
    const firstTryCount = results.filter((r) => r.firstTryCorrect).length;
    const total = questions.length;
    const pct = total > 0 ? Math.round((firstTryCount / total) * 100) : 100;

    return (
      <div className="block-quiz-layout">
        <div className="block-quiz-scroll">
          {pct >= 70 && <Confetti active={true} />}
          <div className="duo-report-card expr-summary-card">
            <div className="expr-summary-badge">
              STEP 3 완료 · Day {dayData?.day}
            </div>
            <h2 className="expr-summary-title">단어 블록 조립 완료! 🧩</h2>
            <p className="expr-summary-sub">
              {total}문장 중 {firstTryCount}문장을 한 번에 조립했어요 ({pct}%)
            </p>

            <div className="expr-review-box">
              <div className="expr-review-header">
                <span>🎯 조립한 문장 다시 듣기</span>
              </div>
              <div className="expr-review-items">
                {questions.map((q) => (
                  <div key={q.id} className="expr-review-row">
                    <div className="expr-review-content">
                      <p className="expr-review-en">{q.en}</p>
                      <p className="expr-review-ko">{q.ko}</p>
                    </div>
                    <button
                      type="button"
                      className="expr-tts-circle"
                      onClick={() => speakSimpleTts(q.en)}
                      title="원어민 발음 듣기"
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                      >
                        <path
                          d="M3 9V15H7L12 20V4L7 9H3ZM16.5 12C16.5 10.23 15.48 8.71 14 8V16C15.48 15.29 16.5 13.77 16.5 12ZM14 3.23V5.29C16.89 6.15 19 8.83 19 12C19 15.17 16.89 17.85 14 18.71V20.77C18.01 19.86 21 16.28 21 12C21 7.72 18.01 4.14 14 3.23Z"
                          fill="currentColor"
                        />
                      </svg>
                    </button>
                  </div>
                ))}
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
                onClick={handleRestart}
              >
                다시 조립하기
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!currentQuestion) return null;

  const progressPct = Math.round(
    ((currentIndex + (status === "correct" ? 1 : 0)) /
      Math.max(1, questions.length)) *
      100,
  );

  return (
    <div className="block-quiz-layout">
      <div className="block-quiz-scroll">
        <div className="expr-quiz-card">
          {/* Top Progress */}
          <div className="expr-quiz-top">
            <div className="expr-quiz-title-row">
              <span className="expr-day-pill">
                STEP 3 · 단어 블록 조립
              </span>
              <span className="expr-progress-counter">
                {currentIndex + 1} / {questions.length}
              </span>
            </div>
            <div className="expr-progress-bar-bg">
              <div
                className="expr-progress-bar-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Korean Prompt + Audio */}
          <div className="expr-clue-box">
            <div className="expr-sentence-header" style={{ marginBottom: "6px" }}>
              <span className="expr-clue-label" style={{ marginBottom: 0 }}>
                한글 문장을 영어로 조립하세요
              </span>
              <button
                type="button"
                className="expr-listen-pill"
                onClick={() => speakSimpleTts(currentQuestion.en)}
              >
                🔊 문장 듣기
              </button>
            </div>
            <p className="expr-clue-ko">"{currentQuestion.ko}"</p>
          </div>

          {/* Answer Tray */}
          <div
            key={shakeTick}
            className={`block-answer-tray ${
              status === "correct"
                ? "correct"
                : status === "wrong"
                  ? "wrong shake"
                  : ""
            }`}
          >
            {selectedTiles.length === 0 ? (
              <span className="block-tray-placeholder">
                아래 단어 블록을 순서대로 눌러 문장을 완성하세요
              </span>
            ) : (
              selectedTiles.map((tile) => (
                <button
                  key={tile.id}
                  type="button"
                  className="block-word-chip selected"
                  onClick={() => handleRemoveTile(tile.id)}
                  disabled={status === "correct"}
                >
                  {tile.word}
                </button>
              ))
            )}
          </div>

          {/* Shuffled Word Bank */}
          <div className="block-word-bank">
            {availableTiles.map((tile) => (
              <button
                key={tile.id}
                type="button"
                className="block-word-chip"
                onClick={() => handleSelectTile(tile.id)}
                disabled={status === "correct"}
              >
                {tile.word}
              </button>
            ))}
          </div>

          {/* Feedback */}
          {status === "correct" && (
            <div className="expr-feedback-banner correct">
              <div className="expr-feedback-title">완벽해요! 🎉</div>
              <div className="expr-feedback-detail">{currentQuestion.en}</div>
            </div>
          )}

          {status === "wrong" && (
            <div className="expr-feedback-banner wrong">
              단어 순서가 조금 달라요! 블록을 눌러 다시 배열해 보세요.
            </div>
          )}

          {/* Actions */}
          {status !== "correct" ? (
            <div className="block-action-row">
              <button
                type="button"
                className="expr-helper-btn muted"
                style={{ flex: "0 0 88px", height: "48px" }}
                onClick={handleClearSelection}
                disabled={selectedTiles.length === 0}
              >
                초기화
              </button>
              <button
                type="button"
                className="duo-btn-primary expr-submit-btn"
                style={{ flex: 1 }}
                onClick={handleCheck}
                disabled={availableTiles.length > 0}
              >
                정답 확인
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="duo-btn-primary expr-next-btn"
              onClick={handleNext}
            >
              {currentIndex + 1 >= questions.length
                ? "완료 결과 보기 🎉"
                : "다음 문장 →"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
