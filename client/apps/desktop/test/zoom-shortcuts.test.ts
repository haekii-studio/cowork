import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ZOOM_LEVEL_MAX,
  ZOOM_LEVEL_MIN,
  computeNextZoomLevel,
  resolveZoomShortcutAction,
  type ZoomShortcutInput,
} from "../src/main/zoom-shortcuts.js";

function makeInput(overrides: Partial<ZoomShortcutInput> = {}): ZoomShortcutInput {
  return {
    type: "keyDown",
    key: "",
    code: "",
    control: false,
    meta: false,
    alt: false,
    shift: false,
    ...overrides,
  };
}

describe("resolveZoomShortcutAction", () => {
  it("Windows/Linux에서 Ctrl+=/+/NumpadAdd 및 한글 IME Equal을 확대로 판별한다", () => {
    assert.equal(
      resolveZoomShortcutAction(makeInput({ control: true, key: "=", code: "Equal" }), "win32"),
      "in",
    );
    assert.equal(
      resolveZoomShortcutAction(
        makeInput({ control: true, shift: true, key: "+", code: "Equal" }),
        "win32",
      ),
      "in",
    );
    assert.equal(
      resolveZoomShortcutAction(makeInput({ control: true, key: "+", code: "NumpadAdd" }), "linux"),
      "in",
    );
    assert.equal(
      resolveZoomShortcutAction(
        makeInput({ control: true, key: "Process", code: "Equal" }),
        "win32",
      ),
      "in",
    );
  });

  it("Windows/Linux에서 Ctrl+-/NumpadSubtract를 축소로, Ctrl+0을 초기화로 판별한다", () => {
    assert.equal(
      resolveZoomShortcutAction(makeInput({ control: true, key: "-", code: "Minus" }), "win32"),
      "out",
    );
    assert.equal(
      resolveZoomShortcutAction(
        makeInput({ control: true, key: "-", code: "NumpadSubtract" }),
        "win32",
      ),
      "out",
    );
    assert.equal(
      resolveZoomShortcutAction(makeInput({ control: true, key: "0", code: "Digit0" }), "win32"),
      "reset",
    );
  });

  it("Ctrl+Shift+0, AltGr(control+alt), keyUp은 무시한다", () => {
    assert.equal(
      resolveZoomShortcutAction(
        makeInput({ control: true, shift: true, key: ")", code: "Digit0" }),
        "win32",
      ),
      null,
    );
    assert.equal(
      resolveZoomShortcutAction(
        makeInput({ control: true, alt: true, key: "=", code: "Equal" }),
        "win32",
      ),
      null,
    );
    assert.equal(
      resolveZoomShortcutAction(
        makeInput({ type: "keyUp", control: true, key: "=", code: "Equal" }),
        "win32",
      ),
      null,
    );
  });

  it("macOS에서는 Cmd 조합만 허용하고 Ctrl 조합은 무시한다", () => {
    assert.equal(
      resolveZoomShortcutAction(makeInput({ meta: true, key: "=", code: "Equal" }), "darwin"),
      "in",
    );
    assert.equal(
      resolveZoomShortcutAction(makeInput({ meta: true, key: "-", code: "Minus" }), "darwin"),
      "out",
    );
    assert.equal(
      resolveZoomShortcutAction(makeInput({ meta: true, key: "0", code: "Digit0" }), "darwin"),
      "reset",
    );
    assert.equal(
      resolveZoomShortcutAction(makeInput({ control: true, key: "=", code: "Equal" }), "darwin"),
      null,
    );
  });
});

describe("computeNextZoomLevel", () => {
  it("0.5 단위로 스냅해 확대·축소한다", () => {
    assert.equal(computeNextZoomLevel(0, "in"), 0.5);
    assert.equal(computeNextZoomLevel(0.2, "in"), 0.5);
    assert.equal(computeNextZoomLevel(0, "out"), -0.5);
    assert.equal(computeNextZoomLevel(-0.2, "out"), -0.5);
  });

  it("최소·최대 범위로 클램프하고 초기화 및 -0 정규화를 수행한다", () => {
    assert.equal(computeNextZoomLevel(ZOOM_LEVEL_MAX, "in"), ZOOM_LEVEL_MAX);
    assert.equal(computeNextZoomLevel(ZOOM_LEVEL_MIN, "out"), ZOOM_LEVEL_MIN);
    assert.equal(computeNextZoomLevel(2.5, "reset"), 0);
    assert.equal(Object.is(computeNextZoomLevel(-0.5, "in"), 0), true);
  });
});
