import React, { useEffect, useState } from "react";
import { DotLottieReact, setWasmUrl } from "@lottiefiles/dotlottie-react";
import { DotLottie } from "@lottiefiles/dotlottie-web";
import wasmUrl from "@lottiefiles/dotlottie-web/dotlottie-player.wasm?url";
import loadingAnimation from "../assets/loading.lottie";

// 로컬 번들된 WASM을 사용하고 즉시 프리로드하여 외부 CDN 지연 없이 빠르게 실행
setWasmUrl(wasmUrl);
DotLottie.preload();

const RENDER_CONFIG = {
  autoResize: true,
  devicePixelRatio:
    typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1,
  freezeOnOffscreen: true,
};

export default function SplashScreen({ isLoading, onFinish }) {
  const [isFading, setIsFading] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setIsFading(true);
      const timer = setTimeout(() => {
        onFinish();
      }, 600); // 사라지는 시간 (0.6초)
      return () => clearTimeout(timer);
    }
  }, [isLoading, onFinish]);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        backgroundColor: "linear-gradient(135deg, #F09B66 0%, #E58B55 100%)", // 원하는 배경색으로 변경 가능 (흰색은 '#ffffff')
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        opacity: isFading ? 0 : 1,
        transition: "opacity 0.6s ease",
        pointerEvents: isFading ? "none" : "auto",
      }}
    >
      {/* 애니메이션 크기 조절 (width, height를 원하는 대로 수정하세요) */}
      <div style={{ width: 250, height: 250 }}>
        <DotLottieReact
          src={loadingAnimation}
          loop
          autoplay
          renderConfig={RENDER_CONFIG}
          style={{ width: "100%", height: "100%" }}
        />
      </div>
    </div>
  );
}
