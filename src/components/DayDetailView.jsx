import React, { useState, useEffect } from "react";
import backChevronSvg from "../assets/figma/back-chevron.svg";
import speakerBtnSvg from "../assets/figma/speaker-btn.svg";
import { speakSimpleTts, stopSimpleTts } from "../utils/simpleTts";

const STEPS = [
  {
    key: "preview",
    number: 1,
    title: "1단계 · 대화문 미리보기",
    desc: "대화문을 원어민 음성(TTS)으로 듣기",
  },
  {
    key: "speak",
    number: 2,
    title: "2단계 · 실전 스피킹 훈련",
    desc: "상황에 맞춰 대화 세션 따라 말하기",
  },
  {
    key: "blocks",
    number: 3,
    title: "3단계 · 단어 블록 조립",
    desc: "흩어진 단어 블록을 순서대로 조립하기",
  },
  {
    key: "review",
    number: 4,
    title: "4단계 · 표현 빈칸 복습",
    desc: "3단계에서 조립한 핵심 표현 다시 익히기",
  },
  {
    key: "test",
    number: 5,
    title: "5단계 · 도전 스피킹 훈련",
    desc: "힌트 없이 실전처럼 말하기 테스트",
  },
];

export function DayDetailView({
  dayData,
  stepCompletion = {},
  onSelectStep,
  onBack,
}) {
  const [playingLineId, setPlayingLineId] = useState(null);

  useEffect(() => {
    return () => {
      stopSimpleTts();
    };
  }, [dayData?.day]);

  if (!dayData) return null;

  const dialogue = Array.isArray(dayData.dialogue) ? dayData.dialogue : [];
  const previewLines = dialogue.slice(0, 2);
  const completedCount = STEPS.filter((s) => stepCompletion[s.key]).length;
  const nextIncompleteKey =
    STEPS.find((s) => !stepCompletion[s.key])?.key || null;

  const handleSpeakLine = async (line) => {
    setPlayingLineId(line.id);
    await speakSimpleTts(line.en);
    setTimeout(() => {
      setPlayingLineId((prev) => (prev === line.id ? null : prev));
    }, 600);
  };

  const handleBackClick = () => {
    stopSimpleTts();
    if (onBack) onBack();
  };

  const handleStepClick = (stepKey) => {
    stopSimpleTts();
    if (onSelectStep) onSelectStep(stepKey);
  };

  const dayNumStr = String(dayData.day).padStart(2, "0");

  return (
    <div className="detail-page-layout">
      <div className="detail-page-scroll">
        {/* Top Navigation Row */}
        <div className="detail-top-nav">
          <button
            type="button"
            className="detail-back-btn"
            onClick={handleBackClick}
            aria-label="메인으로 돌아가기"
          >
            <img src={backChevronSvg} alt="" width="24" height="24" />
            <span className="detail-top-title">
              Day {dayNumStr} · {dayData.title}
            </span>
          </button>

          <span className="detail-progress-pill">
            {completedCount}/{STEPS.length}
          </span>
        </div>

        {/* Preview Glass Card */}
        <section
          className="detail-preview-card"
          aria-label={`오늘의 ${dialogue.length}문장 미리보기`}
        >
          <div className="detail-preview-header">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M4 14V12C4 7.58172 7.58172 4 12 4C16.4183 4 20 7.58172 20 12V14"
                stroke="#933600"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <rect
                x="3"
                y="13"
                width="4"
                height="7"
                rx="2"
                stroke="#933600"
                strokeWidth="2"
              />
              <rect
                x="17"
                y="13"
                width="4"
                height="7"
                rx="2"
                stroke="#933600"
                strokeWidth="2"
              />
            </svg>
            <span className="detail-preview-heading">
              오늘의 {dialogue.length}문장 미리보기
            </span>
          </div>

          {previewLines.length > 0 && (
            <div className="detail-preview-list">
              {previewLines.map((line) => (
                <div key={line.id} className="detail-preview-item">
                  <div className="detail-preview-texts">
                    <p className="detail-preview-en">&ldquo;{line.en}&rdquo;</p>
                    <p className="detail-preview-ko">{line.ko}</p>
                  </div>
                  <button
                    type="button"
                    className={`detail-speaker-btn ${
                      playingLineId === line.id ? "playing" : ""
                    }`}
                    onClick={() => handleSpeakLine(line)}
                    aria-label={`${line.en} 발음 듣기`}
                    title="발음 듣기"
                  >
                    <img src={speakerBtnSvg} alt="" width="28" height="28" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            className="detail-preview-cta"
            onClick={() => handleStepClick("preview")}
          >
            <span>대화문 미리보기</span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M5 12H19M19 12L13 6M19 12L13 18"
                stroke="#d96b27"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </section>

        {/* Training Step Selector */}
        <div className="detail-steps-header">
          <h2 className="detail-steps-title">훈련 단계 선택</h2>
          <span className="detail-steps-subtitle">
            원하는 단계부터 자유롭게 시작
          </span>
        </div>

        <div className="detail-step-list">
          {STEPS.map((step) => {
            const isDone = Boolean(stepCompletion[step.key]);
            const isCurrent = !isDone && step.key === nextIncompleteKey;
            const stateClass = isDone
              ? "state-completed"
              : isCurrent
                ? "state-current"
                : "state-pending";

            return (
              <button
                key={step.key}
                type="button"
                className={`detail-step-card ${stateClass}`}
                onClick={() => handleStepClick(step.key)}
              >
                <div className="detail-step-badge">
                  {isDone ? "✓" : step.number}
                </div>

                <div className="detail-step-body">
                  <div className="detail-step-title">{step.title}</div>
                  <div className="detail-step-desc">{step.desc}</div>
                </div>

                <div className="detail-step-action">
                  {isDone ? (
                    <span>완료</span>
                  ) : isCurrent ? (
                    <>
                      <span>{completedCount > 0 ? "이어하기" : "시작하기"}</span>
                      <span>→</span>
                    </>
                  ) : (
                    <span>시작 &gt;</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
