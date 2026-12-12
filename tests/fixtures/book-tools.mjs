import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export async function consult(url, prompt) {
  assert.match(prompt, /search_book and read_page/);
  if (!prompt.includes('Read page 3 again') && !prompt.includes('Read passage 3 again'))
    assert(!prompt.includes('The verified delivery code is'));
  const client = new Client({ name: 'fixture', version: '1' });
  async function call(name, args) {
    const result = await client.callTool({ name, arguments: args });
    assert(!result.isError);
    return JSON.parse(result.content[0].text);
  }
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    const first = await call('search_book', { query: 'Silver Shuttle' });
    const key = first.hits[0].snippet.match(/route (KEY\d+)/)[1];
    const second = await call('search_book', { query: key, from_page: 2 });
    const page = second.hits[0].page;
    const read = await call('read_page', { page });
    return (
      read.excerpt +
      ' [p. 1](#page-1) [p. ' +
      page +
      '](#page-' +
      page +
      ') [unknown](#page-2) [p. 5](https://example.org/elsewhere)'
    );
  } finally {
    await client.close();
  }
}
