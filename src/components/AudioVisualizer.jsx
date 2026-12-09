import React, { useEffect, useRef } from "react";
import { getSharedAudioContext } from "../utils/audioSynth";

const BAR_COUNT = 22;

export function AudioVisualizer({ stream, isRecording, variant = "wave" }) {
  const canvasRef = useRef(null);
  const barRefs = useRef([]);
  const animationRef = useRef(null);
  const analyserRef = useRef(null);
  const sourceRef = useRef(null);

  const cleanupAudio = () => {
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      sourceRef.current = null;
    }
    analyserRef.current = null;
  };

  // Vertical Bar Equalizer mode (Hunsanglingo Step 2)
  useEffect(() => {
    if (variant !== "bars") return;

    const resetBars = () => {
      barRefs.current.forEach((bar) => {
        if (bar) bar.style.height = "6px";
      });
    };

    if (!isRecording) {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      cleanupAudio();
      resetBars();
      return;
    }

    let dataArray = null;
    let bufferLength = 0;

    if (stream) {
      try {
        const audioContext = getSharedAudioContext();
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        const source = audioContext.createMediaStreamSource(stream);
        source.connect(analyser);

        analyserRef.current = analyser;
        sourceRef.current = source;
      } catch (e) {
        console.warn("Bar equalizer audio context fallback", e);
      }
    }

    let lastTick = 0;
    let phase = 0;

    const drawBars = (timestamp) => {
      animationRef.current = requestAnimationFrame(drawBars);

      if (timestamp - lastTick < 75) return;
      lastTick = timestamp;
      phase += 0.35;

      let avgEnergy = 0;
      if (analyserRef.current && dataArray) {
        analyserRef.current.getByteFrequencyData(dataArray);
        let total = 0;
        const voiceBins = Math.min(40, bufferLength);
        for (let b = 1; b < voiceBins; b++) {
          total += dataArray[b];
        }
        avgEnergy = total / Math.max(1, voiceBins - 1) / 255;
      }

      for (let i = 0; i < BAR_COUNT; i++) {
        const bar = barRefs.current[i];
        if (!bar) continue;

        const centerFactor = 1 - Math.abs(i - (BAR_COUNT - 1) / 2) / 13;
        let heightPx = 6;

        if (analyserRef.current && dataArray && bufferLength > 0) {
          // Symmetric frequency mapping across voice range
          const distFromCenter = Math.abs(i - (BAR_COUNT - 1) / 2);
          const binIdx = Math.min(
            bufferLength - 1,
            Math.max(1, Math.floor(distFromCenter * 2.2) + 2),
          );
          const binVal = dataArray[binIdx] / 255;
          const level = Math.max(binVal, avgEnergy * 0.85);
          const organicRipple = (Math.sin(phase + i * 0.65) + 1) * 0.5;
          const scaled = (level * 26 + organicRipple * 4.5) * (0.45 + centerFactor * 0.65);
          heightPx = Math.max(5, Math.min(34, Math.round(5 + scaled)));
        } else {
          // Smooth organic fallback when stream is initializing
          const wave = (Math.sin(phase + i * 0.55) + 1) * 0.5;
          const jitter = Math.random() * 14 + 5;
          heightPx = Math.max(
            5,
            Math.min(32, Math.round((jitter * 0.6 + wave * 12) * (0.45 + centerFactor * 0.65))),
          );
        }

        bar.style.height = `${heightPx}px`;
      }
    };

    animationRef.current = requestAnimationFrame(drawBars);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      cleanupAudio();
    };
  }, [stream, isRecording, variant]);

  // Legacy Canvas Oscilloscope mode (used by Step 5 Test)
  useEffect(() => {
    if (variant !== "wave") return;

    const drawSilent = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");

      if (canvas.clientWidth <= 0 || canvas.clientHeight <= 0) return;

      const dpr = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx.scale(dpr, dpr);

      const width = canvas.width / dpr;
      const height = canvas.height / dpr;

      ctx.fillStyle = "#F8F9FA";
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = "rgba(0, 122, 255, 0.25)";
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 1.0;
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
    };

    if (!stream || !isRecording) {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      cleanupAudio();
      drawSilent();
      return;
    }

    try {
      const audioContext = getSharedAudioContext();

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      analyserRef.current = analyser;
      sourceRef.current = source;

      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");

      const dpr = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx.scale(dpr, dpr);

      let phase = 0;

      const draw = () => {
        if (!analyserRef.current) return;

        animationRef.current = requestAnimationFrame(draw);

        const width = canvas.width / dpr;
        const height = canvas.height / dpr;

        if (width <= 0 || height <= 0) return;

        analyser.getByteTimeDomainData(dataArray);

        ctx.fillStyle = "#F8F9FA";
        ctx.fillRect(0, 0, width, height);

        let sum = 0;
        for (let i = 0; i < bufferLength; i++) {
          const val = (dataArray[i] - 128) / 128;
          sum += val * val;
        }
        const rms = Math.sqrt(sum / bufferLength);
        const volume = Math.min(rms * 4.0, 1.0);

        const drawWave = (color, amplitudeMult, speed, freqMult, opacity) => {
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5;
          ctx.globalAlpha = opacity;
          ctx.beginPath();

          for (let x = 0; x < width; x++) {
            const t = x / width;
            const envelope = Math.sin(t * Math.PI);
            const y =
              height / 2 +
              Math.sin(t * Math.PI * 2 * freqMult + phase * speed) *
                (height * 0.4) *
                volume *
                envelope *
                amplitudeMult;

            if (x === 0) {
              ctx.moveTo(x, y);
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();
        };

        drawWave("#007AFF", 1.0, 1.8, 1.5, 0.85);
        drawWave("#5856D6", 0.6, -1.2, 2.5, 0.5);
        drawWave("#30B0C7", 0.4, 2.4, 3.2, 0.3);

        phase += 0.05;
      };

      draw();
    } catch (e) {
      console.error("Audio visualizer initialization failed", e);
      drawSilent();
    }

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      cleanupAudio();
    };
  }, [stream, isRecording, variant]);

  if (variant === "bars") {
    return (
      <div className="step2-waveform-box" aria-label="음성 인식 파형">
        {Array.from({ length: BAR_COUNT }, (_, idx) => (
          <div
            key={idx}
            ref={(el) => {
              barRefs.current[idx] = el;
            }}
            className="step2-eq-bar"
            style={{ height: "6px" }}
          />
        ))}
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="visualizer-canvas"
      style={{ width: "100%", height: "100%" }}
    />
  );
}
