const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Containers start in parallel, so dependencies may not be ready yet: retry instead of crashing.
async function retry(name, fn, { attempts = 30, delayMs = 2000 } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts) throw err;
      console.warn(`[${name}] not ready (${err.message}), retry ${i}/${attempts} in ${delayMs}ms`);
      await sleep(delayMs);
    }
  }
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = { sleep, retry, HttpError };
