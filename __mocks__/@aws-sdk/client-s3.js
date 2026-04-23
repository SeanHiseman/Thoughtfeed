const S3Client = jest.fn().mockImplementation(() => ({
  send: jest.fn().mockResolvedValue({ ETag: '"test-etag"' })
}));

const PutObjectCommand = jest.fn();
const DeleteObjectCommand = jest.fn();
const GetObjectCommand = jest.fn();

module.exports = { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand };
