import { DataTypes } from 'sequelize';
import sequelize from '../databaseSetup.js';

// Import models so they register against the test sequelize instance
import '../models/relationships.js';

process.env.JWT_SECRET = 'test-jwt-secret-key-32chars-12345';
process.env.DEFAULT_USER_IMAGE = 'default.jpg';
process.env.DEFAULT_GROUP_IMAGE = 'default_group.jpg';
process.env.FRONTEND_URL = 'http://localhost:3000';
process.env.APP_SECRET = 'test-app-secret';
process.env.APP_PORT = '7001';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
process.env.GOOGLE_CALLBACK_URL = 'http://localhost:7001/api/auth/google/callback';
process.env.OPENAI_API_KEY = 'test-openai-key';
process.env.XAI_API_KEY = 'test-xai-key';
process.env.STRIPE_SECRET_KEY = 'test-stripe-key';
process.env.STRIPE_TEST_SECRET_KEY = 'test-stripe-key';
process.env.STRIPE_MONTHLY_PRICE_ID = 'price_test_monthly';
process.env.STRIPE_TEST_MONTHLY_PRICE_ID = 'price_test_monthly';
process.env.STRIPE_YEARLY_PRICE_ID = 'price_test_yearly';
process.env.STRIPE_TEST_YEARLY_PRICE_ID = 'price_test_yearly';
process.env.BREVO_SMTP_USER = 'test@test.com';
process.env.BREVO_SMTP_KEY = 'testkey';
process.env.AWS_BUCKET_NAME = 'test-bucket';
process.env.AWS_REGION = 'us-east-1';
process.env.NODE_ENV = 'test';

function patchModels() {
  for (const model of Object.values(sequelize.models)) {
    for (const attr of Object.values(model.rawAttributes)) {
      if (attr.defaultValue && typeof attr.defaultValue === 'object' && attr.defaultValue.val !== undefined) {
        const val = String(attr.defaultValue.val);
        if (val.includes('CURRENT_TIMESTAMP')) {
          attr.defaultValue = DataTypes.NOW;
        } else {
          attr.defaultValue = null;
        }
      }
      if (attr.onUpdate && typeof attr.onUpdate === 'object' && attr.onUpdate.val !== undefined) {
        delete attr.onUpdate;
      }
    }
    if (model.options && model.options.indexes) {
      model.options.indexes = model.options.indexes.filter(
        idx => !idx.type || !['FULLTEXT', 'SPATIAL'].includes(idx.type.toUpperCase())
      );
    }
  }
}

beforeAll(async () => {
  patchModels();
  await sequelize.sync({ force: true });
  await sequelize.query('PRAGMA foreign_keys = OFF');
});

afterAll(async () => {
  await sequelize.close();
});

beforeEach(async () => {
  await sequelize.query('PRAGMA foreign_keys = OFF');
});

afterEach(async () => {
  await sequelize.query('PRAGMA foreign_keys = OFF');
  for (const model of Object.values(sequelize.models)) {
    await model.destroy({ where: {}, truncate: true, force: true });
  }
});
