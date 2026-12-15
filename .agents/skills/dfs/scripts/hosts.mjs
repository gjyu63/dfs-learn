// The same local session can move between desktop and terminal. Only the
// provider belongs in its persistent identity. Keep existing Codex keys intact.
const variables = new Map([
  ['codex', 'CODEX_THREAD_ID'],
  ['claude', 'CLAUDE_CODE_SESSION_ID'],
  ['copilot', 'COPILOT_AGENT_SESSION_ID'],
]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function hostSession({ host, session, cli }, env) {
  if (!host) {
    const detected = [...variables.keys()].filter((id) => env[variables.get(id)]);
    if (detected.length > 1) throw new Error('Multiple agent sessions detected. Specify --host.');
    host = detected[0];
  }
  if (!variables.has(host)) {
    throw new Error(
      'Use --host codex, claude or copilot with a local session (CODEX_THREAD_ID, CLAUDE_CODE_SESSION_ID or COPILOT_AGENT_SESSION_ID)',
    );
  }
  const variable = variables.get(host);
  if (session && env[variable] && session !== env[variable]) {
    throw new Error(`Session conflicts with ${variable}`);
  }
  const prefix = host === 'codex' ? '' : host + ':';
  function key(thread) {
    if (!uuid.test(thread)) throw new Error(`A valid ${variable} session UUID is required`);
    return prefix + thread;
  }
  function owns(id) {
    return id.startsWith(prefix) && uuid.test(id.slice(prefix.length));
  }
  function target({ path, thread: id, question, status }) {
    if (!owns(id)) throw new Error('Wrong host for this chat');
    const thread = id.slice(prefix.length);
    const result = { path, host, thread, question, status };
    switch (host) {
      case 'codex':
        result.resume = 'codex resume ' + thread;
        if (!cli) result.url = 'codex://threads/' + thread;
        break;
      case 'claude':
        result.resume = 'claude --resume ' + thread;
        if (!cli) result.desktopResume = 'claude --desktop --resume ' + thread;
        break;
      case 'copilot':
        result.resume = 'copilot --resume=' + thread;
        // Runtime session IDs aren't GitHub task IDs. Use a searchable label
        // for app history instead of fabricating a task deep link.
        if (!cli) result.marker = 'DFS-' + thread.slice(-12);
        break;
    }
    return result;
  }
  function branch(ticket) {
    const join = `${host === 'codex' ? '$' : '/'}dfs join ${ticket}`;
    const prompt =
      host === 'codex'
        ? join +
          "\nUse the repository's .agents/skills/dfs/SKILL.md to join this new learning chat and answer its question."
        : join;
    // Fixed text and UUIDs only. Avoid shell expansion of $dfs. Never put
    // questions, notes or surrounding conversation in a URL or shell command.
    const kickoff = `Use the dfs skill at .agents/skills/dfs/SKILL.md to join ${ticket} and answer its question.`;
    const binary = host === 'copilot' ? 'copilot -i' : host;
    const result = { ticket, prompt, launch: `${binary} "${kickoff}"` };
    if (!cli && host === 'claude') {
      result.newChat = 'claude://code/new?q=' + encodeURIComponent(join);
    }
    if (!cli && host === 'copilot') {
      result.newChat = 'ghapp://session/new?mode=interactive&prompt=' + encodeURIComponent(join);
    }
    return result;
  }
  return { host, current: key(env[variable] || session), key, owns, target, branch };
}
