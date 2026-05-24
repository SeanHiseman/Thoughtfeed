# Thoughtfeed

Thoughtfeed is a full-stack learning/social-feed app. Users create or follow **feeds** that behave like subjects or profile identities, organize them into **channels** that behave like topics, publish **posts**, and generate AI-backed **lessons** from posts, prompts, uploads, or knowledge-graph nodes.

This README is intentionally written for future maintainers and AI agents: it explains the project shape, the vocabulary, and where to look before changing behavior.

## Core Mental Model

```text
User
  owns Feeds
    contain FeedChannels
      contain Posts
        may be Lessons
          may link to KnowledgeNodes, Concepts, Widgets, XP, and progress rows
```

Key terms:

- **User**: account row in `users`.
- **Feed**: the main app identity/container. Feeds can represent user profiles, groups, or subjects.
- **Channel**: a topic inside a feed. Channels hold posts and optionally chat.
- **Post**: content inside a channel. Can be normal content, reply, quote/repost target, or lesson.
- **Lesson**: a post with `is_lesson = true` and structured JSON in `lesson_content`.
- **Knowledge graph**: graph of learning nodes; nodes can link to lessons, concepts, and topics.
- **Deep feed**: curated/tree-style collection of feeds or generated learning material.
- **Widget**: interactive lesson/concept activity backed by widget-bank and result tables.

The code often treats **feeds as actors**. A user owns feeds, but social actions often use `feed_id`, `poster_id`, `sender_id`, `viewer_id`, or `saver_id` rather than `user_id`.

## Stack

Backend:

- Node.js ES modules
- Express
- Socket.IO
- Sequelize
- MySQL in normal operation
- SQLite in backend tests
- Passport/Google OAuth, sessions, JWT-related token flows
- Stripe
- AWS S3/CloudFront in production media paths
- OpenAI, Anthropic, and xAI/Grok for AI lesson/chat/media/widget flows

Frontend:

- React 18 / Create React App
- React Router v6
- TanStack React Query
- Socket.IO client
- CSS files in `frontend/src/css`
- KaTeX, Mermaid, Recharts

## Repository Map

```text
app.js                         Express app, static serving, sessions, Socket.IO
databaseSetup.js               Sequelize MySQL connection
routes/                        API route modules mounted under /api/
models/                        Sequelize models
models/relationships.js        Association wiring and exported model registry
functions/                     Shared backend utilities
functions/lessons/             AI lesson, graph, media, concept, XP helpers
functions/media_handling/      Local/S3 media upload, delete, update helpers
frontend/                      React app
tests/                         Backend tests and SQLite setup
__mocks__/                     Backend Jest mocks
scripts/                       Maintenance/population scripts
sql_scripts/                   Schema and migration SQL
seeds/                         Seed scripts
media/                         Local media root and static site images
```

## Backend Entry

`app.js`:

- Loads `.env`.
- Creates Express, HTTP, and Socket.IO servers.
- Applies top-level rate limiting.
- Serves `/media`.
- Configures CORS for `FRONTEND_URL`, `localhost:3000`, and `localhost:5000`.
- Registers `POST /api/stripe-webhook` before JSON parsing.
- Serves the React build from `FRONTEND_BUILD_DIR`.
- Configures sessions and Passport.
- Mounts all route modules under `/api/`.
- Registers Socket.IO room handlers.
- Starts on `APP_PORT`.

Mounted routes:

```text
routes/authentication.js   auth, account, email verification, OAuth, impersonation
routes/content.js          posts, drafts, votes, reposts, replies, views, lesson moves
routes/directMessages.js   connections, chats, message media, notifications, DM sockets
routes/feeds.js            feeds, channels, follows, saved posts, deep feeds, feed chat
routes/knowledgeGraph.js   graphs, graph nodes, graph lessons, graph-backed widgets
routes/lessonChat.js       tutor chat, widget chat, widget generation/grading, TTS
routes/lessons.js          lesson generation, lesson content, scores, mastery, extras
routes/routes.js           feedback, search, voice transcription
routes/users.js            user settings, Stripe checkout/subscription, XP stats
routes/webhookHandler.js   Stripe webhook handler
```

Because routes are mounted at `/api/`, `router.post('/login')` in a route file is `POST /api/login`.

## Data Model Map

Most route files import models from `models/relationships.js` so associations are registered.

```text
models/users.js
  Users, Feedback

models/feeds.js
  Feeds, FeedChannels, FeedChannelMessages, FeedChannelViews
  Followers, FollowRequests
  SavedPosts, SavedPostChannels
  DeepFeeds, DeepFeedContent, DeepFeedFollowers

models/content.js
  Posts, PostDrafts, PostVotes, Reposts, Prompts, CourseProgress, ViewedPosts

models/knowledgeGraph.js
  KnowledgeGraphs, KnowledgeNodes, UserNodeProgress, UserLessonHistory

models/conceptMastery.js
  Concepts, LessonConcepts, UserConceptMastery, LessonScores, LessonSections

models/messages.js
  Chats, Connections, ConnectRequests, FeedChats, Messages

models/feedWidgets.js
  WidgetBank, FeedWidgets, WidgetResults

models/widgetTemplates.js
  WidgetTemplates

models/xp.js
  XPEvents, UserSubjectXP
```

