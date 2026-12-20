/**
 * CI module constants: target file paths, branch names, limits, timeouts, action versions.
 */

export const CI_BRANCH = 'devdigest/ci';
export const SETUP_PR_TITLE = 'Add DevDigest CI review';
export const WORKFLOW_FILE = 'devdigest-review.yml';
export const ARTIFACT_NAME = 'devdigest-result';
export const RESULT_FILE = 'devdigest-result.json';

// Target file paths
export const CI_MANIFEST_DIR = '.devdigest/agents';
export const CI_SKILLS_DIR = '.devdigest/skills';
export const CI_RUNNER_DIR = '.devdigest/runner';
export const CI_RUNNER_ENTRY = 'index.js';
export const CI_MEMORY_FILE = '.devdigest/memory.jsonl';

// GitHub Actions
export const GHA_WORKFLOW_PATH = `.github/workflows/${WORKFLOW_FILE}`;

// CircleCI
export const CIRCLE_CONFIG_PATH = '.circleci/config.yml';

// Jenkins
export const JENKINS_PATH = 'Jenkinsfile';

// Generic CLI
export const CLI_SCRIPT_PATH = '.devdigest/run-review.sh';

// Pinned GitHub Actions versions (looked up 2026-12-20)
export const PINNED_CHECKOUT_ACTION = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
export const PINNED_SETUP_NODE_ACTION = 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce';
export const PINNED_UPLOAD_ARTIFACT_ACTION = 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9';

// Timeout and limits
export const JOB_TIMEOUT_MINUTES = 10;
export const MEMORY_LINES_MAX = 200;
export const MEMORY_BYTES_MAX = 256 * 1024;
export const MEMORY_CONTENT_MAX = 2000;
export const CI_FILE_MAX = 64 * 1024;
export const ARTIFACT_ZIP_MAX = 1024 * 1024;
export const ARTIFACT_JSON_MAX = 256 * 1024;
export const RUNS_LIST_MAX = 200;
export const RUNNER_BUNDLE_MAX = 5 * 1024 * 1024;

// Skill slug and memory entry limits
export const MEMORY_ENTRIES_MAX = 10;
export const MEMORY_TOKENS_MAX = 2000;
export const FINDINGS_MAX = 50;
export const FINDINGS_TITLE_MAX = 200;
export const LOG_LINES_MAX = 200;
export const LOG_MSG_MAX = 500;
export const PR_TITLE_MAX = 256;
export const AGENT_SLUG_MAX = 64;

/** Shown as the agent of a CI run whose agent was deleted. */
export const DELETED_AGENT_NAME = '—';
