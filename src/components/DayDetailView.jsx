import React from "react";

const STEPS = [
  {
    key: "preview",
    number: 1,
    icon: "📖",
    title: "대화문 미리보기",
    desc: "전체 대화 스크립트를 읽고 원어민 발음(TTS)을 들어봐요.",
    accent: "#6366F1",
  },
  {
    key: "speak",
    number: 2,
    icon: "🎙️",
    title: "실전 스피킹 훈련",
    desc: "한 문장씩 영어로 말하며 발음 정확도를 훈련해요.",
    accent: "#00C897",
  },
  {
    key: "blocks",
    number: 3,
    icon: "🧩",
    title: "단어 블록 조립",
    desc: "대화 문장을 단어 블록으로 순서대로 조립해 봐요.",
    accent: "#7C3AED",
  },
  {
    key: "review",
    number: 4,
    icon: "✍️",
    title: "표현 복습",
    desc: "한글 뜻을 보고 핵심 표현 빈칸을 타이핑해 맞춰요.",
    accent: "#EC4899",
  },
  {
    key: "test",
    number: 5,
    icon: "🏆",
    title: "도전 스피킹 훈련",
    desc: "힌트 없이 하트 3개로 실력을 검증해요.",
    accent: "#FF9500",
  },
];

export function DayDetailView({
  dayData,
  stepCompletion = {},
  medal = null,
  onSelectStep,
}) {
  if (!dayData) return null;

  const completedCount = STEPS.filter((s) => stepCompletion[s.key]).length;
  const progressPct = Math.round((completedCount / STEPS.length) * 100);
  const firstVocab = dayData.vocabulary?.[0];

  return (
    <div className="day-detail-layout">
      <div className="day-detail-scroll">
        {/* Hero / Summary Card */}
        <div className="day-detail-hero">
          <div className="day-detail-hero-top">
            <span className="day-detail-badge">
              DAY {String(dayData.day).padStart(3, "0")}
            </span>
            {medal && (
              <span className="day-detail-medal">
                {medal === "gold"
                  ? "🥇 금메달"
                  : medal === "silver"
                    ? "🥈 은메달"
                    : "🥉 동메달"}
              </span>
            )}
          </div>

          <h1 className="day-detail-title">{dayData.title}</h1>

          {firstVocab && (
            <div className="day-detail-key-expr">
              <span className="label">대표 표현</span>
              <p>
                "{firstVocab.phrase}"{" "}
                <span className="meaning">({firstVocab.meaning})</span>
              </p>
            </div>
          )}

          <div className="day-detail-progress-wrap">
            <div className="day-detail-progress-header">
              <span>단계별 학습 현황</span>
              <span className="count">
                {completedCount} / {STEPS.length} 완료 ({progressPct}%)
              </span>
            </div>
            <div className="day-detail-progress-bg">
              <div
                className="day-detail-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* 5 Independent Step Cards */}
        <div className="day-step-list">
          {STEPS.map((step) => {
            const isDone = Boolean(stepCompletion[step.key]);
            return (
              <button
                key={step.key}
                type="button"
                className={`day-step-card ${isDone ? "completed" : ""}`}
                onClick={() => onSelectStep(step.key)}
              >
                <div
                  className="day-step-icon-box"
                  style={{
                    background: isDone
                      ? "var(--success-light)"
                      : `${step.accent}15`,
                    color: isDone ? "var(--success-color)" : step.accent,
                  }}
                >
                  <span>{step.icon}</span>
                </div>

                <div className="day-step-body">
                  <div className="day-step-meta">
                    <span
                      className="day-step-num"
                      style={{ color: step.accent }}
                    >
                      STEP {step.number}
                    </span>
                    {isDone && (
                      <span className="day-step-done-badge">✓ 완료</span>
                    )}
                  </div>
                  <div className="day-step-title">{step.title}</div>
                  <div className="day-step-desc">{step.desc}</div>
                </div>

                <div className="day-step-arrow">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M9 6L15 12L9 18"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
