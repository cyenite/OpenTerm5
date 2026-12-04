import assert from 'node:assert/strict';
import test from 'node:test';
import { acpAgentName, agentName } from './agent';

test('a known ACP agent is named by its own name, whatever starts it', () => {
  assert.equal(acpAgentName('opencode acp'), 'OpenCode');
  assert.equal(acpAgentName('agy acp'), 'Antigravity');
  assert.equal(acpAgentName('gemini --experimental-acp'), 'Gemini CLI');
  assert.equal(acpAgentName('npx -y @zed-industries/claude-code-acp@0.5.1'), 'Claude Code');
  assert.equal(acpAgentName('bunx codex-acp'), 'Codex');
  assert.equal(acpAgentName('/home/me/.opencode/bin/opencode acp'), 'OpenCode');
  assert.equal(acpAgentName('"C:\\Program Files\\Goose\\goose.exe" acp'), 'Goose');
});

test('any other ACP agent is named by its program', () => {
  assert.equal(acpAgentName('my-agent --acp'), 'My Agent');
  assert.equal(acpAgentName('npx trader_bot-acp'), 'Trader Bot');
  assert.equal(acpAgentName('   '), null);
});

test('only an ACP agent takes its name from the command or from itself', () => {
  assert.equal(agentName('acp', 'opencode acp'), 'OpenCode');
  assert.equal(agentName('acp', 'opencode acp', 'OpenCode Beta'), 'OpenCode Beta');
  assert.equal(agentName('acp', ''), 'Other agent (ACP)');
  assert.equal(agentName('codex', 'codex', 'Something'), 'Codex');
});
