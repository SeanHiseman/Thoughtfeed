module.exports = {
  testEnvironment: 'node',
  transform: {
    '^.+\\.js$': '<rootDir>/tests/transform.cjs'
  },
  moduleNameMapper: {
    '.*[\\/]databaseSetup\\.js$': '<rootDir>/tests/testDb.js',
    '^nodemailer$': '<rootDir>/__mocks__/nodemailer.js',
    '^openai$': '<rootDir>/__mocks__/openai.js',
    '^stripe$': '<rootDir>/__mocks__/stripe.js',
    '^node-cron$': '<rootDir>/__mocks__/node-cron.js',
    '^sharp$': '<rootDir>/__mocks__/sharp.js',
    '^passport-google-oauth20$': '<rootDir>/__mocks__/passport-google-oauth20.js',
    '^@anthropic-ai/sdk(/.*)?$': '<rootDir>/__mocks__/@anthropic-ai/sdk.js',
    '^@aws-sdk/client-s3(/.*)?$': '<rootDir>/__mocks__/@aws-sdk/client-s3.js',
    '^@aws-sdk/s3-request-presigner(/.*)?$': '<rootDir>/__mocks__/@aws-sdk/s3-request-presigner.js',
    '^@napi-rs/canvas(/.*)?$': '<rootDir>/__mocks__/@napi-rs/canvas.js',
    '^@xenova/transformers(/.*)?$': '<rootDir>/__mocks__/@xenova/transformers.js',
    '^wink-nlp$': '<rootDir>/__mocks__/wink-nlp.js',
    '^wink-eng-lite-web-model$': '<rootDir>/__mocks__/wink-eng-lite-web-model.js',
    '^natural$': '<rootDir>/__mocks__/natural.js',
    '^sentiment$': '<rootDir>/__mocks__/sentiment.js',
    '^pdf-parse$': '<rootDir>/__mocks__/pdf-parse.js',
    '^pdfjs-dist$': '<rootDir>/__mocks__/pdfjs-dist.js',
    '^bottleneck$': '<rootDir>/__mocks__/bottleneck.js'
  },
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
  testMatch: ['<rootDir>/tests/routes/**/*.test.js'],
  testTimeout: 15000,
  forceExit: true,
  clearMocks: true,
  reporters: ['default', '<rootDir>/tests/reporter.cjs']
};
