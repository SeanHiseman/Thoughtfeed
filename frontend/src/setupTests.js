import '@testing-library/jest-dom';

// Silence console errors/warnings in tests
const originalError = console.error;
const originalWarn = console.warn;
beforeAll(() => {
  console.error = (...args) => {
    const msg = args[0];
    if (
      typeof msg === 'string' && (
        msg.includes('Warning: ReactDOM.render') ||
        msg.includes('act(') ||
        msg.includes('Not implemented: navigation') ||
        msg.includes('Warning: An update to') ||
        msg.includes('Warning: Cannot update')
      )
    ) return;
    originalError(...args);
  };
  console.warn = (...args) => {
    const msg = args[0];
    if (typeof msg === 'string' && msg.includes('Warning:')) return;
    originalWarn(...args);
  };
});
afterAll(() => {
  console.error = originalError;
  console.warn = originalWarn;
});
