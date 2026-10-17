const { runInSandbox } = require('./sandbox');

// Verdicts, in the order a submission "fails" on its first non-accepted test.
//   AC accepted, WA wrong answer, TLE time limit exceeded, MLE memory limit exceeded,
//   RE runtime error, CE compile error
const OOM_HINTS = ['MemoryError', 'std::bad_alloc', 'heap out of memory', 'Cannot allocate memory'];

function normalize(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd());
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

const truncate = (s, n) => (s && s.length > n ? `${s.slice(0, n)}\n... (truncated)` : s || '');

function verdictFor(run, test, timeLimitMs) {
  if (run.exitCode === 124 || run.elapsedMs >= timeLimitMs) return 'TLE';
  if (run.exitCode === 137) return 'MLE'; // SIGKILL from the cgroup OOM killer
  if (run.exitCode !== 0) return OOM_HINTS.some((h) => run.stderr.includes(h)) ? 'MLE' : 'RE';
  return normalize(run.stdout) === normalize(test.expected_output) ? 'AC' : 'WA';
}

async function judgeSubmission(submission, problem, tests) {
  const outcome = await runInSandbox({
    submissionId: submission.id,
    language: submission.language,
    code: submission.code,
    inputs: tests.map((t) => t.input),
    timeLimitMs: problem.time_limit_ms,
    memoryLimitMb: problem.memory_limit_mb,
  });

  if (outcome.compileError !== null) {
    return {
      status: 'CE', score: 0, passed: 0, total: tests.length, timeMs: 0,
      results: [], compileOutput: truncate(outcome.compileError, 8000),
    };
  }

  const results = tests.map((test, i) => {
    const run = outcome.results.find((r) => r.index === i);
    if (!run) {
      // The harness never reached this test: the whole container ran out of wall time.
      return { index: i, verdict: 'TLE', timeMs: null, sample: test.is_sample };
    }
    const verdict = verdictFor(run, test, problem.time_limit_ms);
    const detail = { index: i, verdict, timeMs: run.elapsedMs, sample: test.is_sample };
    if (verdict !== 'AC') detail.stderr = truncate(run.stderr, 1000);
    if (test.is_sample) {
      // Sample tests are public, so we can show input/expected/actual to help debugging.
      detail.input = truncate(test.input, 500);
      detail.expected = truncate(test.expected_output, 500);
      detail.actual = truncate(run.stdout, 500);
    }
    return detail;
  });

  const passed = results.filter((r) => r.verdict === 'AC').length;
  const firstFail = results.find((r) => r.verdict !== 'AC');
  return {
    status: firstFail ? firstFail.verdict : 'AC',
    score: Math.round((passed / tests.length) * 100),
    passed,
    total: tests.length,
    timeMs: Math.max(0, ...results.map((r) => r.timeMs || 0)),
    results,
    compileOutput: null,
  };
}

module.exports = { judgeSubmission };
