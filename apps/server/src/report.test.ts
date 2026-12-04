import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildBugReport, renderReportMarkdown, type ReportInput } from "./report.js";

function loadFixture(name: string): ReportInput {
  const url = new URL(`./__fixtures__/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as ReportInput;
}

function golden(name: string, extension: "md" | "json"): string {
  return readFileSync(new URL(`./__golden__/${name}.${extension}`, import.meta.url), "utf8");
}

/**
 * Golden-file gates: a fixed event log must produce the exact same report
 * every time. These run entirely from files — no server, database or network.
 */
for (const name of ["session-with-errors", "session-without-errors"] as const) {
  test(`${name}: report matches its golden files`, () => {
    const input = loadFixture(name);
    const report = buildBugReport(input);

    assert.equal(
      `${JSON.stringify(report, null, 2)}\n`,
      golden(name, "json"),
      "report JSON drifted from the golden file",
    );
    assert.equal(
      renderReportMarkdown(report),
      golden(name, "md"),
      "Markdown drifted from the golden file",
    );
  });

  test(`${name}: generation is repeatable`, () => {
    const input = loadFixture(name);
    const first = buildBugReport(input);
    const second = buildBugReport(structuredClone(input));

    assert.deepEqual(second, first);
    assert.equal(renderReportMarkdown(second), renderReportMarkdown(first));
  });
}

test("session with errors: evidence is reported without invented conclusions", () => {
  const report = buildBugReport(loadFixture("session-with-errors"));

  assert.equal(report.severity, "high");
  assert.equal(report.observedErrors.length, 3);
  assert.deepEqual(
    report.observedErrors.map((error) => error.type),
    ["request-failed", "console-error", "page-error"],
  );
  assert.match(report.title, /Checkout total mismatch/);
  assert.match(report.expected, /^Unknown/);
  assert.match(report.rootCause, /^Not determined/);
  assert.match(report.actual, /After clicking \[data-testid="submit-order"\]/);
  assert.equal(report.relevantScreenshots.length, 2);
});

test("session without errors: report states that nothing failed", () => {
  const report = buildBugReport(loadFixture("session-without-errors"));

  assert.equal(report.severity, "low");
  assert.deepEqual(report.observedErrors, []);
  assert.match(report.title, /^Recorded session:/);
  assert.match(report.actual, /no console errors, page errors, or failed requests/i);
  assert.match(renderReportMarkdown(report), /No console errors, page errors, or failed requests/);
  assert.match(report.expected, /^Unknown/);
});

test("steps collapse keypress runs and redundant input commits", () => {
  const report = buildBugReport(loadFixture("session-with-errors"));

  assert.deepEqual(report.stepsToReproduce, [
    'Enter "demo@example.com" in [data-testid="email-input"]',
    'Enter "••••••" in [data-testid="password-input"]',
    'Type "gift" in [data-testid="notes-input"]',
    'Click [data-testid="submit-order"] (Place order)',
  ]);
});
