// In-memory background jobs, one running job per user, so long requests do
// not hit proxy timeouts (e.g. Cloudflare 524). Results are kept for a while.
const crypto = require('crypto');

const TTL_MS = 30 * 60 * 1000;
const jobs = new Map(); // userId -> job

function sweep(now = Date.now()) {
  for (const [key, job] of jobs) {
    if (job.state !== 'running' && now - job.finishedAt > TTL_MS) jobs.delete(key);
  }
}

/**
 * @param {string} userId
 * @param {function(function(string))} work  async (setProgress) => result
 * @returns {{jobId: string}|{running: true, jobId: string}}
 */
function start(userId, work) {
  sweep();
  const existing = jobs.get(userId);
  if (existing && existing.state === 'running') {
    return { running: true, jobId: existing.id };
  }
  const job = {
    id: crypto.randomUUID(),
    state: 'running',
    progress: 'Gestartet',
    result: null,
    error: null,
    startedAt: Date.now(),
    finishedAt: 0,
  };
  jobs.set(userId, job);
  Promise.resolve()
    .then(() => work((text) => { job.progress = text; }))
    .then((result) => {
      job.result = result;
      job.state = 'done';
    })
    .catch((e) => {
      job.error = (e && e.message) || String(e);
      job.state = 'error';
    })
    .finally(() => {
      job.finishedAt = Date.now();
    });
  return { jobId: job.id };
}

function get(userId, jobId) {
  sweep();
  const job = jobs.get(userId);
  if (!job || (jobId && job.id !== jobId)) return null;
  return {
    jobId: job.id,
    state: job.state,
    progress: job.progress,
    result: job.state === 'done' ? job.result : undefined,
    error: job.state === 'error' ? job.error : undefined,
  };
}

function clear() {
  jobs.clear();
}

module.exports = { start, get, clear, TTL_MS };
