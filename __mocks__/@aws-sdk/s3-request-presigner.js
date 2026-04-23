const getSignedUrl = jest.fn().mockResolvedValue('https://s3.amazonaws.com/test/signed-url');

module.exports = { getSignedUrl };
