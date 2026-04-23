const winkNlp = jest.fn(() => ({
  readDoc: jest.fn(() => ({
    tokens: () => ({ each: jest.fn(), out: jest.fn().mockReturnValue([]) }),
    sentences: () => ({ each: jest.fn(), out: jest.fn().mockReturnValue([]) }),
    entities: () => ({ out: jest.fn().mockReturnValue([]) }),
    out: jest.fn().mockReturnValue('')
  }))
}));

module.exports = winkNlp;
module.exports.default = winkNlp;
