import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type { CaptureEvent, Session } from "@bugreplay/shared";
import { buildPlaywrightTest } from "./replay.js";

const here = dirname(fileURLToPath(import.meta.url));

interface Fixture {
  session: Session;
  events: CaptureEvent[];
}

function loadFixture(name: string): Fixture {
  return JSON.parse(readFileSync(resolve(here, "__fixtures__", `${name}.json`), "utf8")) as Fixture;
}

test("starts from the recorded URL when the log has no leading navigation", () => {
  const { session, events } = loadFixture("session-with-errors");
  const generated = buildPlaywrightTest(session, events);

  assert.equal(generated.steps[0]?.seq, -1);
  assert.match(generated.testCode, /page\.goto\("http:\/\/127\.0\.0\.1:8787\/fixtures\/buggy-form\.html"/);
  assert.match(generated.testCode, /^import \{ test \} from "playwright\/test";$/m);
});

test("replays recorded input, click and typing actions", () => {
  const { session, events } = loadFixture("session-with-errors");
  const generated = buildPlaywrightTest(session, events);
  const titles = generated.steps.map((step) => step.title);

  assert.ok(titles.some((title) => title.includes("Fill [data-testid=\"email-input\"]")));
  assert.ok(titles.some((title) => title.includes("Click [data-testid=\"submit-order\"]")));
  assert.ok(titles.some((title) => title.includes("Type \"gift\" in [data-testid=\"notes-input\"]")));
  assert.match(generated.testCode, /\.fill\("demo@example\.com"\)/);
  assert.match(generated.testCode, /\.click\(\)/);
});

test("collapses a keystroke run plus its commit input into one typing step", () => {
  const { session, events } = loadFixture("session-with-errors");
  const generated = buildPlaywrightTest(session, events);

  const notes = generated.steps.filter(
    (step) => step.title.includes("notes-input") && step.seq >= 3 && step.seq <= 7,
  );
  assert.equal(notes.length, 1);
  assert.equal(notes[0]?.seq, 3);
  assert.match(notes[0]?.code ?? "", /pressSequentially\("gift"\)/);
  assert.doesNotMatch(notes[0]?.code ?? "", /\.fill\(/);
});

test("reports masked input as unsupported instead of replaying a placeholder", () => {
  const { session, events } = loadFixture("session-with-errors");
  const generated = buildPlaywrightTest(session, events);

  const masked = generated.unsupported.find((step) => step.title.includes("password-input"));
  assert.ok(masked, "masked password input must be reported as unsupported");
  assert.match(masked?.reason ?? "", /masked/);
  assert.doesNotMatch(generated.testCode, /••/);
  assert.doesNotMatch(generated.testCode, /password-input/);
});

test("reports clicks without a selector as unsupported", () => {
  const { session, events } = loadFixture("session-with-errors");
  const withSelectorlessClick: CaptureEvent[] = [
    ...events,
    {
      id: "evt-x",
      sessionId: session.id,
      seq: 99,
      ts: 1767000004000,
      type: "click",
      url: session.url,
      data: { tag: "div", text: "Mystery" },
    },
  ];

  const generated = buildPlaywrightTest(session, withSelectorlessClick);
  const unsupported = generated.unsupported.find((step) => step.seq === 99);
  assert.ok(unsupported);
  assert.match(unsupported?.reason ?? "", /selector/);
  assert.doesNotMatch(generated.testCode, /Mystery/);
});

test("generates navigation, click and one collapsed scroll for a clean session", () => {
  const { session, events } = loadFixture("session-without-errors");
  const generated = buildPlaywrightTest(session, events);
  const titles = generated.steps.map((step) => step.title);

  assert.equal(generated.steps[0]?.title, "#0 Open http://127.0.0.1:8787/fixtures/second.html");
  assert.ok(titles.some((title) => title.includes("Click [data-testid=\"confirm\"]")));
  assert.equal(titles.filter((title) => title.startsWith("#3") || title.startsWith("#4")).length, 1);
  assert.ok(titles.some((title) => title.includes("Scroll to x=0, y=240")));
  assert.equal(generated.unsupported.length, 0);
});

test("is deterministic for the same session log", () => {
  const { session, events } = loadFixture("session-with-errors");
  const first = buildPlaywrightTest(session, events);
  const second = buildPlaywrightTest(session, [...events].reverse());
  assert.equal(first.testCode, second.testCode);
});

test("every generated step appears as a title in the test code", () => {
  const { session, events } = loadFixture("session-with-errors");
  const generated = buildPlaywrightTest(session, events);
  for (const step of generated.steps) {
    assert.ok(
      generated.testCode.includes(JSON.stringify(step.title)),
      `missing step title ${step.title}`,
    );
  }
});
