const Strategy = jest.fn(function(options, verify) {
  this.name = 'google';
  this._verify = verify;
  this.authenticate = jest.fn();
});

module.exports = { Strategy };
