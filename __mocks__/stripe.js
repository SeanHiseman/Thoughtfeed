const Stripe = jest.fn().mockImplementation(() => ({
  checkout: {
    sessions: {
      create: jest.fn().mockResolvedValue({ id: 'cs_test', url: 'https://checkout.stripe.com/test' })
    }
  },
  subscriptions: {
    update: jest.fn().mockResolvedValue({ id: 'sub_test', cancel_at_period_end: true }),
    retrieve: jest.fn().mockResolvedValue({ id: 'sub_test', status: 'active', current_period_end: 9999999999, cancel_at_period_end: false })
  },
  webhooks: {
    constructEvent: jest.fn()
  }
}));

module.exports = Stripe;
module.exports.default = Stripe;
