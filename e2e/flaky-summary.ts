import { appendFileSync } from 'node:fs';
import type { FullResult, Reporter, Suite } from '@playwright/test/reporter';

// Writes the tests that passed only on a retry to the GitHub Actions job summary: retries keep a run green, and the
// list reporter's console lines are not read. Outside Actions it does nothing. It never changes a run's outcome.
export default class FlakySummary implements Reporter {
  #suite?: Suite;
  onBegin(_config: unknown, suite: Suite) { this.#suite = suite; }
  onEnd(_result: FullResult) {
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (!summary) return;
    const flaky = (this.#suite?.allTests() ?? []).filter((t) => t.outcome() === 'flaky');
    const lines = flaky.map((t) => `- \`${t.location.file.replace(/^.*\/e2e\//, 'e2e/')}:${t.location.line} › ${t.title}\``);
    const head = `### ${flaky.length} flaky e2e test${flaky.length === 1 ? '' : 's'} (passed only on a retry)`;
    try { appendFileSync(summary, [head, ...lines].join('\n') + '\n'); } catch { /* a summary that cannot be written leaves the run as it is */ }
  }
  printsToStdio() { return false; }
}
