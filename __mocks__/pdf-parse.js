const pdfParse = jest.fn().mockResolvedValue({ text: 'Mock PDF text content', numpages: 1 });

module.exports = pdfParse;
module.exports.default = pdfParse;
