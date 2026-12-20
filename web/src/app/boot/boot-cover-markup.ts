/**
 * 초기 진입·새로고침 0ms 부트 스플래시(HTML/CSS) 정적 마크업.
 *
 * 설계 원칙:
 * 1. 화이트라벨 중립성: 기본 상태에 특정 제품명이나 이니셜을 박지 않고 3×3 기하학 도트 매트릭스만 표시합니다.
 *    조직이 /admin/branding 에서 자체 로고를 등록한 경우 boot.js가 캐시된 로고로 즉시 교체합니다.
 * 2. 무깜박임(0ms): 번들 다운로드 전 <head> 인라인 스타일 + public/boot.js 동기 실행으로 라이트/다크 배경을 즉시 맞춥니다.
 * 3. 연속 애니메이션: #root 바깥 형제 노드로 두어 React 마운트 시 CSS 키프레임이 초기화되지 않고 그대로 부드럽게 걷힙니다.
 */

export const BOOT_COVER_STYLE = `
.den-boot-cover {
  --bc-bg: #f5f4f8;
  --bc-aura-1: oklch(0.84 0.085 288 / 32%);
  --bc-aura-2: oklch(0.87 0.06 228 / 26%);
  --bc-aura-3: oklch(0.9 0.055 28 / 18%);
  --bc-dot-grid: oklch(0.32 0.03 285 / 6%);
  --bc-frame-bg: oklch(1 0 0 / 74%);
  --bc-frame-border: oklch(0.3 0.02 285 / 10%);
  --bc-frame-highlight: oklch(1 0 0 / 92%);
  --bc-frame-shadow: 0 14px 36px -16px oklch(0.28 0.06 285 / 22%), 0 2px 6px oklch(0 0 0 / 4%);
  --bc-accent: oklch(0.54 0.145 285);
  --bc-accent-soft: oklch(0.54 0.145 285 / 16%);
  --bc-track: oklch(0.3 0.02 285 / 9%);

  position: fixed;
  inset: 0;
  z-index: 9999;
  display: grid;
  place-items: center;
  background-color: var(--bc-bg);
  background-image:
    radial-gradient(62% 54% at 18% 18%, var(--bc-aura-1), transparent 72%),
    radial-gradient(56% 50% at 84% 82%, var(--bc-aura-2), transparent 74%),
    radial-gradient(46% 42% at 52% 46%, var(--bc-aura-3), transparent 72%);
  opacity: 1;
  transition: opacity 520ms cubic-bezier(0.22, 1, 0.36, 1);
  user-select: none;
  -webkit-user-select: none;
}

html[data-den-boot-scheme="dark"] .den-boot-cover {
  --bc-bg: #131318;
  --bc-aura-1: oklch(0.46 0.14 286 / 26%);
  --bc-aura-2: oklch(0.44 0.11 232 / 20%);
  --bc-aura-3: oklch(0.45 0.11 332 / 14%);
  --bc-dot-grid: oklch(1 0 0 / 5%);
  --bc-frame-bg: oklch(0.22 0.012 285 / 72%);
  --bc-frame-border: oklch(1 0 0 / 13%);
  --bc-frame-highlight: oklch(1 0 0 / 18%);
  --bc-frame-shadow: 0 18px 44px -16px oklch(0 0 0 / 62%), 0 2px 8px oklch(0 0 0 / 32%);
  --bc-accent: oklch(0.76 0.125 285);
  --bc-accent-soft: oklch(0.76 0.125 285 / 24%);
  --bc-track: oklch(1 0 0 / 11%);
}

/* 레트로 디더링 감성을 0KB CSS 도트 그리드로 은은하게 얹습니다. */
.den-boot-cover::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: radial-gradient(circle at 1px 1px, var(--bc-dot-grid) 1px, transparent 0);
  background-size: 4px 4px;
  mask-image: radial-gradient(ellipse 72% 68% at 50% 50%, #000 32%, transparent 94%);
  -webkit-mask-image: radial-gradient(ellipse 72% 68% at 50% 50%, #000 32%, transparent 94%);
}

.den-boot-cover[data-leaving] {
  opacity: 0;
  pointer-events: none;
}

.den-boot-center {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  transition: transform 520ms cubic-bezier(0.22, 1, 0.36, 1);
}

.den-boot-cover[data-leaving] .den-boot-center {
  transform: scale(0.965);
}

.den-boot-mark {
  position: relative;
  width: 60px;
  height: 60px;
  border-radius: 18px;
  display: grid;
  place-items: center;
  background-color: var(--bc-frame-bg);
  border: 1px solid var(--bc-frame-border);
  box-shadow:
    inset 0 1px 0 0 var(--bc-frame-highlight),
    var(--bc-frame-shadow);
  -webkit-backdrop-filter: blur(16px) saturate(140%);
  backdrop-filter: blur(16px) saturate(140%);
}

.den-boot-matrix {
  width: 26px;
  height: 26px;
  display: block;
}

.den-boot-dot {
  fill: var(--bc-accent);
  opacity: 0.24;
  transform-box: fill-box;
  transform-origin: center;
  animation: den-boot-dot 1.45s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

.den-boot-dot[data-d="0"] { animation-delay: 0ms; }
.den-boot-dot[data-d="1"] { animation-delay: 110ms; }
.den-boot-dot[data-d="2"] { animation-delay: 220ms; }
.den-boot-dot[data-d="3"] { animation-delay: 330ms; }
.den-boot-dot[data-d="4"] { animation-delay: 440ms; }

.den-boot-custom-logo {
  display: none;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background-image: var(--den-boot-logo-url);
  background-size: contain;
  background-position: center;
  background-repeat: no-repeat;
}

html[data-den-boot-logo="custom"] .den-boot-matrix {
  display: none;
}

html[data-den-boot-logo="custom"] .den-boot-custom-logo {
  display: block;
}

.den-boot-rail {
  position: relative;
  width: 108px;
  height: 2.5px;
  border-radius: 9999px;
  background-color: var(--bc-track);
  overflow: hidden;
}

.den-boot-rail::after {
  content: "";
  position: absolute;
  inset: 0;
  width: 48%;
  border-radius: inherit;
  background: linear-gradient(90deg, transparent, var(--bc-accent), transparent);
  animation: den-boot-rail 1.35s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
}

@keyframes den-boot-dot {
  0%, 100% {
    opacity: 0.24;
    transform: scale(0.84);
  }
  42% {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes den-boot-rail {
  0% {
    transform: translateX(-115%);
  }
  100% {
    transform: translateX(230%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .den-boot-cover {
    transition-duration: 140ms;
  }
  .den-boot-cover[data-leaving] .den-boot-center {
    transform: none;
  }
  .den-boot-dot {
    animation: none;
    opacity: 0.72;
  }
  .den-boot-rail::after {
    animation: none;
    width: 100%;
    opacity: 0.45;
  }
}
`.trim();

