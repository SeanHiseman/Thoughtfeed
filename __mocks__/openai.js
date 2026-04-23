const mockCreate = jest.fn().mockResolvedValue({
  choices: [{ message: { content: JSON.stringify({ title: 'Test Lesson', sections: [], concepts: [] }) } }],
  usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 }
});

const mockStream = {
  [Symbol.asyncIterator]: async function* () {
    yield { choices: [{ delta: { content: 'test' } }] };
  }
};

const OpenAI = jest.fn().mockImplementation(() => ({
  chat: {
    completions: {
      create: mockCreate
    }
  },
  audio: {
    transcriptions: {
      create: jest.fn().mockResolvedValue('transcription text')
    },
    speech: {
      create: jest.fn().mockResolvedValue({
        arrayBuffer: jest.fn().mockResolvedValue(Buffer.alloc(0))
      })
    }
  }
}));

OpenAI.toFile = jest.fn().mockResolvedValue({ name: 'test.webm' });
const toFile = OpenAI.toFile;

module.exports = OpenAI;
module.exports.default = OpenAI;
module.exports.toFile = toFile;