High-risk relationship details live in `models/relationships.js`. Check it first when a Sequelize `include` fails, an alias is unclear, or a route needs joined data.

## Frontend Map

Main files:

```text
frontend/src/App.js                    route tree and providers
frontend/src/index.js                  React entry
frontend/src/api.js                    API helper
frontend/src/socketProvider.js         Socket.IO provider
frontend/src/themeProvider.js          custom theme provider
frontend/src/components/authContext.js auth provider and ProtectedRoute
frontend/src/pages/base/base.js        main app layout
```

Feature areas:

```text
frontend/src/pages/feeds/              feed pages and settings
frontend/src/components/channels/      channel lists, feed/chat channels, feed items
frontend/src/components/content/       post form, post display, content widgets
frontend/src/components/lessons/       lesson viewer/editor/chat/audio/flashcards
frontend/src/pages/knowledgeGraph/     graph pages
frontend/src/pages/messages/           chats and notifications
frontend/src/components/widgets/       quiz/problem/discussion/conversation widgets
frontend/src/pages/site_entrance/      login, join, verification, reset, profile setup
frontend/src/pages/welcome/            public marketing/legal/support pages
```

Important route families in `frontend/src/App.js`:

```text
/                              welcome
/join, /login                  auth entry
/profile-setup                 protected setup
/s/:feed_name/:channel_name    subject/group feed view
/u/:feed_name/:channel_name    user/profile feed view
/saved/:channel_name           saved posts
/settings/:feed_name/...       feed/account/settings pages
/connections/...               messaging
/knowledge/:graphId?           knowledge graphs
/lessons                       generated lessons feed
/progress/:username?           XP/progress
/c/:deep_feed_id               deep feed
/search                        search
```

## Important Flows

### Auth

`routes/authentication.js` handles email/password auth, Google OAuth, verification, reset/change password, onboarding, deletion, and admin impersonation. Frontend auth state is in `frontend/src/components/authContext.js`.

### Feed and Channel Management

`routes/feeds.js` owns feed creation, feed settings, channel creation/reordering, follow requests, saved posts, deep feeds, and feed-channel chat. Feed media can be local or S3/CloudFront depending on `NODE_ENV`.

### Posts

`routes/content.js` owns post loading and creation, drafts, votes, replies, reposts, views, deletion, and moving lesson posts. Post content is analyzed by `functions/contentAnalyser.js`; ranking uses `functions/postRanking.js`.

### Lessons

`routes/lessons.js` generates and serves lessons. It coordinates prompt rules, AI calls, topic resolution, concept extraction, media/source resolution, scoring, mastery, audio, flashcards, and XP.

If changing lesson JSON, inspect both backend generation helpers and frontend renderers:

```text
functions/lessons/
frontend/src/components/lessons/
frontend/src/components/mathText.js
```

### Knowledge Graphs

`routes/knowledgeGraph.js` creates graphs, stores nodes, generates lessons for nodes, tracks node progress, and exposes graph/deep-feed endpoints. It exports helpers used by feed and script flows:

```text
createGraphForFeed(...)
generateGraphLessons(...)
```

Watch for circular dependencies between `routes/lessons.js`, `routes/lessonChat.js`, and `routes/knowledgeGraph.js`.

### Tutor Chat and Widgets

`routes/lessonChat.js` handles lesson tutor chat, widget chat, problem/discussion generation, grading, widget-bank validation, text-to-speech, and learning insights.

### Messaging and Notifications

`routes/directMessages.js` handles feed-to-feed connections, chats, message media, shared posts, unread counts, notifications, and Socket.IO DM events.

### Realtime

Socket.IO is created in `app.js`. Route modules export socket handlers:

```text
feedChatChannelSocket      routes/feeds.js
directMessagesSocket       routes/directMessages.js
connectRequestsSocket      routes/directMessages.js
```

Frontend socket setup is in `frontend/src/socketProvider.js`, using `REACT_APP_SOCKET_URL` when set.

## AI and Media Helpers

Key lesson/AI files:

```text
functions/lessons/api.js               model API wrappers, usage/cost tracking
functions/lessons/lessonPrompts.js     prompt/rule constants
functions/lessons/lessonGenerator.js   graph-node lesson generation helpers
functions/lessons/topicResolution.js   topic/channel/node linking
functions/lessons/concepts.js          concept extraction and mastery
functions/lessons/mediaFetchers.js     sources, background, media lookup
functions/lessons/pdfExtractor.js      PDF/image extraction
functions/lessons/audioFlashcards.js   audio and flashcards
functions/lessons/nodeHelpers.js       previous/next lesson navigation
functions/lessons/xp.js                XP helpers
```

Media files:

```text
functions/media_handling/imageUpload.js
functions/media_handling/s3Handling.js
functions/media_handling/deleteMedia.js
functions/media_handling/updateMediaFiles.js
functions/media_handling/generateFileName.js
```

