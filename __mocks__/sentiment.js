const Sentiment = jest.fn(() => ({
  analyze: jest.fn().mockReturnValue({ score: 0, comparative: 0, tokens: [], words: [], positive: [], negative: [] })
}));

module.exports = Sentiment;
module.exports.default = Sentiment;
