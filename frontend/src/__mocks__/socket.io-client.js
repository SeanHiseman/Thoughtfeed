const mockSocket = {
  on: jest.fn(),
  emit: jest.fn(),
  off: jest.fn(),
  connect: jest.fn(),
  disconnect: jest.fn(),
  connected: false,
  id: 'mock-socket-id'
};

export const io = jest.fn(() => mockSocket);
export default io;
