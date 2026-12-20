import { CiTarget, CiTrigger, CiPostAs } from '@devdigest/shared';
import {
  GHA_WORKFLOW_PATH,
  CIRCLE_CONFIG_PATH,
  JENKINS_PATH,
  CLI_SCRIPT_PATH,
  PINNED_CHECKOUT_ACTION,
  PINNED_SETUP_NODE_ACTION,
  PINNED_UPLOAD_ARTIFACT_ACTION,
  JOB_TIMEOUT_MINUTES,
  ARTIFACT_NAME,
  RESULT_FILE,
  WORKFLOW_FILE,
} from '../constants.js';

/**
 * Generate GitHub Actions workflow YAML for the devdigest review job.
 * Features:
 * - `on: pull_request` only (no push)
 * - Pull-request-only triggers (opened, synchronize, reopened)
 * - Base-commit checkout without credentials
 * - Exact permissions (contents: read, pull-requests: write)
 * - Fork skip: `github.event.pull_request.head.repo.full_name == github.repository`
 * - Pinned action versions with 40-hex commit SHAs
 * - 10-minute timeout
 * - Environment variables: OPENROUTER_API_KEY, GITHUB_TOKEN, PR_NUMBER, DEVDIGEST_CI_SYSTEM, DEVDIGEST_POST_AS
 */
export function generateGhaWorkflow(input: {
  triggers: CiTrigger[];
  postAs: CiPostAs;
}): string {
  const triggerTypes = input.triggers.join(', ');

  return `# DevDigest Review
# This workflow runs the DevDigest CI reviewer on pull requests.
# Generated on $(date -u +'%Y-%m-%d %H:%M:%S UTC')

name: DevDigest Review

on:
  pull_request:
    types: [${triggerTypes}]

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: devdigest-\${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  review:
    name: DevDigest Review
    runs-on: ubuntu-latest
    timeout-minutes: ${JOB_TIMEOUT_MINUTES}
    if: github.event.pull_request.head.repo.full_name == github.repository

    steps:
      - name: Checkout base branch
        uses: ${PINNED_CHECKOUT_ACTION}
        with:
          ref: \${{ github.event.pull_request.base.sha }}
          persist-credentials: false

      - name: Check for runner bundle
        id: check-runner
        run: |
          if [ -f .devdigest/runner/index.js ]; then
            echo "present=true" >> \$GITHUB_OUTPUT
          else
            echo "present=false" >> \$GITHUB_OUTPUT
            echo "::notice::DevDigest Review setup PR must be merged first"
          fi

      - name: Setup Node.js
        if: steps.check-runner.outputs.present == 'true'
        uses: ${PINNED_SETUP_NODE_ACTION}
        with:
          node-version: '22'

      - name: Run DevDigest Review
        if: steps.check-runner.outputs.present == 'true'
        env:
          OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: \${{ github.token }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          DEVDIGEST_CI_SYSTEM: gha
          DEVDIGEST_POST_AS: ${input.postAs}
        run: node .devdigest/runner/index.js

      - name: Upload artifact
        if: always() && steps.check-runner.outputs.present == 'true'
        uses: ${PINNED_UPLOAD_ARTIFACT_ACTION}
        with:
          name: ${ARTIFACT_NAME}
          path: ${RESULT_FILE}
          if-no-files-found: ignore
`;
}

/**
 * Generate CircleCI config snippet for the devdigest review.
 * Features:
 * - Comment warning about checked-out .devdigest/ being used
 * - Non-PR builds skipped before the runner starts
 * - Environment variables set at job level
 * - Artifact storing (store_artifacts)
 */
export function generateCircleCiConfig(input: {
  postAs: CiPostAs;
  repo: string;
}): string {
  return `# DevDigest Review Step
# Add this job to your .circleci/config.yml
# Note: This CI system checks out the PR's .devdigest/ configuration,
# allowing the PR to modify its own reviewer settings.
# For base-commit isolation, use GitHub Actions (see docs).
#
# Requires environment variables:
# - OPENROUTER_API_KEY (repo or org secret)
# - GITHUB_TOKEN (repo or org secret; needs Contents, Pull Requests, Workflows permissions)

jobs:
  devdigest-review:
    docker:
      - image: cimg/node:22.0
    steps:
      - checkout
      - run:
          name: Check for PR
          command: |
            if [ -z "\$CIRCLE_PULL_REQUEST" ]; then
              echo "Not a pull request build, skipping DevDigest Review"
              exit 0
            fi
            PR_NUMBER=\${CIRCLE_PULL_REQUEST##*/}
            echo "\$PR_NUMBER" > /tmp/pr_number
      - run:
          name: Run DevDigest Review
          environment:
            GITHUB_REPOSITORY: "${input.repo}"
            DEVDIGEST_CI_SYSTEM: circle
            DEVDIGEST_POST_AS: ${input.postAs}
            PR_HEAD_SHA: \$CIRCLE_SHA1
          command: |
            if [ ! -f /tmp/pr_number ]; then
              echo "Not a pull request build"
              exit 0
            fi
            PR_NUMBER=\$(cat /tmp/pr_number)
            export PR_NUMBER
            node .devdigest/runner/index.js
      - store_artifacts:
          path: ${RESULT_FILE}
`;
}

