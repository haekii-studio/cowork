(function () {
  var root = document.documentElement;
  window.__DEN_BOOT_START__ =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();

  var scheme = "system";
  var layout = "inset";
  var scale = "100";
  var cachedBrand = null;

  try {
    var rawScheme = localStorage.getItem("den:hkui:color-scheme");
    if (rawScheme === "light" || rawScheme === "dark") {
      scheme = rawScheme;
    }

    var rawLayout = localStorage.getItem("den:shell:layout");
    if (rawLayout === "split") {
      layout = "split";
    }

    var rawScale = localStorage.getItem("den:hkui:scale");
    if (rawScale === "95" || rawScale === "105") {
      scale = rawScale;
    }

    var rawBrand = localStorage.getItem("den:boot-brand:v1");
    if (rawBrand) {
      cachedBrand = JSON.parse(rawBrand);
    }
  } catch (_) {
    // 프라이빗 브라우징 등 저장소 접근 불가 환경에서는 시스템 기본값으로 진행합니다.
  }

  root.setAttribute("data-hkui-theme", "soft");
  root.setAttribute("data-den-layout", layout);

  if (scheme === "system") {
    root.removeAttribute("data-hkui-color-scheme");
  } else {
    root.setAttribute("data-hkui-color-scheme", scheme);
  }

  if (scale === "100") {
    root.removeAttribute("data-hkui-scale");
  } else {
    root.setAttribute("data-hkui-scale", scale);
  }

  var isDark =
    scheme === "dark" ||
    (scheme === "system" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  var surfaceBg = isDark ? "#131318" : "#f5f4f8";
  root.setAttribute("data-den-boot-scheme", isDark ? "dark" : "light");
  root.style.colorScheme = isDark ? "dark" : "light";
  root.style.backgroundColor = surfaceBg;

  var themeColor =
    cachedBrand &&
    typeof cachedBrand.themeColor === "string" &&
    /^#[0-9a-fA-F]{3,8}$/.test(cachedBrand.themeColor)
      ? cachedBrand.themeColor
      : surfaceBg;

  var metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", themeColor);
  }

  // 화이트라벨 워크스페이스가 커스텀 로고를 등록해 둔 경우 재방문 시 0ms부터 해당 로고를 표시합니다.
  if (
    cachedBrand &&
    cachedBrand.hasCustomLogo === true &&
    typeof cachedBrand.logoUrl === "string" &&
    /^\/(api\/v1\/branding\/assets\/|brand\/)[a-zA-Z0-9._/?=&%-]+$/.test(cachedBrand.logoUrl)
  ) {
    root.setAttribute("data-den-boot-logo", "custom");
    root.style.setProperty("--den-boot-logo-url", 'url("' + cachedBrand.logoUrl + '")');
  }

  if (cachedBrand && typeof cachedBrand.title === "string" && cachedBrand.title.trim()) {
    document.title = cachedBrand.title.trim();
  }
})();
