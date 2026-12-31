/** The workflow file people copy. The README shows the same one, and a test keeps them equal. */

const PROVIDERS = [
  ['openrouter', 'OpenRouter', 'OPENROUTER_API_KEY'],
  ['anthropic', 'Anthropic', 'ANTHROPIC_API_KEY'],
  ['openai', 'OpenAI', 'OPENAI_API_KEY'],
  ['gemini', 'Google Gemini', 'GEMINI_API_KEY'],
  ['xai', 'xAI', 'XAI_API_KEY'],
  ['featherless', 'Featherless', 'FEATHERLESS_API_KEY']
];

function workflow({ provider = 'openrouter', secret = 'OPENROUTER_API_KEY', language = 'en' } = {}) {
  return `name: explain-pr

on:
  pull_request_target:
    types: [opened, reopened, ready_for_review, synchronize, edited]
  issue_comment:
    types: [created]

jobs:
  explain:
    if: |
      github.event_name == 'pull_request_target' ||
      (github.event.issue.pull_request && startsWith(github.event.comment.body, '/explain'))
    runs-on: ubuntu-latest
    concurrency:
      group: explain-\${{ github.event.pull_request.number || github.event.issue.number }}
    permissions:
      contents: read
      issues: write
      pull-requests: write
    steps:
      # The trusted base branch. Never check out the pull request here.
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: rafaeltorresng/pr-explainer-action@v1
        with:
          ai_provider: ${provider}
          ai_api_key: \${{ secrets.${secret} }}
          language: ${language}
`;
}

module.exports = { PROVIDERS, workflow };
