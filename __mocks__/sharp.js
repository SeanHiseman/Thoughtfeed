const sharpInstance = {
  resize: jest.fn().mockReturnThis(),
  jpeg: jest.fn().mockReturnThis(),
  png: jest.fn().mockReturnThis(),
  webp: jest.fn().mockReturnThis(),
  toBuffer: jest.fn().mockResolvedValue(Buffer.alloc(100)),
  toFile: jest.fn().mockResolvedValue({ size: 100 }),
  metadata: jest.fn().mockResolvedValue({ width: 100, height: 100, format: 'jpeg' })
};

const sharp = jest.fn(() => sharpInstance);
sharp.cache = jest.fn();

module.exports = sharp;
module.exports.default = sharp;
