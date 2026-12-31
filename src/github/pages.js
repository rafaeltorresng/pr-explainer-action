const { existsSync, mkdirSync, copyFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

function sanitizePrNumber(prNumber) {
  const value = String(prNumber || '').trim();
  if (!/^[0-9]+$/.test(value)) {
    throw new Error(`Invalid PR number for Pages output: "${prNumber}"`);
  }
  return value;
}

/** Puts the report in a folder ready for GitHub Pages. Deploying it is up to the caller. */
function preparePagesFile({ generatedHtmlPath, pagesDistDir, prNumber }) {
  if (!generatedHtmlPath || !existsSync(generatedHtmlPath)) {
    throw new Error(`Generated HTML file not found: ${generatedHtmlPath}`);
  }

  const safePrNumber = sanitizePrNumber(prNumber);
  const distDir = resolve(pagesDistDir || 'pages-dist');

  const targetDir = join(distDir, 'pr-explains', `pr-${safePrNumber}`);
  mkdirSync(targetDir, { recursive: true });
  const targetFile = join(targetDir, 'index.html');
  copyFileSync(generatedHtmlPath, targetFile);
  return targetFile;
}

module.exports = { preparePagesFile };
