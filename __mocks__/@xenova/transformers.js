const pipeline = jest.fn().mockResolvedValue(
  jest.fn().mockResolvedValue([{ label: 'POSITIVE', score: 0.9 }])
);

module.exports = { pipeline };
