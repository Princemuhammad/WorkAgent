#!/usr/bin/env node
'use strict';
/**
 * Mock Qualtrics Survey Sessions API for SIMULATION_MODE.
 *
 * M1 status: placeholder. It serves /health and answers every other route with
 * 501, because the real request/response shapes must come from M2 captures
 * (CLAUDE.md section 2: "Don't guess API shapes"). In M3b this replays the
 * redacted fixtures in test/fixtures/qualtrics/ and applies the survey's
 * display logic, so simulation exercises the same branching as Qualtrics.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 8080);
const FIXTURES_DIR = process.env.FIXTURES_DIR || path.join(__dirname, '..', 'test', 'fixtures', 'qualtrics');

function countFixtures() {
  try {
    return fs.readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.json')).length;
  } catch {
    return 0;
  }
}

const server = http.createServer((req, res) => {
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/health') {
    return send(200, { ok: true, fixtures: countFixtures(), mode: 'placeholder' });
  }
  return send(501, {
    meta: { httpStatus: '501 - Not Implemented', error: { errorMessage: 'mock-qualtrics: no captured fixtures yet (built in M3b from M2 captures)' } },
  });
});

server.listen(PORT, () => console.log(`mock-qualtrics listening on :${PORT} (fixtures: ${countFixtures()})`));
