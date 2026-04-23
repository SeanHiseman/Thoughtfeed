import { Sequelize } from 'sequelize';

const testSequelize = new Sequelize({
  dialect: 'sqlite',
  storage: ':memory:',
  logging: false,
  define: { timestamps: false }
});

testSequelize.afterConnect(async (connection) => {
  await connection.run('PRAGMA foreign_keys = OFF');
});

export default testSequelize;
