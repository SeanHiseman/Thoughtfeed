const Anthropic = jest.fn().mockImplementation(() => ({
  messages: {
    create: jest.fn().mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify({ title: 'Test', sections: [] }) }],
      usage: { input_tokens: 10, output_tokens: 10 }
    })
  }
}));

module.exports = Anthropic;
module.exports.default = Anthropic;
module.exports.Anthropic = Anthropic;
