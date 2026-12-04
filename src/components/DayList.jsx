import React from "react";

export function DayList({
  data,
  onSelectDay,
  onOpenExpressionQuiz,
  progress,
  medals = {},
}) {
  // Calculate total sentences, completed sentences, and total expressions
  let totalSentences = 0;
  let totalCompleted = 0;
  let totalExpressions = 0;

  data.forEach((dayData) => {
    const dayProgress = progress[dayData.day] || {};
    totalSentences += dayData.dialogue.length;
    totalExpressions += Array.isArray(dayData.vocabulary)
      ? dayData.vocabulary.length
      : 0;
    
    // Count how many sentences are correct in this day
    const completedInDay = Object.values(dayProgress).filter(val => val === true).length;
    totalCompleted += completedInDay;
  });

  const overallPercent = totalSentences > 0 
    ? Math.round((totalCompleted / totalSentences) * 100) 
    : 0;

  return (
    <div className="day-list-view">
      <div className="home-progress-section">
        <div className="progress-header">
          <span className="progress-title">전체 학습 달성도</span>
          <span className="progress-pct">{overallPercent}%</span>
        </div>
        <div className="progress-bar-bg">
          <div 
            className="progress-bar-fill" 
            style={{ width: `${overallPercent}%` }}
          />
        </div>
      </div>

      {onOpenExpressionQuiz && totalExpressions > 0 && (
        <button
          type="button"
          className="home-expr-quiz-card"
          onClick={onOpenExpressionQuiz}
        >
          <div className="home-expr-quiz-icon">✍️</div>
          <div className="home-expr-quiz-text">
            <div className="home-expr-quiz-title-row">
              <span className="home-expr-quiz-title">핵심 표현 빈칸 퀴즈</span>
              <span className="home-expr-quiz-badge">5~10문제</span>
            </div>
            <p className="home-expr-quiz-desc">
              여러 Day에서 핵심 표현을 뽑아 빈칸 타이핑으로 복습해요 ({totalExpressions}개 보유)
            </p>
          </div>
          <span className="home-expr-quiz-arrow">›</span>
        </button>
      )}

      <div className="day-grid">
        {data.map((dayData) => {
          const dayProgress = progress[dayData.day] || {};
          const totalInDay = dayData.dialogue.length;
          const completedInDay = Object.values(dayProgress).filter(val => val === true).length;
          const percent = totalInDay > 0 ? Math.round((completedInDay / totalInDay) * 100) : 0;
          
          return (
            <div 
              key={dayData.day} 
              className="day-card"
              onClick={() => onSelectDay(dayData.day)}
            >
              <div className="day-header">
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <span className="day-number">Day {String(dayData.day).padStart(3, "0")}</span>
                  {medals[dayData.day] && (
                    <span 
                      className="day-medal-badge" 
                      title={medals[dayData.day] === "gold" ? "금메달 합격" : medals[dayData.day] === "silver" ? "은메달 합격" : "동메달 합격"}
                      style={{ fontSize: "14px", display: "inline-block", transformOrigin: "bottom center" }}
                    >
                      {medals[dayData.day] === "gold" ? "🥇" : medals[dayData.day] === "silver" ? "🥈" : "🥉"}
                    </span>
                  )}
                </div>
                <span className={`day-progress-badge ${percent === 100 ? "completed" : ""}`}>
                  {percent === 100 ? "완료" : `${percent}%`}
                </span>
              </div>
              <h2 className="day-title">{dayData.title}</h2>
              <div className="day-key-expr">
                <div className="key-label">오늘의 핵심 표현</div>
                <div className="key-text">
                  {dayData.keyExpression?.ko || (dayData.vocabulary && dayData.vocabulary[0] ? `"${dayData.vocabulary[0].phrase}"` : "오늘의 학습")}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
