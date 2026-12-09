import React, { useState, useEffect, useRef, useCallback } from "react";
import SplashScreen from "./components/SplashScreen";
import { DAILY_DATA } from "./data";
import { DayList } from "./components/DayList";
import { DayDetailView } from "./components/DayDetailView";
import { DayPractice } from "./components/DayPractice";
import { WordBlockQuiz } from "./components/WordBlockQuiz";
import { ExpressionBlankQuiz } from "./components/ExpressionBlankQuiz";
import { MultiDayExpressionQuizView } from "./components/MultiDayExpressionQuizView";
import { buildDayExpressionQuestions } from "./utils/expressionQuiz";
import { syncEventToScheduler } from "./utils/schedulerSync";
import logoSourceImg from "./assets/figma/logo-source.png";
import settingsIconSvg from "./assets/figma/settings.svg";
import blob1Svg from "./assets/figma/blob-1.svg";
import blob2Svg from "./assets/figma/blob-2.svg";

const SCHEDULER_SYNCED_DAYS_KEY = "daily_english_scheduler_synced_days";
const STEP_PROGRESS_KEY = "daily_english_step_progress";

const getLocalDateStr = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const hasSyncedDayOnDate = (dateStr, dayNum) => {
  try {
    const raw = localStorage.getItem(SCHEDULER_SYNCED_DAYS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const list = parsed?.[dateStr];
    return Array.isArray(list) && list.includes(String(dayNum));
  } catch {
    return false;
  }
};

const markDaySyncedOnDate = (dateStr, dayNum) => {
  try {
    const raw = localStorage.getItem(SCHEDULER_SYNCED_DAYS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const existing = Array.isArray(parsed?.[dateStr]) ? parsed[dateStr] : [];
    const dayStr = String(dayNum);
    if (!existing.includes(dayStr)) {
      // Keep only today's entry to avoid unbounded localStorage growth
      const next = { [dateStr]: [...existing, dayStr] };
      localStorage.setItem(SCHEDULER_SYNCED_DAYS_KEY, JSON.stringify(next));
    }
  } catch (e) {
    console.warn("Failed to save synced day record", e);
  }
};

// Helper functions to safely obfuscate API keys in localStorage
const encodeKey = (str) => {
  if (!str) return "";
  return btoa(encodeURIComponent(str).split("").reverse().join(""));
};

const decodeKey = (str) => {
  if (!str) return "";
  try {
    const decoded = atob(str).split("").reverse().join("");
    return decodeURIComponent(decoded);
  } catch (e) {
    return str; // Fallback for pre-existing plain text values
  }
};

function App() {
  const [dayDataList, setDayDataList] = useState(DAILY_DATA);
  const [activeDay, setActiveDay] = useState(null);
  const [activeStep, setActiveStep] = useState(null); // null | "preview" | "speak" | "blocks" | "review" | "test"
  const [showExpressionQuiz, setShowExpressionQuiz] = useState(false);
  const [progress, setProgress] = useState({});
  const [stepProgress, setStepProgress] = useState({});
  const [showSettings, setShowSettings] = useState(false);
  const [medals, setMedals] = useState({});
  const [sensitivity, setSensitivity] = useState(70);
  const [streak, setStreak] = useState(0);
  const [firstTrainingCompleted, setFirstTrainingCompleted] = useState({});
  const [supabaseUrl, setSupabaseUrl] = useState("");
  const [supabaseKey, setSupabaseKey] = useState("");
  const [syncEnabled, setSyncEnabled] = useState(false);
  const [preferredAi, setPreferredAi] = useState("chatgpt");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [practiceStartTime, setPracticeStartTime] = useState(null);
  const [isSplashLoading, setIsSplashLoading] = useState(true);
  const [showSplash, setShowSplash] = useState(true);
  const lastSyncTimeRef = useRef(0);
  const syncInFlightRef = useRef(new Set());

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsSplashLoading(false);
    }, 2000); // 스플래시 화면 표시 시간 (ms)
    return () => clearTimeout(timer);
  }, []);

  const handleSplashFinish = useCallback(() => {
    setShowSplash(false);
  }, []);

  // Load progress, custom dialogues, medals, sensitivity, and streak from LocalStorage on mount
  useEffect(() => {
    try {
      const storedProgress = localStorage.getItem("daily_english_progress");
      if (storedProgress) {
        setProgress(JSON.parse(storedProgress));
      }
      const storedStepProgress = localStorage.getItem(STEP_PROGRESS_KEY);
      if (storedStepProgress) {
        setStepProgress(JSON.parse(storedStepProgress));
      }
      const storedFirstTraining = localStorage.getItem(
        "daily_english_first_training_completed",
      );
      if (storedFirstTraining) {
        setFirstTrainingCompleted(JSON.parse(storedFirstTraining));
      }
      const storedCustomData = localStorage.getItem(
        "daily_english_custom_dialogues",
      );
      if (storedCustomData) {
        const parsedCustom = JSON.parse(storedCustomData);
        const customDays = new Set(parsedCustom.map((d) => d.day));
        const missingFromDefault = DAILY_DATA.filter(
          (d) => !customDays.has(d.day),
        );
        if (missingFromDefault.length > 0) {
          const merged = [...parsedCustom, ...missingFromDefault].sort(
            (a, b) => a.day - b.day,
          );
          setDayDataList(merged);
          localStorage.setItem(
            "daily_english_custom_dialogues",
            JSON.stringify(merged),
          );
        } else {
          setDayDataList(parsedCustom);
        }
      }
      const storedMedals = localStorage.getItem("daily_english_medals");
      if (storedMedals) {
        setMedals(JSON.parse(storedMedals));
      }
      const storedSensitivity = localStorage.getItem(
        "daily_english_sensitivity",
      );
      if (storedSensitivity) {
        setSensitivity(parseInt(storedSensitivity, 10));
      }
      const storedStreak = localStorage.getItem("daily_english_streak");
      if (storedStreak) {
        setStreak(parseInt(storedStreak, 10));
      }
      const envUrl = import.meta.env.VITE_SUPABASE_URL || "";
      const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
      const envGeminiKey = import.meta.env.VITE_GEMINI_API_KEY || "";

      const storedUrl =
        localStorage.getItem("daily_english_supabase_url") || envUrl;
      if (storedUrl) {
        setSupabaseUrl(storedUrl);
      }
      const storedKey =
        localStorage.getItem("daily_english_supabase_key") || envKey;
      if (storedKey) {
        setSupabaseKey(storedKey);
      }
      const storedSync = localStorage.getItem(
        "daily_english_supabase_sync_enabled",
      );
      if (storedSync !== null) {
        setSyncEnabled(storedSync === "true");
      } else if (storedUrl && storedKey) {
        setSyncEnabled(true); // Default to automatic sync enabled
      }

      const storedPreferredAi = localStorage.getItem(
        "daily_english_preferred_ai",
      );
      if (storedPreferredAi) {
        setPreferredAi(storedPreferredAi);
      }
      const storedGeminiKey = localStorage.getItem("daily_english_gemini_key");
      if (storedGeminiKey) {
        setGeminiApiKey(decodeKey(storedGeminiKey));
      } else if (envGeminiKey) {
        setGeminiApiKey(envGeminiKey);
      }
    } catch (e) {
      console.error("Failed to load data from localStorage", e);
    }
  }, []);

  const handleSupabaseUrlChange = (val) => {
    setSupabaseUrl(val);
    localStorage.setItem("daily_english_supabase_url", val);
  };

  const handleSupabaseKeyChange = (val) => {
    setSupabaseKey(val);
    localStorage.setItem("daily_english_supabase_key", val);
  };

  const handleSyncEnabledChange = (val) => {
    setSyncEnabled(val);
    localStorage.setItem("daily_english_supabase_sync_enabled", String(val));
  };

  const handleTestSchedulerSync = async () => {
    if (!syncEnabled) {
      alert("⚠️ 먼저 'Supabase 클라우드 연동' 스위치를 활성화(체크)해 주세요.");
      return;
    }
    if (!supabaseUrl || !supabaseKey) {
      alert("⚠️ Supabase URL과 Publishable Key를 먼저 입력해 주세요.");
      return;
    }
    const testDay = activeDay || 14;
    const testTitle =
      dayDataList.find((d) => String(d.day) === String(testDay))?.title ||
      "스케줄러 연동 테스트";
    const res = await syncEventToScheduler(
      testDay,
      testTitle,
      supabaseUrl,
      supabaseKey,
      new Date(Date.now() - 10 * 60 * 1000),
      new Date(),
      { skipDuplicateCheck: true },
    );
    if (res.success) {
      alert(
        `✅ Supabase 연동 테스트 성공!\n\nDaily-schedule DB(scheduler_events)에 Day ${testDay} (${testTitle}) 이벤트가 정상 추가되었습니다.`,
      );
    } else {
      alert(`❌ Supabase 연동 테스트 실패!\n\n오류 원인: ${res.error}`);
    }
  };

  const handlePreferredAiChange = (val) => {
    setPreferredAi(val);
    localStorage.setItem("daily_english_preferred_ai", val);
  };

  const handleGeminiKeyChange = (val) => {
    setGeminiApiKey(val);
    localStorage.setItem("daily_english_gemini_key", encodeKey(val));
  };

  // Save progress to LocalStorage when it changes
  const handleMarkSentenceCorrect = (dayNum, sentenceId, isCorrect) => {
    setProgress((prevProgress) => {
      const dayProgress = prevProgress[dayNum] || {};
      const updatedDayProgress = {
        ...dayProgress,
        [sentenceId]: isCorrect,
      };

      const newProgress = {
        ...prevProgress,
        [dayNum]: updatedDayProgress,
      };

      try {
        localStorage.setItem(
          "daily_english_progress",
          JSON.stringify(newProgress),
        );
      } catch (e) {
        console.error("Failed to save progress to localStorage", e);
      }

      return newProgress;
    });
  };

  const handleMarkStepComplete = useCallback((dayNum, stepKey) => {
    setStepProgress((prev) => {
      const daySteps = prev[dayNum] || {};
      if (daySteps[stepKey]) return prev;
      const updated = {
        ...prev,
        [dayNum]: {
          ...daySteps,
          [stepKey]: true,
        },
      };
      try {
        localStorage.setItem(STEP_PROGRESS_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error("Failed to save step progress to localStorage", e);
      }
      return updated;
    });
  }, []);

  // Save earned test medals (Gold > Silver > Bronze priority)
  const handleSaveMedal = (dayNum, medalType) => {
    setMedals((prevMedals) => {
      const existingMedal = prevMedals[dayNum];
      const medalWeight = { gold: 3, silver: 2, bronze: 1 };

      if (
        existingMedal &&
        medalWeight[existingMedal] >= medalWeight[medalType]
      ) {
        return prevMedals; // Keep the higher medal
      }

      const newMedals = {
        ...prevMedals,
        [dayNum]: medalType,
      };

      try {
        localStorage.setItem("daily_english_medals", JSON.stringify(newMedals));
      } catch (e) {
        console.error("Failed to save medals to localStorage", e);
      }

      return newMedals;
    });
  };

  const handleSensitivityChange = (val) => {
    setSensitivity(val);
    localStorage.setItem("daily_english_sensitivity", val);
  };

  // Streak counter & once-per-day-per-Day scheduler sync tracking
  const handleDayCompleted = (dayNum, dayTitle) => {
    // Strict Guard: Ignore completion triggers for days that do not match current activeDay
    if (!activeDay || String(dayNum) !== String(activeDay)) {
      console.log(
        `Ignored handleDayCompleted for day ${dayNum} because activeDay is currently ${activeDay}.`,
      );
      return;
    }

    const now = Date.now();
    // Guard against duplicate triggers within 5 seconds
    if (now - lastSyncTimeRef.current < 5000) {
      console.log(
        "Ignored duplicate handleDayCompleted trigger within 5 seconds.",
      );
      return;
    }
    lastSyncTimeRef.current = now;

    const end = new Date();
    const todayStr = getLocalDateStr(end);
    const syncKey = `${todayStr}:${dayNum}`;
    const lastCompleteDate = localStorage.getItem(
      "daily_english_last_complete_date",
    );

    // Always mark first training completed for this Day
    setFirstTrainingCompleted((prev) => {
      if (prev[dayNum]) return prev;
      const updated = { ...prev, [dayNum]: true };
      localStorage.setItem(
        "daily_english_first_training_completed",
        JSON.stringify(updated),
      );
      return updated;
    });

    // Trigger Scheduler Sync at most ONCE per Day on the same calendar date
    if (syncEnabled) {
      if (
        hasSyncedDayOnDate(todayStr, dayNum) ||
        syncInFlightRef.current.has(syncKey)
      ) {
        console.log(
          `Day ${dayNum}은(는) 오늘(${todayStr}) 이미 스케줄러에 등록되어 중복 등록을 건너뜁니다.`,
        );
      } else {
        syncInFlightRef.current.add(syncKey);
        const title =
          dayTitle ||
          dayDataList.find((d) => String(d.day) === String(dayNum))?.title ||
          "영어 회화";
        const start =
          practiceStartTime || new Date(Date.now() - 20 * 60 * 1000); // 20m fallback
        syncEventToScheduler(
          dayNum,
          title,
          supabaseUrl,
          supabaseKey,
          start,
          end,
        )
          .then((res) => {
            if (res.success) {
              markDaySyncedOnDate(todayStr, dayNum);
              if (!res.alreadyExists) {
                console.log("스케줄러 연동 성공!");
                alert(
                  `📅 Daily-schedule에 오늘의 학습(Day ${dayNum} - ${title})이 성공적으로 등록되었습니다!`,
                );
              } else {
                console.log(`Day ${dayNum} 이미 DB에 등록됨 (중복 알림 생략)`);
              }
            } else {
              console.warn("스케줄러 연동 실패:", res.error);
              alert(
                `⚠️ Daily-schedule 연동 실패:\n${res.error}\n\n설정(⚙️) 메뉴에서 Supabase URL과 Key를 확인해 주세요.`,
              );
            }
          })
          .finally(() => {
            syncInFlightRef.current.delete(syncKey);
          });
      }
    } else {
      console.log(
        "Supabase 연동이 비활성화 상태입니다. (설정에서 활성화 필요)",
      );
    }

    if (lastCompleteDate === todayStr) {
      return; // Streak already updated today
    }

    let newStreak = streak;
    if (lastCompleteDate) {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = getLocalDateStr(yesterday);

      if (lastCompleteDate === yesterdayStr) {
        newStreak += 1;
      } else {
        newStreak = 1; // Streak broken, reset
      }
    } else {
      newStreak = 1; // First time complete
    }

    setStreak(newStreak);
    localStorage.setItem("daily_english_streak", newStreak);
    localStorage.setItem("daily_english_last_complete_date", todayStr);
  };

  const handleImportJSON = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);

        if (!Array.isArray(parsed)) {
          throw new Error(
            "데이터 형식이 올바르지 않습니다. (배열 형태여야 함)",
          );
        }
        if (
          parsed.length > 0 &&
          (!parsed[0].day || !parsed[0].title || !parsed[0].dialogue)
        ) {
          throw new Error(
            "필수 학습 속성(day, title, dialogue)이 누락되었습니다.",
          );
        }

        const isAppend = window.confirm(
          `불러온 대본(${parsed.length}일치)을 기존 대본 뒤에 '누적 추가'하시겠습니까?\n\n` +
            `• [확인] : 기존 대본 유지 + 이어서 누적 추가 (Day 11, 12...)\n` +
            `• [취소] : 기존 대본 전체 삭제 후 새로 교체`,
        );

        let newList;
        if (isAppend) {
          const maxDay = dayDataList.reduce(
            (max, d) => Math.max(max, d.day || 0),
            0,
          );
          const reindexed = parsed.map((item, idx) => ({
            ...item,
            day: maxDay + idx + 1,
          }));
          newList = [...dayDataList, ...reindexed];
        } else {
          newList = parsed;
          localStorage.removeItem("daily_english_progress");
          localStorage.removeItem(STEP_PROGRESS_KEY);
          localStorage.removeItem("daily_english_first_training_completed");
          localStorage.removeItem("daily_english_medals");
          localStorage.removeItem("daily_english_streak");
          localStorage.removeItem("daily_english_last_complete_date");
          localStorage.removeItem(SCHEDULER_SYNCED_DAYS_KEY);
          setProgress({});
          setStepProgress({});
          setFirstTrainingCompleted({});
          setMedals({});
          setStreak(0);
        }

        localStorage.setItem(
          "daily_english_custom_dialogues",
          JSON.stringify(newList),
        );
        setDayDataList(newList);

        alert(
          `총 ${newList.length}일치의 대본 데이터가 설정되었습니다! (${isAppend ? "누적 추가 완료" : "새로 교체 완료"})`,
        );
        setShowSettings(false);
      } catch (err) {
        alert(`불러오기 실패: ${err.message}`);
      }
    };
    reader.readAsText(file);
    event.target.value = "";
  };

  const handleExportJSON = () => {
    try {
      const dataStr =
        "data:text/json;charset=utf-8," +
        encodeURIComponent(JSON.stringify(dayDataList, null, 2));
      const downloadAnchor = document.createElement("a");
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", "daily_english_dialogues.json");
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    } catch (e) {
      alert("대본 내보내기에 실패했습니다.");
    }
  };

  const handleResetDefaultData = () => {
    if (
      window.confirm(
        "현재 설정된 대본을 모두 지우고, 기본 10일치 일상 대본으로 복원하시겠습니까?\n(진행률, 시험 메달 및 스트릭 기록도 함께 초기화됩니다.)",
      )
    ) {
      localStorage.removeItem("daily_english_custom_dialogues");
      localStorage.removeItem("daily_english_progress");
      localStorage.removeItem(STEP_PROGRESS_KEY);
      localStorage.removeItem("daily_english_first_training_completed");
      localStorage.removeItem("daily_english_medals");
      localStorage.removeItem("daily_english_streak");
      localStorage.removeItem("daily_english_last_complete_date");
      localStorage.removeItem(SCHEDULER_SYNCED_DAYS_KEY);
      setDayDataList(DAILY_DATA);
      setProgress({});
      setStepProgress({});
      setFirstTrainingCompleted({});
      setMedals({});
      setStreak(0);
      alert("기본 대본으로 복원이 완료되었습니다.");
      setShowSettings(false);
    }
  };

  const displayedDayData = activeDay
    ? dayDataList.find((d) => d.day === activeDay)
    : null;

  // Merge explicit stepProgress with legacy progress/medals so existing users see accurate checks
  const getDayStepCompletion = useCallback(
    (dayData) => {
      if (!dayData) return {};
      const saved = stepProgress[dayData.day] || {};
      const dayProg = progress[dayData.day] || {};
      const allDialogueDone =
        Array.isArray(dayData.dialogue) &&
        dayData.dialogue.length > 0 &&
        dayData.dialogue.every((line) => dayProg[line.id] === true);
      return {
        preview: Boolean(saved.preview),
        speak: Boolean(saved.speak || allDialogueDone),
        blocks: Boolean(saved.blocks),
        review: Boolean(saved.review),
        test: Boolean(saved.test || medals[dayData.day]),
      };
    },
    [stepProgress, progress, medals],
  );

  const STEP_TITLES = {
    preview: "1단계 · 대화문 미리보기",
    speak: "2단계 · 실전 스피킹 훈련",
    blocks: "3단계 · 단어 블록 조립",
    review: "4단계 · 표현 복습",
    test: "5단계 · 도전 스피킹 훈련 🏆",
  };

  const isSlideTwoActive = Boolean(activeDay || showExpressionQuiz);

  return (
    <div className={`app-container ${!isSlideTwoActive ? "is-home" : ""}`}>
      {showSplash && (
        <SplashScreen
          isLoading={isSplashLoading}
          onFinish={handleSplashFinish}
        />
      )}
      {!isSlideTwoActive && (
        <div className="home-ambient-layer" aria-hidden="true">
          <div className="home-blob-1">
            <img src={blob1Svg} alt="" width="440" height="440" />
          </div>
          <div className="home-blob-2">
            <img src={blob2Svg} alt="" width="460" height="460" />
          </div>
        </div>
      )}
      {/* Navigation Header */}
      <header className={`nav-header ${!isSlideTwoActive ? "nav-header--home" : ""}`}>
        {activeDay && displayedDayData ? (
          <>
            <button
              className="back-button"
              onClick={() => {
                if (activeStep) {
                  setActiveStep(null);
                } else {
                  setActiveDay(null);
                }
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M15.41 16.59L10.83 12L15.41 7.41L14 6L8 12L14 18L15.41 16.59Z"
                  fill="currentColor"
                />
              </svg>
              {activeStep ? "단계 목록" : "뒤로"}
            </button>
            <span
              className="nav-title"
              style={{ fontSize: "15px", fontWeight: "700" }}
            >
              {activeStep
                ? STEP_TITLES[activeStep]
                : `Day ${displayedDayData.day} - ${displayedDayData.title}`}
            </span>
          </>
        ) : showExpressionQuiz ? (
          <>
            <button
              className="back-button"
              onClick={() => setShowExpressionQuiz(false)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M15.41 16.59L10.83 12L15.41 7.41L14 6L8 12L14 18L15.41 16.59Z"
                  fill="currentColor"
                />
              </svg>
              뒤로
            </button>
            <span
              className="nav-title"
              style={{ fontSize: "15px", fontWeight: "700" }}
            >
              핵심 표현 빈칸 퀴즈 ✍️
            </span>
          </>
        ) : (
          <div className="home-header-inner">
            <div className="home-logo-lockup" aria-label="Hunsanglingo">
              <div className="home-logo-symbol">
                <img src={logoSourceImg} alt="" />
              </div>
              <div className="home-logo-wordmark">
                <img src={logoSourceImg} alt="Hunsanglingo" />
              </div>
            </div>

            <button
              type="button"
              className="home-settings-btn"
              onClick={() => setShowSettings(true)}
              title="설정 및 대본 가져오기"
              aria-label="설정 열기"
            >
              <img src={settingsIconSvg} alt="" width="24" height="24" />
            </button>
          </div>
        )}
      </header>

      {/* Main Content Area with Sliding Transition */}
      <main
        className={`main-content ${isSlideTwoActive ? "practice-mode" : ""}`}
        style={{ padding: 0 }}
      >
        <div className="app-slider-container">
          <div className="app-slider">
            {/* Slide 1: Day List Dashboard */}
            <div
              className="app-slide dashboard-slide dashboard-slide--home"
              style={{
                transform: isSlideTwoActive
                  ? "translateX(-100%)"
                  : "translateX(0%)",
              }}
            >
              <DayList
                data={dayDataList}
                onSelectDay={(dayNum) => {
                  setShowExpressionQuiz(false);
                  setActiveDay(dayNum);
                  setActiveStep(null);
                  setPracticeStartTime(new Date());
                }}
                onSelectDayStep={(dayNum, stepKey) => {
                  setShowExpressionQuiz(false);
                  setActiveDay(dayNum);
                  setActiveStep(stepKey);
                  setPracticeStartTime(new Date());
                }}
                getDayStepCompletion={getDayStepCompletion}
              />
            </div>

            {/* Slide 2: Day Detail (5 Steps), Step View, or Multi-Day Expression Quiz */}
            <div
              className="app-slide practice-slide"
              style={{
                transform: isSlideTwoActive
                  ? "translateX(0%)"
                  : "translateX(100%)",
              }}
            >
              {displayedDayData ? (
                !activeStep ? (
                  <DayDetailView
                    dayData={displayedDayData}
                    stepCompletion={getDayStepCompletion(displayedDayData)}
                    medal={medals[displayedDayData.day] || null}
                    onSelectStep={(stepKey) => {
                      setPracticeStartTime(new Date());
                      setActiveStep(stepKey);
                    }}
                  />
                ) : activeStep === "blocks" ? (
                  <WordBlockQuiz
                    key={`blocks_${displayedDayData.day}`}
                    dayData={displayedDayData}
                    onComplete={() =>
                      handleMarkStepComplete(displayedDayData.day, "blocks")
                    }
                    onBack={() => setActiveStep(null)}
                  />
                ) : activeStep === "review" ? (
                  <div className="multi-quiz-layout">
                    <div className="multi-quiz-scroll">
                      <ExpressionBlankQuiz
                        key={`review_${displayedDayData.day}`}
                        questions={buildDayExpressionQuestions(displayedDayData)}
                        variant="completion"
                        dayData={displayedDayData}
                        onComplete={() =>
                          handleMarkStepComplete(displayedDayData.day, "review")
                        }
                        onFinishBack={() => setActiveStep(null)}
                        finishBackLabel="Day 상세로 돌아가기"
                        quizTitle="4단계 · 표현 복습"
                        quizSubtitle="한글 뜻을 보고 영어 문장의 빈칸을 채워보세요!"
                      />
                    </div>
                  </div>
                ) : (
                  <DayPractice
                    key={`${displayedDayData.day}_${activeStep}`}
                    dayData={displayedDayData}
                    progress={progress}
                    onMarkSentenceCorrect={handleMarkSentenceCorrect}
                    onBack={() => setActiveStep(null)}
                    mode={activeStep}
                    onSwitchToSpeak={() => setActiveStep("speak")}
                    onSaveMedal={handleSaveMedal}
                    passingThreshold={sensitivity}
                    onDayCompleted={handleDayCompleted}
                    onStepComplete={(stepKey) =>
                      handleMarkStepComplete(displayedDayData.day, stepKey)
                    }
                    preferredAi={preferredAi}
                    geminiApiKey={geminiApiKey}
                    isFirstCompleted={
                      !!firstTrainingCompleted[displayedDayData.day]
                    }
                  />
                )
              ) : showExpressionQuiz ? (
                <MultiDayExpressionQuizView
                  dayDataList={dayDataList}
                  progress={progress}
                  onBack={() => setShowExpressionQuiz(false)}
                />
              ) : null}
            </div>
          </div>
        </div>
      </main>

      {/* Settings Bottom Sheet Backdrop */}
      {showSettings && (
        <div
          className="duo-sheet-backdrop"
          onClick={() => setShowSettings(false)}
        />
      )}

      {/* Settings Bottom Sheet Panel */}
      <div
        className={`duo-bottom-sheet ${showSettings ? "open" : ""}`}
        style={{ paddingBottom: "calc(var(--safe-bottom) + 30px)" }}
      >
        <div className="duo-sheet-handle"></div>
        <div className="duo-sheet-header">
          <span className="duo-sheet-day">SETTINGS</span>
          <h3 className="duo-sheet-title">학습 설정 및 관리</h3>
        </div>

        <div
          className="duo-settings-description"
          style={{
            fontSize: "12px",
            color: "var(--text-muted)",
            textAlign: "center",
            lineHeight: "1.45",
          }}
        >
          개인 소장 중인 대본 파일(JSON)을 불러와 공부하거나,
          <br />
          공유용 대본 데이터를 백업 및 리셋할 수 있습니다.
        </div>

        <div
          className="sensitivity-control-panel"
          style={{
            padding: "16px",
            background: "#F2F2F7",
            borderRadius: "20px",
            margin: "16px 0",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "8px",
            }}
          >
            <span
              style={{
                fontSize: "13px",
                fontWeight: "750",
                color: "var(--text-primary)",
              }}
            >
              🎙️ 발음 채점 민감도 (통과 기준)
            </span>
            <span
              style={{
                fontSize: "13px",
                fontWeight: "800",
                color: "var(--accent-color)",
              }}
            >
              {sensitivity}%{" "}
              {sensitivity === 60
                ? "(너그럽게)"
                : sensitivity === 70
                  ? "(보통)"
                  : "(엄격하게)"}
            </span>
          </div>

          <div
            style={{
              display: "flex",
              gap: "8px",
              width: "100%",
              marginTop: "10px",
            }}
          >
            {[60, 70, 80].map((level) => (
              <button
                key={level}
                onClick={() => handleSensitivityChange(level)}
                style={{
                  flex: 1,
                  padding: "10px 0",
                  borderRadius: "12px",
                  border: "2px solid",
                  borderColor:
                    sensitivity === level ? "var(--accent-color)" : "#E2E8F0",
                  background:
                    sensitivity === level
                      ? "rgba(124, 58, 237, 0.05)"
                      : "#FFFFFF",
                  color:
                    sensitivity === level
                      ? "var(--accent-color)"
                      : "var(--text-secondary)",
                  fontWeight: "800",
                  fontSize: "12.5px",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                  boxShadow:
                    sensitivity === level
                      ? "none"
                      : "0 2px 6px rgba(0,0,0,0.02)",
                }}
              >
                {level === 60 ? "너그럽게" : level === 70 ? "보통" : "엄격하게"}
              </button>
            ))}
          </div>
          <div
            style={{
              fontSize: "10px",
              color: "var(--text-muted)",
              marginTop: "8px",
              textAlign: "center",
              fontWeight: "600",
            }}
          >
            {sensitivity === 60
              ? "주변에 소음이 있거나 입문자분들께 권장합니다."
              : sensitivity === 70
                ? "훈상링고 권장 기본 통과 감도입니다."
                : "원어민 수준에 필적하는 정밀한 발음에 도전합니다."}
          </div>
        </div>

        {/* Preferred AI Launcher Selector Panel */}
        <div
          className="sensitivity-control-panel"
          style={{
            padding: "16px",
            background: "#F2F2F7",
            borderRadius: "20px",
            margin: "16px 0",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "8px",
            }}
          >
            <span
              style={{
                fontSize: "13px",
                fontWeight: "750",
                color: "var(--text-primary)",
              }}
            >
              🤖 연동할 외부 AI 서비스
            </span>
            <span
              style={{
                fontSize: "11.5px",
                fontWeight: "800",
                color: "var(--accent-color)",
              }}
            >
              {preferredAi === "chatgpt" ? "ChatGPT" : "Gemini"}
            </span>
          </div>

          <div
            style={{
              display: "flex",
              gap: "8px",
              width: "100%",
              marginTop: "10px",
            }}
          >
            {[
              { id: "chatgpt", label: "💬 ChatGPT (추천)" },
              { id: "gemini", label: "✨ Google Gemini" },
            ].map((ai) => (
              <button
                key={ai.id}
                onClick={() => handlePreferredAiChange(ai.id)}
                style={{
                  flex: 1,
                  padding: "10px 0",
                  borderRadius: "12px",
                  border: "2px solid",
                  borderColor:
                    preferredAi === ai.id ? "var(--accent-color)" : "#E2E8F0",
                  background:
                    preferredAi === ai.id
                      ? "rgba(124, 58, 237, 0.05)"
                      : "#FFFFFF",
                  color:
                    preferredAi === ai.id
                      ? "var(--accent-color)"
                      : "var(--text-secondary)",
                  fontWeight: "800",
                  fontSize: "12px",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                  boxShadow:
                    preferredAi === ai.id
                      ? "none"
                      : "0 2px 6px rgba(0,0,0,0.02)",
                }}
              >
                {ai.label}
              </button>
            ))}
          </div>
          <div
            style={{
              fontSize: "10px",
              color: "var(--text-muted)",
              marginTop: "8px",
              textAlign: "center",
              fontWeight: "600",
              lineHeight: "1.45",
            }}
          >
            {preferredAi === "chatgpt"
              ? "버튼 클릭 시 ChatGPT 창이 열리며 질문이 자동으로 즉시 실행됩니다."
              : "질문 텍스트가 클립보드에 자동 복사됩니다. Gemini 창이 열리면 붙여넣기(Ctrl+V) 하세요."}
          </div>
        </div>

        {/* Gemini API Key Panel */}
        <div
          className="sensitivity-control-panel"
          style={{
            padding: "16px",
            background: "#F2F2F7",
            borderRadius: "20px",
            margin: "16px 0",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "8px",
            }}
          >
            <span
              style={{
                fontSize: "13px",
                fontWeight: "750",
                color: "var(--text-primary)",
              }}
            >
              ✨ Gemini API 키 설정
            </span>
            <span
              style={{
                fontSize: "11px",
                fontWeight: "600",
                color: "var(--text-muted)",
              }}
            >
              원어민 발음용
            </span>
          </div>

          <input
            type="text"
            value={geminiApiKey}
            onChange={(e) => handleGeminiKeyChange(e.target.value)}
            placeholder="Gemini API 키를 입력하세요"
            autoComplete="off"
            style={{
              padding: "8px 12px",
              borderRadius: "10px",
              border: "1.5px solid #E2E8F0",
              fontSize: "12px",
              outline: "none",
              fontFamily: "monospace",
              background: "#FFFFFF",
              boxSizing: "border-box",
              width: "100%",
              WebkitTextSecurity: "disc", // Mask characters visually without triggering browser password managers
            }}
          />
          <div
            style={{
              fontSize: "10px",
              color: "var(--text-muted)",
              marginTop: "8px",
              textAlign: "left",
              fontWeight: "600",
              lineHeight: "1.4",
            }}
          >
            * API 키 입력 시 로봇이 아닌 **실제 원어민 수준의 자연스러운 Gemini
            AI 발음(Aoede 목소리)**으로 학습 문장을 재생합니다.
          </div>
        </div>

        {/* Supabase Sync Integration Panel */}
        <div
          className="sensitivity-control-panel"
          style={{
            padding: "16px",
            background: "#F2F2F7",
            borderRadius: "20px",
            margin: "16px 0",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "8px",
            }}
          >
            <span
              style={{
                fontSize: "13px",
                fontWeight: "750",
                color: "var(--text-primary)",
              }}
            >
              📅 Supabase 클라우드 연동
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <input
                type="checkbox"
                id="scheduler-sync-toggle"
                checked={syncEnabled}
                onChange={(e) => handleSyncEnabledChange(e.target.checked)}
                style={{ cursor: "pointer", width: "16px", height: "16px" }}
              />
              <label
                htmlFor="scheduler-sync-toggle"
                style={{
                  fontSize: "12px",
                  fontWeight: "750",
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                }}
              >
                활성화
              </label>
            </div>
          </div>

          {syncEnabled && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                marginTop: "12px",
                borderTop: "1px solid #E5E5EA",
                paddingTop: "12px",
              }}
            >
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: "750",
                    color: "var(--text-secondary)",
                    textAlign: "left",
                  }}
                >
                  Supabase URL
                </span>
                <input
                  type="text"
                  value={supabaseUrl}
                  onChange={(e) => handleSupabaseUrlChange(e.target.value)}
                  placeholder="https://xxxx.supabase.co"
                  style={{
                    padding: "8px 12px",
                    borderRadius: "10px",
                    border: "1.5px solid #E2E8F0",
                    fontSize: "12px",
                    outline: "none",
                    fontFamily: "monospace",
                    background: "#FFFFFF",
                    boxSizing: "border-box",
                    width: "100%",
                  }}
                />
              </div>
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: "750",
                    color: "var(--text-secondary)",
                    textAlign: "left",
                  }}
                >
                  Supabase Anon Key
                </span>
                <input
                  type="text"
                  value={supabaseKey}
                  onChange={(e) => handleSupabaseKeyChange(e.target.value)}
                  placeholder="Publishable Key (anon)"
                  style={{
                    padding: "8px 12px",
                    borderRadius: "10px",
                    border: "1.5px solid #E2E8F0",
                    fontSize: "12px",
                    outline: "none",
                    fontFamily: "monospace",
                    background: "#FFFFFF",
                    boxSizing: "border-box",
                    width: "100%",
                  }}
                />
              </div>
              <div
                style={{
                  fontSize: "10px",
                  color: "var(--text-muted)",
                  marginTop: "4px",
                  lineHeight: "1.4",
                  textAlign: "left",
                  fontWeight: "600",
                }}
              >
                * Supabase 프로젝트 API 설정에서 확인한 URL 및 Publishable Key를
                입력해 주세요.
              </div>
              <button
                onClick={handleTestSchedulerSync}
                style={{
                  marginTop: "6px",
                  padding: "8px 12px",
                  borderRadius: "10px",
                  border: "none",
                  background: "var(--accent-color)",
                  color: "#FFFFFF",
                  fontSize: "12px",
                  fontWeight: "750",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                }}
              >
                ⚡ Daily-schedule 연동 즉시 테스트
              </button>
            </div>
          )}
        </div>

        <div className="duo-sheet-actions">
          {/* Import JSON Button */}
          <label className="duo-sheet-btn" style={{ cursor: "pointer" }}>
            <input
              type="file"
              accept=".json"
              onChange={handleImportJSON}
              style={{ display: "none" }}
            />
            <div className="icon-box">📥</div>
            <div className="text-box">
              <span className="title" style={{ color: "var(--accent-color)" }}>
                대본 파일 불러오기 (Import)
              </span>
              <span className="desc">
                소장 중인 JSON 파일을 불러와 누적 추가하거나 교체합니다.
              </span>
            </div>
          </label>

          {/* Export JSON Button */}
          <button className="duo-sheet-btn" onClick={handleExportJSON}>
            <div className="icon-box">📤</div>
            <div className="text-box">
              <span className="title">현재 대본 내보내기 (Export)</span>
              <span className="desc">
                현재 학습 중인 대본 데이터를 JSON 파일로 백업합니다.
              </span>
            </div>
          </button>

          {/* Reset Button */}
          <button
            className="duo-sheet-btn"
            onClick={handleResetDefaultData}
            style={{
              borderColor: "#FF3B30",
              background: "rgba(255, 59, 48, 0.02)",
            }}
          >
            <div className="icon-box">🔄</div>
            <div className="text-box">
              <span className="title" style={{ color: "#FF3B30" }}>
                기본 대본으로 복원 (Reset)
              </span>
              <span className="desc" style={{ color: "#FF453A" }}>
                기본 내장된 10일치 창작 일상 대본으로 완전히 리셋합니다.
              </span>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}

export default App;
