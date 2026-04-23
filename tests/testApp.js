import express from 'express';
import session from 'express-session';
import passport from 'passport';
import authentication from '../routes/authentication.js';
import content from '../routes/content.js';
import directMessages from '../routes/directMessages.js';
import feeds from '../routes/feeds.js';
import knowledgeGraph from '../routes/knowledgeGraph.js';
import lessonChat from '../routes/lessonChat.js';
import lessons from '../routes/lessons.js';
import routes from '../routes/routes.js';
import users from '../routes/users.js';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(session({
    secret: 'test-secret',
    resave: false,
    saveUninitialized: true,
    cookie: { httpOnly: true }
  }));
  app.use(passport.initialize());
  app.use(passport.session());

  const mockIo = { to: () => mockIo, emit: () => {} };
  app.set('io', mockIo);

  app.use('/api/', authentication);
  app.use('/api/', content);
  app.use('/api/', directMessages);
  app.use('/api/', feeds);
  app.use('/api/', knowledgeGraph);
  app.use('/api/', lessonChat);
  app.use('/api/', lessons);
  app.use('/api/', routes);
  app.use('/api/', users);

  return app;
}

export default createApp;
