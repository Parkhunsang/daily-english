import React, { useState, useMemo } from "react";
import { buildMultiDayExpressionQuiz } from "../utils/expressionQuiz";
import { ExpressionBlankQuiz } from "./ExpressionBlankQuiz";

export function MultiDayExpressionQuizView({
  dayDataList,
  progress = {},
  onBack,
}) {
  const [questionCount, setQuestionCount] = useState(5);
  const [scope, setScope] = useState("all"); // "all" | "studied"
  const [seed, setSeed] = useState(0);

  // Determine which Days have at least 1 completed sentence
  const studiedDaySet = useMemo(() => {
    const set = new Set();
    Object.entries(progress || {}).forEach(([dayKey, sentenceMap]) => {
      if (
        sentenceMap &&
        Object.values(sentenceMap).some((val) => val === true)
      ) {
        set.add(String(dayKey));
      }
    });
    return set;
  }, [progress]);

  const hasStudiedDays = studiedDaySet.size > 0;

  const questions = useMemo(() => {
    // seed is intentionally referenced to allow generating a fresh random batch
    void seed;
    return buildMultiDayExpressionQuiz(dayDataList, questionCount, {
      onlyDays: scope === "studied" && hasStudiedDays ? studiedDaySet : null,
    });
  }, [dayDataList, questionCount, scope, hasStudiedDays, studiedDaySet, seed]);

  const handleChangeCount = (nextCount) => {
    setQuestionCount(nextCount);
    setSeed((s) => s + 1);
  };

  const handleChangeScope = (nextScope) => {
    setScope(nextScope);
    setSeed((s) => s + 1);
  };

  const handleReplayNew = () => {
    setSeed((s) => s + 1);
  };

  return (
    <div className="multi-quiz-layout">
      <div className="multi-quiz-scroll">
        {/* Compact Mobile Filter Bar */}
        <div className="multi-quiz-controls">
          <div className="multi-quiz-control-row">
            <span className="multi-quiz-control-label">출제 개수</span>
            <div className="multi-quiz-pill-group">
              {[5, 7, 10].map((num) => (
                <button
                  key={num}
                  type="button"
                  className={`multi-quiz-pill ${
                    questionCount === num ? "active" : ""
                  }`}
                  onClick={() => handleChangeCount(num)}
                >
                  {num}문제
                </button>
              ))}
            </div>
          </div>

          {hasStudiedDays && (
            <div className="multi-quiz-control-row">
              <span className="multi-quiz-control-label">출제 범위</span>
              <div className="multi-quiz-pill-group">
                <button
                  type="button"
                  className={`multi-quiz-pill ${
                    scope === "all" ? "active" : ""
                  }`}
                  onClick={() => handleChangeScope("all")}
                >
                  전체 Day
                </button>
                <button
                  type="button"
                  className={`multi-quiz-pill ${
                    scope === "studied" ? "active" : ""
                  }`}
                  onClick={() => handleChangeScope("studied")}
                >
                  학습한 Day ({studiedDaySet.size})
                </button>
              </div>
            </div>
          )}
        </div>

        <ExpressionBlankQuiz
          key={`${questionCount}_${scope}_${seed}`}
          questions={questions}
          variant="standalone"
          onFinishBack={onBack}
          onReplayNew={handleReplayNew}
        />
      </div>
    </div>
  );
}
