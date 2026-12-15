/**
 * @fileoverview Guards the CI workflow: least privilege, pinned actions, no secrets, runs npm test.
 * Run with: node --test tests/ci-workflow.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');

test('CI triggers on pull_request and pushes to main only', () => {
  assert.match(yml, /^on:\s*$/m);
  assert.match(yml, /^\s{2}pull_request:/m);
  assert.match(yml, /^\s{2}push:\s*\n\s{4}branches: \[main\]/m);
  assert.doesNotMatch(yml, /pull_request_target|workflow_run/);
});

test('CI uses least-privilege permissions and no secrets', () => {
  assert.match(yml, /^permissions:\s*\n\s{2}contents: read\s*$/m);
  assert.doesNotMatch(yml, /:\s*(write|admin)\b/i);
  assert.doesNotMatch(yml, /secrets\./);
  assert.doesNotMatch(yml, /GITHUB_TOKEN|id-token/);
});

test('every action is pinned to a full commit SHA (with a version comment)', () => {
  const uses = [...yml.matchAll(/^\s*uses:\s*(\S+)\s*(#.*)?$/gm)];
  assert.ok(uses.length >= 2);
  for (const [, ref, comment] of uses) {
    assert.match(ref, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, 'unpinned action: ' + ref);
    assert.match(comment || '', /#\s*v\d+/, 'missing version comment for ' + ref);
  }
});

test('CI runs npm test', () => {
  assert.match(yml, /run:\s*npm test\s*$/m);
});
