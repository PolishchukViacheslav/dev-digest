/**
 * Onion Architecture guard for server/src — the enforcement half of the
 * `onion-architecture` skill (.claude/skills/onion-architecture/SKILL.md).
 * Rule names below carry the rule ids (R1…R10) used in that skill.
 *
 *   pnpm arch:check      → fails on NEW violations (known ones live in the baseline)
 *   pnpm arch:baseline   → rewrite .dependency-cruiser-known-violations.json
 *                          (only after FIXING violations — never to hide new ones)
 *
 * File roles inside src/modules/<name>/ (flat by default, sub-folders allowed):
 *   domain       domain.ts | domain/** | constants.ts | helpers.ts
 *   ports        ports.ts | types.ts
 *   application  service.ts | *.service.ts | application/**
 *   infra        repository.ts | repository/** | *.repo.ts | mapper.ts | infrastructure/**
 *   driving      routes.ts
 *   wiring       wiring.ts  (module-level composition root, exempt)
 */

const MOD = '^src/modules/[^/]+/';

const DOMAIN = `${MOD}(domain\\.ts$|domain/|constants\\.ts$|helpers\\.ts$)`;
const APPLICATION = `${MOD}(service\\.ts$|[^/]+\\.service\\.ts$|application/)`;
const INFRA = `${MOD}(repository\\.ts$|repository/|[^/]+\\.repo\\.ts$|mapper\\.ts$|infrastructure/)`;
const ROUTES = `${MOD}routes\\.ts$`;
const WIRING = `${MOD}wiring\\.ts$`;

/** Frameworks, drivers and SDKs — the outermost ring. */
const FRAMEWORKS =
  '(^|/)node_modules/(fastify|@fastify/|fastify-[^/]+|drizzle-orm|postgres|octokit|@octokit/|openai|@anthropic-ai/|simple-git|p-queue|@ast-grep/|@vscode/ripgrep|js-tiktoken|dotenv)';
const IO_CORE = '^(node:)?(fs|fs/promises|child_process|net|http|https|dgram|worker_threads)$';
/** Platform files that do I/O or hold global state; the rest of platform/ is pure utility. */
const PLATFORM_IO = '^src/platform/(container|jobs|sse|config|prompts|contained-read|run-logger)\\.ts$';

module.exports = {
  forbidden: [
    {
      name: 'R1-domain-is-pure',
      comment:
        'Domain (domain/constants/helpers) is the centre of the onion: no frameworks, DB, adapters, I/O, ' +
        'Container or outer-ring module files. Move row↔DTO mapping to mapper.ts, I/O to a port.',
      severity: 'error',
      from: { path: DOMAIN },
      to: {
        path: [
          FRAMEWORKS,
          IO_CORE,
          '^src/(db|adapters)/',
          PLATFORM_IO,
          `${MOD}(routes|service|repository|mapper|wiring|run-executor)\\.ts$`,
          `${MOD}(repository|application|infrastructure)/`,
        ],
      },
    },
    {
      name: 'R2-routes-are-thin',
      comment:
        'routes.ts is a driving adapter: Zod schema → getContext → ONE service call. ' +
        'No Drizzle, no db/*, no repositories. Put queries in repository.ts behind a port and call them from service.ts.',
      severity: 'error',
      from: { path: ROUTES },
      to: {
        path: [
          '(^|/)node_modules/(drizzle-orm|postgres)/',
          '^src/db/',
          `${MOD}(repository\\.ts$|repository/|[^/]+\\.repo\\.ts$|mapper\\.ts$|infrastructure/)`,
        ],
      },
    },
    {
      name: 'R3-application-depends-on-ports',
      comment:
        'service.ts (use cases) receives narrow ports via its constructor (wired in wiring.ts), not the whole ' +
        'Container and not concrete Drizzle repositories. Declare what it needs in ports.ts.',
      severity: 'error',
      from: { path: APPLICATION },
      to: {
        path: [
          '(^|/)node_modules/(fastify|@fastify/|drizzle-orm|postgres)',
          '^src/db/',
          '^src/adapters/',
          '^src/platform/container\\.ts$',
          INFRA,
          ROUTES,
        ],
      },
    },
    {
      name: 'R4-persistence-only-in-infrastructure',
      comment:
        'Drizzle, postgres and db/* (schema, rows, client) are imported only by repositories/mappers. ' +
        'Files without a clear role (e.g. feature-models.ts, run-executor.ts) talk to persistence through a ' +
        'repository port too. (Domain, routes and services are covered by R1–R3, so they are skipped here.)',
      severity: 'error',
      from: { path: MOD, pathNot: [INFRA, WIRING, DOMAIN, ROUTES, APPLICATION] },
      to: { path: ['(^|/)node_modules/(drizzle-orm|postgres)/', '^src/db/'] },
    },
    {
      name: 'R8-no-cross-module-internals',
      comment:
        "A module may import another module only through its public surface (index.ts / types.ts / ports.ts). " +
        'Shared server-internal things go to modules/_shared/.',
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/', pathNot: '^src/modules/_shared/' },
      to: {
        path: '^src/modules/[^/]+/',
        pathNot: ['^src/modules/$1/', '^src/modules/_shared/', '^src/modules/[^/]+/(index|types|ports)\\.ts$'],
      },
    },
    {
      name: 'R7-adapters-do-not-know-modules',
      comment:
        'adapters/* implement ports from vendor/shared/adapters.ts (or a module ports.ts). They must not reach ' +
        'into feature modules — pass what they need as constructor options instead.',
      severity: 'error',
      from: { path: '^src/adapters/' },
      to: { path: '^src/modules/', pathNot: '^src/modules/[^/]+/(types|ports)\\.ts$' },
    },
    {
      name: 'R9-platform-does-not-know-modules',
      comment: 'Only the composition root (platform/container.ts) may import feature modules.',
      severity: 'error',
      from: { path: '^src/platform/', pathNot: '^src/platform/container\\.ts$' },
      to: { path: '^src/modules/' },
    },
    {
      name: 'R10-shared-contracts-stay-portable',
      comment:
        'vendor/shared is consumed by the client and reviewer-core: it may not import server internals or server-only libraries.',
      severity: 'error',
      from: { path: '^src/vendor/shared/' },
      to: {
        path: ['^src/(modules|platform|adapters|db)/', '(^|/)node_modules/(fastify|@fastify/|drizzle-orm|postgres)'],
      },
    },
    {
      name: 'no-circular',
      comment: 'Cycles usually mean a dependency points outward. Informational for now.',
      severity: 'warn',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.json' },
    // Type-only imports count: a Drizzle row type leaking into the core is exactly what R1/R4 catch.
    tsPreCompilationDeps: true,
    doNotFollow: { path: ['(^|/)node_modules/', '^\\.\\./reviewer-core/'] },
    exclude: { path: ['^src/db/migrations/'] },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
      extensions: ['.ts', '.js', '.mjs', '.cjs', '.json', '.d.ts'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
