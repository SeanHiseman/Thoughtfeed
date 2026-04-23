const babelJest = require('babel-jest');

const transformer = babelJest.default.createTransformer({
  presets: [['@babel/preset-env', { targets: { node: 'current' } }]]
});

module.exports = {
  process(src, filename, options) {
    const patched = src
      // Strip ESM compat shims that reference import.meta.url (already globals in CJS)
      .replace(/^.*const\s+__filename\s*=\s*fileURLToPath\s*\(\s*import\.meta\.url\s*\)\s*;?\s*$/mg, '')
      .replace(/^.*const\s+__dirname\s*=\s*path\.dirname\s*\(\s*__filename\s*\)\s*;?\s*$/mg, '')
      .replace(/^.*const\s+require\s*=\s*createRequire\s*\(\s*import\.meta\.url\s*\)\s*;?\s*$/mg, '')
      // Replace any remaining import.meta.url references
      .replace(/import\.meta\.url/g, "require('url').pathToFileURL(__filename).href")
      .replace(/import\.meta\.env/g, '(process.env)');
    return transformer.process(patched, filename, options);
  }
};
