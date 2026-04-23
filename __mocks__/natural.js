const TfIdf = jest.fn(() => ({
  addDocument: jest.fn(),
  tfidfs: jest.fn()
}));

const PorterStemmer = { stem: jest.fn(word => word.toLowerCase()) };
const WordTokenizer = jest.fn(() => ({ tokenize: jest.fn(text => text.split(' ')) }));

module.exports = { TfIdf, PorterStemmer, WordTokenizer };