/**
 * Generate Jenkins Declarative Pipeline snippet for devdigest review.
 * Features:
 * - Comment warning about checked-out .devdigest/ being used
 * - Non-PR builds skipped
 * - withCredentials for secrets
 * - Single-quoted sh steps to avoid shell expansion
 */
export function generateJenkinsfile(input: {
  postAs: CiPostAs;
  repo: string;
}): string {
  return `// DevDigest Review Stage
// Add this stage to your Jenkinsfile
// Note: This CI system checks out the PR's .devdigest/ configuration,
// allowing the PR to modify its own reviewer settings.
// For base-commit isolation, use GitHub Actions (see docs).
//
// Requires credentials in Jenkins:
// - OPENROUTER_API_KEY (secret text)
// - GITHUB_TOKEN (secret text; needs Contents, Pull Requests, Workflows permissions)

stage('DevDigest Review') {
  steps {
    script {
      if (env.CHANGE_ID == null) {
        echo 'Not a pull request build, skipping DevDigest Review'
      } else {
        withCredentials([
          string(credentialsId: 'OPENROUTER_API_KEY', variable: 'OPENROUTER_API_KEY'),
          string(credentialsId: 'GITHUB_TOKEN', variable: 'GITHUB_TOKEN')
        ]) {
          sh '''
            export GITHUB_REPOSITORY="${input.repo}"
            export DEVDIGEST_CI_SYSTEM=jenkins
            export DEVDIGEST_POST_AS=${input.postAs}
            export PR_NUMBER=\$CHANGE_ID
            export PR_HEAD_SHA=\$GIT_COMMIT
            node .devdigest/runner/index.js
          '''
        }
      }
    }
  }
  post {
    always {
      archiveArtifacts artifacts: '${RESULT_FILE}', allowEmptyArchive: true
    }
  }
}
`;
}

/**
 * Generate a generic CLI bash script for running devdigest review locally or in custom CI.
 * Features:
 * - Requires --pr argument
 * - Exit 2 on bad usage
 * - Environment variables: PR_NUMBER, PR_HEAD_SHA, etc.
 * - Fail-closed on missing API key
 */
export function generateCliScript(input: {
  postAs: CiPostAs;
  repo: string;
}): string {
  return `#!/bin/bash
set -euo pipefail

# DevDigest Review CLI Script
# Usage: .devdigest/run-review.sh --pr <pr-number>
#
# Requires environment variables:
# - OPENROUTER_API_KEY (required)
# - GITHUB_TOKEN (required; needs Contents, Pull Requests, Workflows permissions)
#
# Examples:
#   OPENROUTER_API_KEY=sk-... GITHUB_TOKEN=gh_... .devdigest/run-review.sh --pr 123
#   OPENROUTER_API_KEY=\${{ secrets.OPENROUTER_API_KEY }} GITHUB_TOKEN=\${{ github.token }} bash .devdigest/run-review.sh --pr \${{ github.event.pull_request.number }}

# Parse arguments
if [[ \$# -ne 2 || \$1 != "--pr" ]]; then
  echo "Usage: .devdigest/run-review.sh --pr <pr-number>"
  exit 2
fi

PR_NUMBER=\$2

# Validate PR number
if ! [[ \$PR_NUMBER =~ ^[1-9][0-9]*\$ ]]; then
  echo "Invalid PR number: \$PR_NUMBER"
  exit 2
fi

# Check for required environment variables
if [ -z "\${OPENROUTER_API_KEY:-}" ]; then
  echo "Error: OPENROUTER_API_KEY not set"
  exit 1
fi

if [ -z "\${GITHUB_TOKEN:-}" ]; then
  echo "Error: GITHUB_TOKEN not set"
  exit 1
fi

# Set up environment
export GITHUB_REPOSITORY="${input.repo}"
export DEVDIGEST_CI_SYSTEM=cli
export DEVDIGEST_POST_AS=${input.postAs}
export PR_HEAD_SHA=\$(git rev-parse HEAD)

# Run the reviewer
node .devdigest/runner/index.js
`;
}

/**
 * Select the appropriate CI file generator based on target.
 */
export function generateCiFile(input: {
  target: CiTarget;
  triggers: CiTrigger[];
  postAs: CiPostAs;
  repo: string;
}): { path: string; contents: string } {
  switch (input.target) {
    case 'gha':
      return {
        path: GHA_WORKFLOW_PATH,
        contents: generateGhaWorkflow({ triggers: input.triggers, postAs: input.postAs }),
      };
    case 'circle':
      return {
        path: CIRCLE_CONFIG_PATH,
        contents: generateCircleCiConfig({ postAs: input.postAs, repo: input.repo }),
      };
    case 'jenkins':
      return {
        path: JENKINS_PATH,
        contents: generateJenkinsfile({ postAs: input.postAs, repo: input.repo }),
      };
    case 'cli':
      return {
        path: CLI_SCRIPT_PATH,
        contents: generateCliScript({ postAs: input.postAs, repo: input.repo }),
      };
  }
}
