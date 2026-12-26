import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, clampSettings } from "../shared/engine.js";

test("opponent turn speed defaults to 5s and the owner dial clamps to 1.5s-8s", () => {
  assert.equal(DEFAULT_SETTINGS.botTurnMs, 5000);
  assert.equal(clampSettings({}).botTurnMs, 5000);
  assert.equal(clampSettings({ botTurnMs: 3000 }).botTurnMs, 3000);
  assert.equal(clampSettings({ botTurnMs: 200 }).botTurnMs, 1500);
  assert.equal(clampSettings({ botTurnMs: 20000 }).botTurnMs, 8000);
  assert.equal(clampSettings({ botTurnMs: "abc" }).botTurnMs, 5000);
  // saving other owner settings keeps the chosen pace
  assert.equal(clampSettings({ botCount: 3 }, { ...DEFAULT_SETTINGS, botTurnMs: 6500 }).botTurnMs, 6500);
});
