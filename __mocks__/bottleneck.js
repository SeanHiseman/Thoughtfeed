const Bottleneck = jest.fn().mockImplementation(() => ({
  schedule: jest.fn(fn => fn())
}));

module.exports = Bottleneck;
module.exports.default = Bottleneck;
