import React, { useState, useEffect, useRef } from "react";
import {
  checkBlankAnswer,
  getMaskedHint,
} from "../utils/expressionQuiz";
import { playSuccessSound, playFailureSound } from "../utils/audioSynth";
import { speakSimpleTts, stopSimpleTts } from "../utils/simpleTts";
import { Confetti } from "./Confetti";

export function ExpressionBlankQuiz({
  questions = [],
  variant = "standalone", // "completion" | "standalone"
  dayData = null,
  onSpeak = null,
  onFinishBack = null,
  finishBackLabel = null,
  onComplete = null,
  onRetryDialogue = null,
  onReplayNew = null,
  quizTitle = "오늘의 표현",
  quizSubtitle = "",
}) {
  const [activeQuestions, setActiveQuestions] = useState(questions);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [inputValue, setInputValue] = useState("");
  const [status, setStatus] = useState("idle"); // "idle" | "correct" | "wrong" | "almost" | "revealed"
  const [hintLevel, setHintLevel] = useState(0); // 0: none, 1: first letters, 2: meaning
  const [results, setResults] = useState([]); // [{ question, correct, usedHint, skipped }]
  const [isFinished, setIsFinished] = useState(questions.length === 0);
  const [shakeTick, setShakeTick] = useState(0);

  const inputRef = useRef(null);
  const hasUsedHintRef = useRef(false);
  const hasMissedCurrentRef = useRef(false);

  // Clean up TTS on unmount
  useEffect(() => {
    return () => {
      if (!onSpeak) {
        stopSimpleTts();
      }
    };
  }, [onSpeak]);

  const currentQuestion = activeQuestions[currentIndex] || null;
  const totalCount = activeQuestions.length;
  const isResolved = status === "correct" || status === "revealed";

  const triggerSpeak = (text, e) => {
    if (e) e.stopPropagation();
    if (onSpeak) {
      onSpeak(text, e);
    } else {
      speakSimpleTts(text);
    }
  };

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    if (!currentQuestion) return;

    if (isResolved) {
      handleNext();
      return;
    }

    const trimmed = inputValue.trim();
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }

    const check = checkBlankAnswer(trimmed, currentQuestion.answer);

    if (check.isCorrect) {
      playSuccessSound();
      setStatus("correct");
      setResults((prev) => [
        ...prev,
        {
          question: currentQuestion,
          correct: !hasMissedCurrentRef.current,
          solved: true,
          usedHint: hasUsedHintRef.current,
          skipped: false,
        },
      ]);
    } else if (check.isAlmost) {
      playFailureSound();
      hasMissedCurrentRef.current = true;
      setStatus("almost");
      setShakeTick((t) => t + 1);
      inputRef.current?.focus();
    } else {
      playFailureSound();
      hasMissedCurrentRef.current = true;
      setStatus("wrong");
      setShakeTick((t) => t + 1);
      inputRef.current?.focus();
    }
  };

  const handleHintClick = () => {
    if (isResolved || !currentQuestion) return;
    hasUsedHintRef.current = true;

    if (hintLevel === 0) {
      setHintLevel(1);
      inputRef.current?.focus();
    } else if (hintLevel === 1 && !currentQuestion.isStandalone && currentQuestion.meaning) {
      setHintLevel(2);
      inputRef.current?.focus();
    } else {
      // Reveal answer
      handleRevealAnswer();
    }
  };

  const handleRevealAnswer = () => {
    if (isResolved || !currentQuestion) return;
    hasUsedHintRef.current = true;
    setStatus("revealed");
    setInputValue(currentQuestion.answer);
    setResults((prev) => [
      ...prev,
      {
        question: currentQuestion,
        correct: false,
        solved: false,
        usedHint: true,
        skipped: true,
      },
    ]);
  };

  const handleNext = () => {
    if (currentIndex + 1 >= totalCount) {
      setIsFinished(true);
      onComplete?.();
      return;
    }
    setCurrentIndex((prev) => prev + 1);
    setInputValue("");
    setStatus("idle");
    setHintLevel(0);
    hasUsedHintRef.current = false;
    hasMissedCurrentRef.current = false;

    setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
  };

  const handleRestartQuiz = (subsetQuestions = null) => {
    const nextList = subsetQuestions || questions;
    setActiveQuestions(nextList);
    setCurrentIndex(0);
    setInputValue("");
    setStatus("idle");
    setHintLevel(0);
    setResults([]);
    setIsFinished(false);
    hasUsedHintRef.current = false;
    hasMissedCurrentRef.current = false;
    setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
  };

  const handleShowAllSummary = () => {
    const remaining = activeQuestions.slice(currentIndex).map((q) => ({
      question: q,
      correct: false,
      solved: false,
      usedHint: false,
      skipped: true,
    }));
    setResults((prev) => {
      const existingIds = new Set(prev.map((r) => r.question.id));
      const extra = remaining.filter((r) => !existingIds.has(r.question.id));
      return [...prev, ...extra];
    });
    setIsFinished(true);
  };

  // Helper to highlight the target expression inside full sentence
  const renderHighlightedSentence = (q) => {
    if (q.isStandalone) {
      return <span className="expr-highlight-text">{q.answer}</span>;
    }
    return (
      <>
        {q.before}
        <span className="expr-highlight-text">{q.answer}</span>
        {q.after}
      </>
    );
  };

  // Summary / Completed State
  if (isFinished) {
    const displayList =
      results.length > 0
        ? results
        : activeQuestions.map((q) => ({
            question: q,
            correct: true,
            solved: true,
            usedHint: false,
            skipped: false,
          }));

    const solvedCount = displayList.filter((r) => r.solved).length;
    const totalSummary = displayList.length;
    const wrongItems = displayList
      .filter((r) => !r.solved || !r.correct)
      .map((r) => r.question);
    const scorePct =
      totalSummary > 0 ? Math.round((solvedCount / totalSummary) * 100) : 100;

    return (
      <div className={`expr-quiz-wrapper ${variant}`}>
        {scorePct >= 70 && totalSummary > 0 && <Confetti active={true} />}

        <div className="duo-report-card expr-summary-card">
          <div className="expr-summary-badge">
            {variant === "completion" && dayData
              ? `Day ${dayData.day} 완료`
              : "핵심 표현 퀴즈 완료"}
          </div>

          <h2 className="expr-summary-title">
            {totalSummary === 0
              ? "오늘의 대화 완료!"
              : scorePct === 100
                ? "완벽해요! 모두 맞췄어요 🎉"
                : "오늘의 표현 복습 완료! ✨"}
          </h2>

          <p className="expr-summary-sub">
            {totalSummary === 0
              ? dayData
                ? `Day ${dayData.day}의 모든 훈련을 성공적으로 마쳤습니다.`
                : "학습을 완료했습니다."
              : `${totalSummary}개 표현 중 ${solvedCount}개 정답 (${scorePct}%)`}
          </p>

          {totalSummary > 0 && (
            <div className="expr-review-box">
              <div className="expr-review-header">
                <span>🎯 핵심 표현 정리 & 발음 듣기</span>
              </div>
              <div className="expr-review-items">
                {displayList.map((entry, idx) => {
                  const q = entry.question;
                  return (
                    <div key={`${q.id}_${idx}`} className="expr-review-row">
                      <div className="expr-review-content">
                        <div className="expr-review-meta">
                          <span
                            className={`expr-status-dot ${
                              entry.solved ? "solved" : "missed"
                            }`}
                          >
                            {entry.solved ? "✓" : "!"}
                          </span>
                          {variant === "standalone" && (
                            <span className="expr-day-mini-tag">
                              Day {q.day}
                            </span>
                          )}
                          <span className="expr-review-phrase">{q.phrase}</span>
                          {q.meaning && (
                            <span className="expr-review-meaning">
                              · {q.meaning}
                            </span>
                          )}
                        </div>
                        {!q.isStandalone && (
                          <div className="expr-review-sentence">
                            <p className="expr-review-en">
                              {renderHighlightedSentence(q)}
                            </p>
                            <p className="expr-review-ko">{q.ko}</p>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="expr-tts-circle"
                        onClick={(e) => triggerSpeak(q.fullEn, e)}
                        title="원어민 발음 듣기"
                        aria-label="원어민 발음 듣기"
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
                  );
                })}
              </div>
            </div>
          )}

          <div className="expr-summary-actions">
            {wrongItems.length > 0 && (
              <button
                type="button"
                className="duo-btn-primary expr-retry-wrong-btn"
                onClick={() => handleRestartQuiz(wrongItems)}
              >
                헷갈린 표현만 다시 풀기 ({wrongItems.length}개)
              </button>
            )}

            {variant === "standalone" && onReplayNew && (
              <button
                type="button"
                className={
                  wrongItems.length > 0
                    ? "duo-btn-secondary"
                    : "duo-btn-primary"
                }
                onClick={onReplayNew}
              >
                새 문제 다시 뽑기
              </button>
            )}

            {onFinishBack && (
              <button
                type="button"
                className={
                  variant === "completion" && wrongItems.length === 0
                    ? "duo-btn-primary"
                    : "duo-btn-secondary"
                }
                onClick={onFinishBack}
              >
                {finishBackLabel ||
                  (variant === "completion" ? "계속하기" : "홈으로 돌아가기")}
              </button>
            )}

            {variant === "completion" && totalSummary > 0 && (
              <button
                type="button"
                className="duo-btn-secondary"
                onClick={() => handleRestartQuiz(questions)}
              >
                오늘의 표현 다시 풀기
              </button>
            )}

            {variant === "completion" && onRetryDialogue && (
              <button
                type="button"
                className="expr-text-link-btn"
                onClick={onRetryDialogue}
              >
                대화 스피킹 다시 연습하기
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!currentQuestion) return null;

  const progressPct = Math.round(
    ((currentIndex + (isResolved ? 1 : 0)) / Math.max(1, totalCount)) * 100,
  );
  const nextHintLabel =
    hintLevel === 0
      ? "💡 첫 글자 힌트"
      : hintLevel === 1 &&
          !currentQuestion.isStandalone &&
          currentQuestion.meaning
        ? "💡 표현 뜻 보기"
        : "👀 정답 보기";

  return (
    <div className={`expr-quiz-wrapper ${variant}`}>
      <div className="expr-quiz-card">
        {/* Top Header */}
        <div className="expr-quiz-top">
          <div className="expr-quiz-title-row">
            <div className="expr-quiz-badge-group">
              {variant === "completion" && dayData ? (
                <span className="expr-done-pill">✓ Day {dayData.day} 완료</span>
              ) : (
                <span className="expr-day-pill">
                  Day {currentQuestion.day} · {currentQuestion.dayTitle}
                </span>
              )}
            </div>
            <span className="expr-progress-counter">
              {currentIndex + 1} / {totalCount}
            </span>
          </div>

          {variant === "completion" && (
            <div className="expr-completion-heading">
              <h2>{quizTitle}</h2>
              <p>
                {quizSubtitle ||
                  "한글 뜻을 보고 영어 문장의 빈칸을 채워보세요!"}
              </p>
            </div>
          )}

          <div className="expr-progress-bar-bg">
            <div
              className="expr-progress-bar-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Korean Meaning Clue */}
        <div className="expr-clue-box">
          <span className="expr-clue-label">
            {currentQuestion.isStandalone ? "핵심 표현 뜻" : "한글 문장 뜻"}
          </span>
          <p className="expr-clue-ko">"{currentQuestion.ko}"</p>

          {(hintLevel >= 2 || isResolved) &&
            !currentQuestion.isStandalone &&
            currentQuestion.meaning && (
              <div className="expr-meaning-chip">
                핵심 표현: <strong>{currentQuestion.meaning}</strong>
              </div>
            )}
        </div>

        {/* English Sentence with Inline Blank */}
        <div className="expr-sentence-box">
          <div className="expr-sentence-header">
            <span className="expr-sentence-label">빈칸에 들어갈 영어 표현</span>
            <button
              type="button"
              className="expr-listen-pill"
              onClick={(e) => triggerSpeak(currentQuestion.fullEn, e)}
            >
              🔊 문장 듣기
            </button>
          </div>

          <div className="expr-sentence-text">
            {currentQuestion.before}
            <span
              className={`expr-blank-pill ${
                status === "correct"
                  ? "correct"
                  : status === "revealed"
                    ? "revealed"
                    : status === "wrong" || status === "almost"
                      ? "wrong"
                      : inputValue.trim()
                        ? "typing"
                        : ""
              }`}
            >
              {isResolved
                ? currentQuestion.answer
                : inputValue.trim() ||
                  (hintLevel >= 1
                    ? getMaskedHint(currentQuestion.answer)
                    : "____________")}
            </span>
            {currentQuestion.after}
          </div>

          {hintLevel >= 1 && !isResolved && (
            <div className="expr-hint-preview">
              힌트: <code>{getMaskedHint(currentQuestion.answer)}</code>
            </div>
          )}
        </div>

        {/* Typing Input + Submit */}
        <form className="expr-input-form" onSubmit={handleSubmit}>
          <div
            key={shakeTick}
            className={`expr-input-row ${
              status === "wrong" || status === "almost" ? "shake" : ""
            }`}
          >
            <input
              ref={inputRef}
              type="text"
              className={`expr-typing-input ${
                status === "correct"
                  ? "correct"
                  : status === "revealed"
                    ? "revealed"
                    : status === "wrong" || status === "almost"
                      ? "wrong"
                      : ""
              }`}
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                if (status === "wrong" || status === "almost") {
                  setStatus("idle");
                }
              }}
              placeholder="빈칸의 영어 표현을 입력하세요"
              disabled={isResolved}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint={isResolved ? "next" : "done"}
            />
          </div>

          {/* Feedback Banner */}
          {status === "correct" && (
            <div className="expr-feedback-banner correct">
              <div className="expr-feedback-title">정답이에요! 🎉</div>
              <div className="expr-feedback-detail">
                <strong>{currentQuestion.answer}</strong>
                {currentQuestion.meaning ? ` — ${currentQuestion.meaning}` : ""}
              </div>
            </div>
          )}

          {status === "revealed" && (
            <div className="expr-feedback-banner revealed">
              <div className="expr-feedback-title">정답을 확인해 보세요 👀</div>
              <div className="expr-feedback-detail">
                <strong>{currentQuestion.answer}</strong>
                {currentQuestion.meaning ? ` — ${currentQuestion.meaning}` : ""}
              </div>
            </div>
          )}

          {status === "almost" && (
            <div className="expr-feedback-banner almost">
              거의 맞았어요! 철자 한 글자만 다시 확인해 보세요 ✍️
            </div>
          )}

          {status === "wrong" && (
            <div className="expr-feedback-banner wrong">
              조금 달라요! 다시 입력하거나 힌트를 사용해 보세요.
            </div>
          )}

          {/* Primary Action Button */}
          {!isResolved ? (
            <button
              type="submit"
              className="duo-btn-primary expr-submit-btn"
              disabled={!inputValue.trim()}
            >
              정답 확인
            </button>
          ) : (
            <button
              type="button"
              className="duo-btn-primary expr-next-btn"
              onClick={handleNext}
            >
              {currentIndex + 1 >= totalCount
                ? "결과 보기 🎉"
                : "다음 표현 →"}
            </button>
          )}
        </form>

        {/* Secondary Helper Row */}
        {!isResolved && (
          <div className="expr-helper-row">
            <button
              type="button"
              className="expr-helper-btn"
              onClick={handleHintClick}
            >
              {nextHintLabel}
            </button>
            <button
              type="button"
              className="expr-helper-btn muted"
              onClick={handleRevealAnswer}
            >
              건너뛰기
            </button>
          </div>
        )}

        {/* Escape hatch in completion screen so user is never trapped */}
        {variant === "completion" && (
          <div className="expr-completion-footer-links">
            <button
              type="button"
              className="expr-text-link-btn"
              onClick={handleShowAllSummary}
            >
              전체 표현 목록 바로 보기
            </button>
            {onFinishBack && (
              <button
                type="button"
                className="expr-text-link-btn"
                onClick={onFinishBack}
              >
                홈으로
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
