export const UploadToS3 = jest.fn().mockResolvedValue({
  key: 'test/test-key.jpg',
  url: 'https://s3.amazonaws.com/test/test-key.jpg'
});

export const DeleteFromS3 = jest.fn().mockResolvedValue(true);
