const getDocument = jest.fn().mockReturnValue({
  promise: Promise.resolve({
    numPages: 1,
    getPage: jest.fn().mockResolvedValue({
      getTextContent: jest.fn().mockResolvedValue({ items: [{ str: 'Mock PDF text' }] }),
      getOperatorList: jest.fn().mockResolvedValue({ fnArray: [], argsArray: [] }),
      commonObjs: { has: jest.fn().mockReturnValue(false) },
      objs: { has: jest.fn().mockReturnValue(false) }
    })
  })
});

module.exports = { getDocument };
module.exports.default = { getDocument };
