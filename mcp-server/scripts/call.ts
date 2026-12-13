/**
 * Dev helper: start devdigest-mcp over stdio (like a real client does) and call
 * one tool, or list the tools.
 *
 *   pnpm call                       # tools/list: names, annotations, schema sizes
 *   pnpm call list_agents
 *   pnpm call get_findings '{"repo":"ai-agentic-engineering-neo/dev-digest","pr":3,"agent":"Security Reviewer"}'
 */
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const [tool, rawArgs] = process.argv.slice(2);
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['--import', 'tsx', new URL('../src/index.ts', import.meta.url).pathname],
  env: { ...process.env } as Record<string, string>,
  stderr: 'inherit',
});
const client = new Client({ name: 'devdigest-call', version: '0.0.0' });
await client.connect(transport);

if (!tool) {
  const { tools } = await client.listTools();
  for (const t of tools) {
    const size = JSON.stringify(t).length;
    process.stdout.write(`${t.name.padEnd(18)} ${String(size).padStart(5)} chars  ${JSON.stringify(t.annotations)}\n`);
  }
  process.stdout.write(`instructions: ${client.getInstructions()}\n`);
} else {
  const res = await client.callTool(
    { name: tool, arguments: rawArgs ? JSON.parse(rawArgs) : {} },
    {
      timeout: 120_000,
      resetTimeoutOnProgress: true,
      maxTotalTimeout: 900_000,
      onprogress: (p) => process.stderr.write(`progress: ${p.message ?? p.progress}\n`),
    },
  );
  process.stdout.write(JSON.stringify(res.isError ? res : (res.structuredContent ?? res.content), null, 2) + '\n');
}
await client.close();
