export const callOpenAI = jest.fn().mockResolvedValue({
  choices: [{ message: { content: '{"result": "mock"}' } }]
});

export const logTokenCost = jest.fn().mockResolvedValue(null);
export const callGrokAPI = jest.fn().mockResolvedValue('mock response');
