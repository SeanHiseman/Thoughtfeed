export const extractPdfText = jest.fn().mockResolvedValue('Mock PDF text');
export const extractPdfContent = jest.fn().mockResolvedValue({ text: 'Mock PDF text', images: [] });
export const extractImageContent = jest.fn().mockResolvedValue('Mock image content');