export const BOOT_COVER_HTML = `<div id="den-boot-cover" class="den-boot-cover" role="status" aria-live="polite" aria-label="화면을 준비하는 중입니다">
  <div class="den-boot-center">
    <div class="den-boot-mark" aria-hidden="true">
      <svg class="den-boot-matrix" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect class="den-boot-dot" data-d="0" x="1.5" y="1.5" width="5" height="5" rx="1.6" />
        <rect class="den-boot-dot" data-d="1" x="9.5" y="1.5" width="5" height="5" rx="1.6" />
        <rect class="den-boot-dot" data-d="2" x="17.5" y="1.5" width="5" height="5" rx="1.6" />
        <rect class="den-boot-dot" data-d="1" x="1.5" y="9.5" width="5" height="5" rx="1.6" />
        <rect class="den-boot-dot" data-d="2" x="9.5" y="9.5" width="5" height="5" rx="1.6" />
        <rect class="den-boot-dot" data-d="3" x="17.5" y="9.5" width="5" height="5" rx="1.6" />
        <rect class="den-boot-dot" data-d="2" x="1.5" y="17.5" width="5" height="5" rx="1.6" />
        <rect class="den-boot-dot" data-d="3" x="9.5" y="17.5" width="5" height="5" rx="1.6" />
        <rect class="den-boot-dot" data-d="4" x="17.5" y="17.5" width="5" height="5" rx="1.6" />
      </svg>
      <span class="den-boot-custom-logo"></span>
    </div>
    <div class="den-boot-rail" aria-hidden="true"></div>
  </div>
</div>`;
