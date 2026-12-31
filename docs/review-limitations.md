# How it was tested

What was checked before this version, what the checks found, and what nobody has checked yet.

## How often the explanation is wrong

We generated eight explanations with `deepseek-ai/DeepSeek-V4.1-Flash` through Featherless: pull request #5 of this repository in English and in Portuguese, pull request #20 in Portuguese, and five small synthetic diffs. A different model (Claude) then compared the statements with the code, and ran the old and new versions where that was possible.

| | |
|---|---|
| Statements checked | about 466 |
| Wrong | 18 (4%) |
| Misleading | 20 (4%) |
| Questions with the wrong answer marked | 0 of 35 |
| Questions where the right answer is the longest option | 12 of 35 |

So expect a wrong sentence or two on a page. The worst one was in the largest pull request: the page repeated the author's account of a problem that the old code did not have.

An earlier round, before the second pass existed and with older prompts, had 27 wrong statements in about 659, also 4%. The second pass did fix real mistakes in these runs, and it dropped a question with two right answers. But eight explanations and a rough count do not show that it lowers the overall rate, and we do not claim that it does.

The second pass sends about four requests. Three compare parts of the text with the diff, and may only correct what a line proves wrong. The fourth answers the questions without seeing which answers are marked, and the code drops every question where the two disagree.

It can be turned off with `fact_check: false`. A part that fails is asked once more. If it fails again, the rest is still used, and the page does not claim that it was checked. That happened in two of the eight runs.

The example on the project page is one of these runs. The passages that the check found wrong or misleading were corrected by hand. They are listed in [corrections.json](../site/demo/corrections.json), next to the original answers.

## What the code guarantees

These do not depend on the model, and the tests cover them.

- Every cited line exists in the commit. A reference that cannot be found is dropped, and the page says how many were.
- The code on the page is copied from the diff or the repository. The model only sends file names and line numbers.
- The count of changed lines shown and not shown comes from the diff.
- Text from the model is escaped. The page has a security policy that blocks every network request.
- Mentions and issue references in the comment are broken, so an explanation cannot notify anyone.
- Files whose names suggest secrets are not sent to the provider.
- `/explain` needs write access. A failed permission lookup counts as no.
- A draft that is cut off or is not valid JSON is asked for again, and then fails the run. No half page is published.

## Seen in a browser

The report and the project page were opened in Chrome at five widths from 320 to 1440 pixels, in both languages, with and without JavaScript. There was no sideways scrolling and no console error. The quiz, the step-by-step figure and the menu were used with the keyboard alone.

## Seen on GitHub

[Pull request #21](https://github.com/rafaeltorresng/pr-explainer-action/pull/21) was explained by this version on a GitHub runner, with DeepSeek V4.1 Flash through OpenRouter. It took 3 minutes and 28 seconds and cost $0.129. All 37 code references were found in the diff, the page was uploaded and the comment was posted. The diff was too large to send whole, and one of the four checks was cut off. Nobody has checked every statement on that page.

[Pull request #22](https://github.com/rafaeltorresng/pr-explainer-action/pull/22) changed a few lines of documentation. It was explained when it was opened, for $0.020, and again after an `/explain` comment, for $0.014. The second run updated the same comment.

[Pull request #23](https://github.com/rafaeltorresng/pr-explainer-action/pull/23) came from a fork. It did not start on its own, as expected. After `/explain` it was explained for $0.016, with all 19 code references found. The workflow checked out `main`, not the fork.

## Not checked

- **The other providers.** Only Featherless and OpenRouter received real requests. OpenAI, Anthropic, xAI and Gemini are tested against recorded response formats.
- **Large pull requests.** The largest one checked against the code changed about 930 lines. Beyond the size limit, the Action sends part of the diff and says which files were left out.
- **Screen readers.** The markup was checked, but nobody has listened to it.
- **Whether it helps.** We have not measured if people review better after reading one of these pages.
