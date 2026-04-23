const createCanvas = jest.fn(() => ({
  getContext: jest.fn(() => ({
    fillRect: jest.fn(),
    fillStyle: '',
    font: '',
    fillText: jest.fn(),
    drawImage: jest.fn()
  })),
  toBuffer: jest.fn().mockReturnValue(Buffer.alloc(100))
}));

const loadImage = jest.fn().mockResolvedValue({});

module.exports = { createCanvas, loadImage };