Production media paths usually use S3 and `CLOUDFRONT_DOMAIN`; non-production paths usually use local `media/` directories.

## Environment

Important environment variables used by the app:

```text
NODE_ENV
APP_PORT
APP_SECRET
FRONTEND_URL
FRONTEND_BUILD_DIR
FAVICON_PATH
MEDIA_DIR

DB_NAME
DB_USER
DB_PASSWORD
DB_HOST
DB_PORT

JWT_SECRET
ENCRYPTION_SECRET_KEY
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_CALLBACK_URL
DEFAULT_USER_IMAGE
DEFAULT_GROUP_IMAGE
ADMIN_ID

OPENAI_API_KEY
ANTHROPIC_API_KEY
XAI_API_KEY
YOUTUBE_API_KEY

BREVO_SMTP_USER
BREVO_SMTP_KEY

STRIPE_SECRET_KEY
STRIPE_TEST_SECRET_KEY
STRIPE_PUBLISHABLE_KEY
STRIPE_TEST_PUBLISHABLE_KEY
STRIPE_WEBHOOK_SECRET
STRIPE_TEST_WEBHOOK_SECRET
STRIPE_MONTHLY_PRICE_ID
STRIPE_MONTHLY_TEST_PRICE_ID
STRIPE_YEARLY_PRICE_ID
STRIPE_YEARLY_TEST_PRICE_ID

AWS_REGION
AWS_BUCKET_NAME
CLOUDFRONT_DOMAIN

REACT_APP_SOCKET_URL
```

Tests set many placeholders in `tests/setup.js`.

## Local Development

Install backend:

```bash
npm install
```

Install frontend:

```bash
cd frontend
npm install
```

Run backend:

```bash
npm run dev
```

Run frontend:

```bash
cd frontend
npm start
```

The frontend package proxies API requests to `http://localhost:7000`, so local `APP_PORT` is normally expected to be `7000`.

Build frontend:

```bash
cd frontend
npm run build
```

Run backend serving the build:

```bash
npm start
```

## Database and Scripts

Runtime database connection is in `databaseSetup.js` and expects MySQL.

SQL files live in `sql_scripts/`. There is no obvious migration runner in this repo, so treat them as manually/deployment-applied scripts unless a future workflow says otherwise.

Maintenance scripts live in `scripts/`. Many mutate database state or call AI APIs; inspect before running.

Root scripts:

```bash
npm start              # node app.js
npm run dev            # nodemon app.js
npm test               # backend Jest route tests
npm run batch-calc-hot # recalculate post hotness
```

## Tests

Backend:

```bash
npm test
```

Backend test setup:

- `jest.config.cjs`
- tests matched from `tests/routes/**/*.test.js`
- `databaseSetup.js` mapped to `tests/testDb.js`
- SQLite in-memory DB
- external integrations mocked from `__mocks__/`
- env placeholders and DB reset in `tests/setup.js`

Frontend:

```bash
cd frontend
npm test
```

Frontend tests use CRA/Jest config plus `frontend/src/setupTests.js`.

## Agent Guidance

Before changing code:

1. Identify whether the change is backend, frontend, schema, media, AI, or test-only.
2. For backend data changes, inspect `models/relationships.js` and the relevant model file.
3. For route changes, inspect frontend callers before changing request or response shape.
4. For lesson changes, inspect `functions/lessons/` and `frontend/src/components/lessons/`.
5. For media changes, inspect both production and non-production branches.
6. For auth changes, inspect `routes/authentication.js`, `components/authContext.js`, and auth tests.
7. For new external calls, update or add Jest mocks.

Common hazards:

- Feed IDs and user IDs are easy to confuse.
- Sequelize alias names must match `models/relationships.js`.
- Stripe webhook raw-body ordering in `app.js` is important.
- S3/CloudFront behavior can differ from local media behavior.
- Lesson/widget JSON is an implicit contract with frontend renderers.
- SQLite tests may not catch all MySQL fulltext/JSON/collation behavior.
- Counters such as followers, posts, reposts, views, storage, and XP need explicit maintenance.

## Quick Finder

```text
Server setup                    app.js
DB connection                   databaseSetup.js
Associations                    models/relationships.js
Auth routes                     routes/authentication.js
Feed/channel routes             routes/feeds.js
Post routes                     routes/content.js
Lesson routes                   routes/lessons.js
Tutor/widget routes             routes/lessonChat.js
Knowledge graph routes          routes/knowledgeGraph.js
Messaging routes                routes/directMessages.js
User/billing routes             routes/users.js
Search/feedback/transcription   routes/routes.js
Stripe webhook                  routes/webhookHandler.js
Lesson AI helpers               functions/lessons/
Media helpers                   functions/media_handling/
Frontend route tree             frontend/src/App.js
Frontend auth                   frontend/src/components/authContext.js
Frontend feed UI                frontend/src/pages/feeds/
Frontend content UI             frontend/src/components/content/
Frontend lesson UI              frontend/src/components/lessons/
Frontend graph UI               frontend/src/pages/knowledgeGraph/
Frontend messaging UI           frontend/src/pages/messages/
Backend tests                   tests/routes/
```
