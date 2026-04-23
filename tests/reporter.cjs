const fs = require('fs');
const path = require('path');

class FailedTestsReporter {
  onRunComplete(_contexts, results) {
    const failed = [];

    for (const suite of results.testResults) {
      const relPath = path.relative(process.cwd(), suite.testFilePath);
      for (const t of suite.testResults) {
        if (t.status === 'failed') {
          failed.push({ file: relPath, name: t.fullName, messages: t.failureMessages });
        }
      }
      if (suite.failureMessage && suite.testResults.length === 0) {
        failed.push({ file: relPath, name: '(suite failed to run)', messages: [suite.failureMessage] });
      }
    }

    const outDir = path.join(process.cwd(), 'tests');
    const outFile = path.join(outDir, 'failed-tests.log');

    if (failed.length === 0) {
      fs.writeFileSync(outFile, `All tests passed — ${new Date().toISOString()}\n`);
      return;
    }

    const lines = [
      `Failed Tests — ${new Date().toISOString()}`,
      `${'─'.repeat(70)}`,
      `Total failed: ${failed.length}`,
      '',
    ];

    for (const f of failed) {
      lines.push(`FAIL  ${f.name}`);
      lines.push(`      ${f.file}`);
      for (const msg of f.messages) {
        lines.push(msg.split('\n').map(l => `      ${l}`).join('\n'));
      }
      lines.push('');
    }

    fs.writeFileSync(outFile, lines.join('\n'));
    console.log(`\n  Failed test log → tests/failed-tests.log`);
  }
}

module.exports = FailedTestsReporter;
