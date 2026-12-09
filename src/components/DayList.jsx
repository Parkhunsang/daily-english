import React, { useState, useMemo, useEffect, useRef } from "react";

const STEP_DEFS = [
  { key: "preview", ctaLabel: "1단계 대화문 미리보기" },
  { key: "speak", ctaLabel: "2단계 실전 스피킹" },
  { key: "blocks", ctaLabel: "3단계 단어 블록 조립" },
  { key: "review", ctaLabel: "4단계 표현 복습" },
  { key: "test", ctaLabel: "5단계 도전 스피킹" },
];

const STATUS_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "in_progress", label: "진행중" },
  { value: "not_started", label: "미진행" },
  { value: "completed", label: "완료" },
];

function getRepresentativePhrase(dayData) {
  if (dayData.vocabulary && dayData.vocabulary[0]?.phrase) {
    return dayData.vocabulary[0].phrase;
  }
  if (dayData.keyExpression?.en) {
    return dayData.keyExpression.en;
  }
  if (dayData.dialogue && dayData.dialogue[0]?.en) {
    return dayData.dialogue[0].en;
  }
  return dayData.keyExpression?.ko || "오늘의 핵심 표현";
}

export function DayList({
  data,
  onSelectDay,
  onSelectDayStep,
  getDayStepCompletion,
}) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedRangeIndex, setSelectedRangeIndex] = useState(0);
  const dropdownRef = useRef(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handleOutsideClick = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
    };
  }, [dropdownOpen]);

  const enrichedDays = useMemo(() => {
    return data.map((dayData) => {
      const completion = getDayStepCompletion
        ? getDayStepCompletion(dayData)
        : {};
      const completedSteps = STEP_DEFS.filter((step) =>
        Boolean(completion[step.key]),
      ).length;
      const status =
        completedSteps === STEP_DEFS.length
          ? "completed"
          : completedSteps > 0
            ? "in_progress"
            : "not_started";
      const nextStep =
        STEP_DEFS.find((step) => !completion[step.key]) || null;

      return {
        dayData,
        completedSteps,
        status,
        nextStep,
        phrase: getRepresentativePhrase(dayData),
      };
    });
  }, [data, getDayStepCompletion]);

  const totalDays = enrichedDays.length;
  const completedDaysCount = useMemo(
    () => enrichedDays.filter((item) => item.status === "completed").length,
    [enrichedDays],
  );
  const overallPercent =
    totalDays > 0 ? Math.round((completedDaysCount / totalDays) * 100) : 0;

  const recommended = useMemo(() => {
    if (enrichedDays.length === 0) return null;
    const inProgressItem = enrichedDays.find(
      (item) => item.status === "in_progress",
    );
    if (inProgressItem) return inProgressItem;
    const notStartedItem = enrichedDays.find(
      (item) => item.status === "not_started",
    );
    if (notStartedItem) return notStartedItem;
    return enrichedDays[enrichedDays.length - 1];
  }, [enrichedDays]);

  const rangeTabs = useMemo(() => {
    const maxDay = data.reduce(
      (max, item) => Math.max(max, Number(item.day) || 0),
      100,
    );
    const totalChunks = Math.max(5, Math.ceil(maxDay / 20));
    return Array.from({ length: totalChunks }, (_, idx) => {
      const start = idx * 20 + 1;
      const end = (idx + 1) * 20;
      return {
        label: `Day ${start}-${end}`,
        start,
        end,
      };
    });
  }, [data]);

  const activeRange = rangeTabs[selectedRangeIndex] || rangeTabs[0];

  const filteredDays = useMemo(() => {
    return enrichedDays.filter(({ dayData, status }) => {
      const dayNum = Number(dayData.day);
      if (
        activeRange &&
        (dayNum < activeRange.start || dayNum > activeRange.end)
      ) {
        return false;
      }
      if (onlyIncomplete) {
        return status !== "completed";
      }
      if (statusFilter !== "all") {
        return status === statusFilter;
      }
      return true;
    });
  }, [enrichedDays, activeRange, onlyIncomplete, statusFilter]);

  const currentStatusOption =
    STATUS_OPTIONS.find((opt) => opt.value === statusFilter) ||
    STATUS_OPTIONS[0];

  const handleSelectStatus = (value) => {
    setStatusFilter(value);
    setOnlyIncomplete(false);
    setDropdownOpen(false);
  };

  const handleToggleIncomplete = () => {
    setOnlyIncomplete((prev) => {
      const next = !prev;
      if (next) {
        setStatusFilter("all");
      }
      return next;
    });
    setDropdownOpen(false);
  };

  const handleRecommendCtaClick = (event) => {
    event.stopPropagation();
    if (!recommended) return;
    if (recommended.nextStep && onSelectDayStep) {
      onSelectDayStep(recommended.dayData.day, recommended.nextStep.key);
    } else {
      onSelectDay(recommended.dayData.day);
    }
  };

  const recommendedExtraSentences = recommended
    ? Math.max((recommended.dayData.dialogue?.length || 1) - 1, 0)
    : 0;

  const recommendedBadgeText = recommended
    ? recommended.status === "completed"
      ? "5 / 5 완료 ✓"
      : recommended.status === "in_progress"
        ? `${recommended.completedSteps} / 5 진행중`
        : "0 / 5 미진행"
    : "";

  const recommendedCtaText = recommended
    ? recommended.nextStep
      ? `${recommended.nextStep.ctaLabel} ${
          recommended.completedSteps > 0 ? "이어하기" : "시작하기"
        } →`
      : "전체 5단계 다시 보기 →"
    : "";

  return (
    <div className="home-view">
      {/* 1. 100일 챌린지 여정 Progress Bar */}
      <section className="home-journey-section" aria-label="100일 챌린지 여정">
        <div className="home-journey-header">
          <h2 className="home-journey-title">100일 챌린지 여정</h2>
          <div className="home-journey-stats">
            <span>{overallPercent}%</span>
            <span>
              ({completedDaysCount}/{totalDays}일)
            </span>
          </div>
        </div>
        <div
          className="home-journey-bar-track"
          role="progressbar"
          aria-valuenow={overallPercent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="home-journey-bar-fill"
            style={{ width: `${overallPercent}%` }}
          />
        </div>
      </section>

      {/* 2. 오늘의 추천 학습 Glassmorphic Hero Card */}
      {recommended && (
        <section
          className="home-recommend-card"
          onClick={() => onSelectDay(recommended.dayData.day)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelectDay(recommended.dayData.day);
            }
          }}
          aria-label={`오늘의 추천 학습 Day ${recommended.dayData.day} ${recommended.dayData.title}`}
        >
          <div className="home-recommend-top">
            <h2 className="home-recommend-heading">오늘의 추천 학습</h2>
            <span className="home-recommend-status-pill">
              {recommendedBadgeText}
            </span>
          </div>

          <div className="home-recommend-info">
            <div className="home-recommend-day-box">
              <span className="home-recommend-day-label">Day</span>
              <span className="home-recommend-day-num">
                {String(recommended.dayData.day).padStart(2, "0")}
              </span>
            </div>
            <div className="home-recommend-texts">
              <p className="home-recommend-title">
                {recommended.dayData.title}
              </p>
              <p className="home-recommend-sub">
                &ldquo;{recommended.phrase}&rdquo;
                {recommendedExtraSentences > 0
                  ? ` 외 ${recommendedExtraSentences}문장`
                  : ""}
              </p>
            </div>
          </div>

          <div className="home-recommend-segments" aria-hidden="true">
            {STEP_DEFS.map((step, index) => (
              <div
                key={step.key}
                className={`home-recommend-segment ${
                  index < recommended.completedSteps ? "filled" : ""
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            className="home-recommend-cta"
            onClick={handleRecommendCtaClick}
          >
            {recommendedCtaText}
          </button>
        </section>
      )}

      {/* 3. 전체 100일 커리큘럼 Header & Filters */}
      <div className="home-curriculum-header">
        <h2 className="home-curriculum-title">전체 100일 커리큘럼</h2>

        <div className="home-filter-group">
          <div className="home-filter-dropdown-wrap" ref={dropdownRef}>
            <button
              type="button"
              className={`home-filter-chip ${
                !onlyIncomplete && statusFilter !== "all" ? "active" : ""
              }`}
              onClick={() => setDropdownOpen((prev) => !prev)}
              aria-haspopup="listbox"
              aria-expanded={dropdownOpen}
            >
              {currentStatusOption.label} ▾
            </button>

            {dropdownOpen && (
              <div className="home-filter-menu" role="listbox">
                {STATUS_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={
                      !onlyIncomplete && statusFilter === option.value
                    }
                    className={`home-filter-menu-item ${
                      !onlyIncomplete && statusFilter === option.value
                        ? "selected"
                        : ""
                    }`}
                    onClick={() => handleSelectStatus(option.value)}
                  >
                    <span>{option.label}</span>
                    {!onlyIncomplete && statusFilter === option.value && (
                      <span>✓</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            className={`home-filter-chip ${onlyIncomplete ? "active" : ""}`}
            onClick={handleToggleIncomplete}
            aria-pressed={onlyIncomplete}
          >
            미완료만
          </button>
        </div>
      </div>

      {/* 4. Day Range Tabs */}
      <div className="home-range-tabs" role="tablist" aria-label="Day 구간">
        {rangeTabs.map((tab, idx) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            aria-selected={selectedRangeIndex === idx}
            className={`home-range-tab ${
              selectedRangeIndex === idx ? "active" : ""
            }`}
            onClick={() => setSelectedRangeIndex(idx)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 5. Day Curriculum Cards (진행중 / 미진행 / 완료) */}
      <div className="home-day-list">
        {filteredDays.length > 0 ? (
          filteredDays.map(({ dayData, completedSteps, status, phrase }) => {
            const stateClass =
              status === "completed"
                ? "state-completed"
                : status === "in_progress"
                  ? "state-in-progress"
                  : "state-not-started";
            const dayNumStr = String(dayData.day).padStart(2, "0");
            const statusText =
              status === "completed" ? "완료 ✓" : `${completedSteps}/5`;

            return (
              <button
                key={dayData.day}
                type="button"
                className={`home-day-card ${stateClass}`}
                onClick={() => onSelectDay(dayData.day)}
              >
                <div
                  className={`home-day-badge ${
                    dayData.day >= 100 ? "is-triple-digit" : ""
                  }`}
                >
                  <span>Day</span>
                  <span>{dayNumStr}</span>
                </div>

                <div className="home-day-body">
                  <div className="home-day-title">{dayData.title}</div>
                  <div className="home-day-quote">&ldquo;{phrase}&rdquo;</div>
                </div>

                <div className="home-day-progress">
                  <div className="home-day-status-text">{statusText}</div>
                  <div className="home-day-dots" aria-hidden="true">
                    {STEP_DEFS.map((step, index) => (
                      <div
                        key={step.key}
                        className={`home-day-dot ${
                          index < completedSteps ? "filled" : ""
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </button>
            );
          })
        ) : (
          <div className="home-empty-state">
            {onlyIncomplete || statusFilter !== "all"
              ? "선택한 조건에 해당하는 학습이 없어요."
              : `${activeRange?.label || "해당 구간"}에 등록된 학습이 아직 없어요.`}
          </div>
        )}
      </div>
    </div>
  );
}
