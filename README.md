# PR Explainer

A GitHub Action that explains each pull request on one page, so you can understand the change before you approve it.

[![The explanation of a pull request: a one-sentence summary, the behaviour before and after, and links to the lines to read first](public/artifact-preview.png)](https://rafaeltorres.dev/pr-explainer-action/report/)

**[Read a real page](https://rafaeltorres.dev/pr-explainer-action/report/)** · [Landing page](https://rafaeltorres.dev/pr-explainer-action/) · [Video of the first version](https://rafaeltorres.dev/projects/pr-explainer/demo.mp4)

The page has, in this order:

1. **The change in one sentence**, how the code behaved before and after, and the lines to read first.
2. **The idea.** You guess what the new code does with one input, then read why.
3. **One real value** followed through the old code and the new code, up to where the two part.
4. **The code**, in the order that explains it, with the words beside the real lines.
5. **What to check**: places where the description and the code disagree, risks, and questions for the author.
6. **A quiz** about this change.

Sections with nothing to say are left out. The page is a single HTML file that works offline and makes no network requests. It comes in English and Brazilian Portuguese.

## Install

Save your AI key as a repository secret, then add this file to your default branch as `.github/workflows/explain-pr.yml`:

```yaml
name: explain-pr

on:
  pull_request:
    types: [opened, reopened, ready_for_review, synchronize, edited]
  issue_comment:
    types: [created]

jobs:
  explain:
    if: |
      github.event.pull_request.head.repo.full_name == github.repository ||
      (github.event.issue.pull_request && startsWith(github.event.comment.body, '/explain'))
    runs-on: ubuntu-latest
    concurrency:
      group: explain-${{ github.event.pull_request.number || github.event.issue.number }}
    permissions:
      contents: read
      issues: write
      pull-requests: write
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: rafaeltorresng/pr-explainer-action@v1
        with:
          ai_provider: openrouter
          ai_api_key: ${{ secrets.OPENROUTER_API_KEY }}
          language: en
```

The next pull request you open gets a short comment that links to its page.

**Pull requests from forks** do not start on their own, because GitHub does not give them your secrets. Comment `/explain` to get the page for one. The same goes for a pull request with merge conflicts. New commits on a fork do not mark the comment as outdated, so check the commit it names.

**Coming from 1.1 or earlier?** Replace your workflow file with the one above. Those versions wrote the page again on every push. Now new commits only mark it as outdated, and `/explain` writes it again, which needs the `issue_comment` event.

**If your file says `pull_request_target`**, replace it too. This README showed that event in November and December 2026, and GitHub now [blocks it by default](https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/) in public repositories.

### Providers

| `ai_provider` | Default model |
| --- | --- |
| `openrouter` (default) | `deepseek/deepseek-v4.1-flash` |
| `anthropic` | `claude-sonnet-5-6` |
| `openai` | `gpt-6-luna` |
| `gemini` | `gemini-3.5-flash-lite` |
| `xai` | `grok-4.3` |
| `featherless` | `deepseek-ai/DeepSeek-V4.1-Flash` |

Set `ai_model` to use another model, or `ai_base_url` for any OpenAI-compatible endpoint. Only Featherless and OpenRouter have been tested with real requests; the others are covered by tests against recorded formats.

## When it runs

| What happens | What the Action does |
| --- | --- |
| A pull request from a branch of the repository is opened, reopened or marked ready | Writes the page and comments. |
| New commits, or a new base branch | Marks the comment as outdated. No AI request. |
| Someone with write access comments `/explain` | Writes the page again for the latest commit. |
| Anyone else comments `/explain` | Replies that it needs write access. No AI request. |
| The diff is above `max_lines`, or has only lockfiles and generated files | Says so in a comment. No AI request. |

There is one comment per pull request, and it is updated in place.

## What to know before using it

- **It can be wrong.** References to lines that do not exist are dropped, and the code on the page is copied from the repository, not written by the model. A second pass then compares the text with the diff and answers the quiz without seeing the marked answers. Questions that come out different are dropped. The text can still be wrong. [How it was tested](docs/review-limitations.md).
- **It is not a reviewer.** It does not hunt for bugs, comment on lines or approve anything.
- **Your code goes to the AI provider you choose.** That means the title, the description, the diff and up to six full files. Files that usually hold secrets, such as `.env` and private keys, are left out by name. A secret pasted into ordinary code is not detected.
- **The page is a workflow artifact.** Opening it needs read access to the repository, and GitHub deletes it after `retention_days`.
- **It costs what your provider charges.** Each page shows its own tokens and cost.

## Inputs

| Input | Default | |
| --- | --- | --- |
| `ai_provider` | `openrouter` | One of the providers above. |
| `ai_api_key` | | Key for that provider. |
| `ai_model` | | Model to use instead of the provider's default. |
| `ai_base_url` | | Base URL of an OpenAI-compatible endpoint. |
| `language` | `en` | `en` or `pt-BR`. |
| `fact_check` | `true` | Check the draft in a second pass. Sends about four more requests and roughly doubles the cost. |
| `comment_on_pr` | `true` | Post and update the comment. |
| `max_lines` | `15000` | Largest diff to explain, in added plus deleted lines. |
| `enable_context_retrieval` | `true` | Also send full versions of the most changed files, and scripts a changed workflow runs. |
| `max_context_files` | `6` | How many of those files to send. |
| `max_context_bytes` | `49152` | Their total size. |
| `max_output_tokens` | `32768` | Limit per request, reasoning included. |
| `output_file` | `pr-explanation.html` | Name of the page. |
| `markdown_output_file` | `pr-explanation.md` | Name of the comment file. |
| `artifact_name` | `pr-explanation-html` | Setting it uploads the page as a zip with this name. Otherwise the HTML is uploaded as it is and the artifact has the name of the file. |
| `zip_artifact` | `false` | Upload a zip without choosing a name. |
| `retention_days` | `14` | How long GitHub keeps the page. |
| `mode` | `auto` | `auto` follows the event. `generate`, `outdated` and `skip` force one behaviour, for CI. |
| `base_ref` | | Base branch for the diff outside pull request events. |
| `github_token` | `${{ github.token }}` | Token used to comment. |
| `publish_pages` | `false` | Also prepare a folder for GitHub Pages. The Action does not deploy it. |
| `pages_output_dir` | `pages-dist` | That folder. |
| `pages_deployment_url` | | An `https` address where you publish the page. The comment links there instead of to the artifact. |
| `openrouter_api_key` | | Same as `ai_api_key` with OpenRouter. Kept for older workflows. |
| `openrouter_model` | | Same as `ai_model` with OpenRouter. Kept for older workflows. |

## Outputs

| Output | |
| --- | --- |
| `artifact_url` | Link to the page. |
| `artifact_name` | Name of the artifact. |
| `citations_found` | Code references that exist in the commit, out of those the model gave, such as `24/25`. |
| `cost_usd` | Cost in USD, when the provider reports it. |
| `tokens_used` | Tokens across all requests. |
| `provider_used`, `model_used` | What wrote the page. |
| `lifecycle_mode` | `generate`, `outdated`, `denied` or `skip`. |
| `should_run` | `false` when the diff was too large or had nothing to explain. |
| `lines_changed` | Added plus deleted lines. |
| `pr_number`, `commit_sha` | What was explained. |
| `context_files_count` | Full files sent along with the diff. |
| `markdown_output_file`, `pages_output_file` | Paths of the other files written. |

## Where the idea comes from

Inspired by Geoffrey Litt's talk and essay ["Understanding is the new bottleneck"](https://geoffreylitt.com/2026/07/02/understanding-is-the-new-bottleneck) (July 2026) and his `explain-diff` skill, which introduced the background, intuition, code and quiz structure used here. This is an independent project, not affiliated with or endorsed by Geoffrey Litt or Notion.

## Development

It needs [Bun](https://bun.sh) and has no dependencies.

```bash
bun test
```

```bash
bun site/build.js
```

The second command builds the landing page into `site/dist`, with an example report made by the same code the Action runs.

## License

MIT © Rafael Torres. The fonts in the page, EB Garamond and Geist, use the [SIL Open Font License](src/render/assets/fonts).
