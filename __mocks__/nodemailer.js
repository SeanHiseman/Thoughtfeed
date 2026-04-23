const mockTransport = {
  verify: jest.fn((cb) => cb && cb(null, true)),
  sendMail: jest.fn().mockResolvedValue({ messageId: 'mock-message-id' })
};

const createTransport = jest.fn(() => mockTransport);

module.exports = { createTransport };
module.exports.default = { createTransport };
