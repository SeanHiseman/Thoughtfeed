import { CourseProgress, Posts, PostDrafts, PostVotes, Prompts, Reposts, ViewedPosts } from "./content.js";
import { Concepts, LessonConcepts, LessonSections, UserConceptMastery, LessonScores } from "./conceptMastery.js";
import { DeepFeeds, DeepFeedContent, Feeds, FeedChannels, FeedChannelMessages, FeedChannelViews, Followers, FollowRequests, SavedPosts, SavedPostChannels } from "./feeds.js";
import { KnowledgeGraphs, KnowledgeNodes, SubjectPrerequisites, UserNodeProgress, UserLessonHistory } from "./knowledgeGraph.js";
import { Chats, ConnectRequests, Connections, FeedChats, Messages } from "./messages.js";
import { Feedback, Users } from "./users.js";
import { FeedWidgets, WidgetBank, WidgetResults } from "./feedWidgets.js";
import { LearningInsights, LessonConversations } from "./lessons.js";
import { UserSubjectXP, XPEvents } from "./xp.js";
import { WidgetTemplates } from "./widgetTemplates.js";

Users.hasMany(Feeds, { foreignKey: 'feed_owner' });
Feeds.belongsTo(Users, { foreignKey: 'feed_owner' });

Users.hasMany(Feedback, { foreignKey: 'user_id' });
Feedback.belongsTo(Users, { foreignKey: 'user_id' });

Feeds.hasMany(FeedChannels, { foreignKey: 'feed_id', as: 'channels', onDelete: 'CASCADE' });
FeedChannels.belongsTo(Feeds, { foreignKey: 'feed_id' });

DeepFeeds.hasMany(DeepFeeds, { foreignKey: 'parent_id', as: 'children' });
DeepFeeds.hasMany(DeepFeedContent, { foreignKey: 'deep_feed_id', as: 'contents' });

DeepFeedContent.belongsTo(Feeds, { foreignKey: "feed_id", as: "feed" });

FeedChannelMessages.belongsTo(FeedChannels, { foreignKey: 'channel_id' });
FeedChannels.hasMany(FeedChannelMessages, { foreignKey: 'channel_id' });
FeedChannelMessages.belongsTo(Feeds, { foreignKey: 'sender_id' });
Feeds.hasMany(FeedChannelMessages, { foreignKey: 'sender_id' });

FeedChannelViews.belongsTo(FeedChannels, { foreignKey: 'channel_id', as: 'channel' });
FeedChannels.hasMany(FeedChannelViews, { foreignKey: 'channel_id', as: 'views' });
FeedChannelViews.belongsTo(Feeds, { foreignKey: 'viewer_id', as: 'viewer' });
Feeds.hasMany(FeedChannelViews, { foreignKey: 'viewer_id', as: 'channelViews' });

Feeds.belongsToMany(Feeds, { through: Followers, foreignKey: 'feed_id', otherKey: 'follower_id', as: 'feedFollowers', onDelete: 'CASCADE', onUpdate: 'CASCADE' });
Feeds.belongsToMany(Feeds, { through: Followers, foreignKey: 'follower_id', otherKey: 'feed_id', as: 'followingFeeds', onDelete: 'CASCADE', onUpdate: 'CASCADE' });
Followers.belongsTo(Feeds, { foreignKey: 'feed_id', as: 'followedFeed', onDelete: 'CASCADE', onUpdate: 'CASCADE' });
Followers.belongsTo(Feeds, { foreignKey: 'follower_id', as: 'followerFeed', onDelete: 'CASCADE', onUpdate: 'CASCADE' });
Feeds.hasMany(Followers, { foreignKey: 'feed_id', as: 'followersList', onDelete: 'CASCADE', onUpdate: 'CASCADE' });
Feeds.hasMany(Followers, { foreignKey: 'follower_id', as: 'followingList', onDelete: 'CASCADE', onUpdate: 'CASCADE' });

Feeds.hasMany(Posts, { as: 'poster', foreignKey: 'poster_id', onDelete: 'CASCADE' });
Posts.belongsTo(Feeds, { as: 'poster', foreignKey: 'poster_id', targetKey: 'feed_id' });
Posts.belongsTo(FeedChannels, { as: 'parentChannel', foreignKey: 'channel_id' });
FeedChannels.hasMany(Posts, { as: 'posts', foreignKey: 'channel_id' });

Posts.hasMany(Posts, { as: 'childPosts', foreignKey: 'parent_id', onDelete: 'CASCADE' });
Posts.belongsTo(Posts, { as: 'parentPost', foreignKey: 'parent_id' });

Posts.belongsTo(Posts, { as: 'quotedPost', foreignKey: 'quoted_post_id' });

ViewedPosts.belongsTo(Posts, { foreignKey: 'post_id' });
Posts.hasMany(ViewedPosts, { foreignKey: 'post_id', onDelete: 'CASCADE' });

ViewedPosts.belongsTo(Feeds, { foreignKey: 'viewer_id', as: 'viewer' });
Feeds.hasMany(ViewedPosts, { foreignKey: 'viewer_id', as: 'viewedPosts' });

Feeds.hasMany(FollowRequests, { as: 'receivedFollowRequests', foreignKey: 'receiver_id' });
FollowRequests.belongsTo(Feeds, { as: 'sender', foreignKey: 'sender_id' });
FollowRequests.belongsTo(Feeds, { as: 'receiver', foreignKey: 'receiver_id' });

Posts.hasMany(PostVotes, { as: 'votes', foreignKey: 'post_id', onDelete: 'CASCADE' });
PostVotes.belongsTo(Posts, { as: 'parentPost', foreignKey: 'post_id' });

Posts.hasMany(Reposts, { foreignKey: 'post_id', as: 'reposts', onDelete: 'CASCADE' });
Reposts.belongsTo(Posts, { foreignKey: 'post_id' });
Feeds.hasMany(Reposts, { foreignKey: 'reposter_id', as: 'user_reposts' });
Reposts.belongsTo(Feeds, { foreignKey: 'reposter_id', as: 'reposter' });

Feeds.belongsToMany(Feeds, { as: 'feedConnections', through: Connections, foreignKey: 'feed1_id', otherKey: 'feed2_id' });
Feeds.hasMany(ConnectRequests, { as: 'sentRequests', foreignKey: 'sender_id' });
Feeds.hasMany(ConnectRequests, { as: 'receivedConnectRequests', foreignKey: 'receiver_id' });
ConnectRequests.belongsTo(Feeds, { as: 'sender', foreignKey: 'sender_id' });
ConnectRequests.belongsTo(Feeds, { as: 'receiver', foreignKey: 'receiver_id' });

Chats.belongsToMany(Feeds, { through: FeedChats, foreignKey: 'chat_id',  as: 'feeds' });
Feeds.belongsToMany(Chats, { through: FeedChats, foreignKey: 'feed_id',  as: 'chats' });
Chats.hasMany(FeedChats, { foreignKey: 'chat_id' });
FeedChats.belongsTo(Chats, { foreignKey: 'chat_id' });

Feeds.hasMany(Connections, { foreignKey: 'feed1_id', as: 'ConnectionsAsFeed1' });
Feeds.hasMany(Connections, { foreignKey: 'feed2_id', as: 'ConnectionsAsFeed2' });
Connections.belongsTo(Feeds, { foreignKey: 'feed1_id', as: 'Feed1' });
Connections.belongsTo(Feeds, { foreignKey: 'feed2_id', as: 'Feed2' });

Chats.hasMany(Messages, { foreignKey: 'chat_id' });
Messages.belongsTo(Chats, { foreignKey: 'chat_id' });
Feeds.hasMany(Messages, { foreignKey: 'sender_id' });
Messages.belongsTo(Feeds, { foreignKey: 'sender_id' });
Messages.belongsTo(Posts, { foreignKey: 'shared_post_id', as: 'sharedPost' });
Posts.hasMany(Messages, { foreignKey: 'shared_post_id', as: 'sharedInMessages' });

SavedPosts.belongsTo(Posts, { foreignKey: 'post_id', as: 'post' });
Posts.hasMany(SavedPosts, { foreignKey: 'post_id', as: 'saves' });
SavedPosts.belongsTo(Feeds,	{ foreignKey: 'feed_id' });
SavedPosts.belongsTo(SavedPostChannels, { foreignKey: 'saved_channel_id', as: 'savedChannel' });
SavedPostChannels.belongsTo(Feeds, { foreignKey: 'saver_id', as: 'saver' });
SavedPostChannels.hasMany(SavedPosts, { foreignKey: 'saved_channel_id', as: 'savedPosts' });

PostDrafts.belongsTo(FeedChannels, { as: 'parentChannel', foreignKey: 'channel_id' });
FeedChannels.hasMany(PostDrafts, { as: 'drafts', foreignKey: 'channel_id' });

PostDrafts.belongsTo(Feeds, { as: 'feed', foreignKey: 'feed_id' });
Feeds.hasMany(PostDrafts, { as: 'drafts', foreignKey: 'feed_id' });

Posts.hasMany(CourseProgress, { foreignKey: 'post_id', as: 'courseProgress', onDelete: 'CASCADE' });
CourseProgress.belongsTo(Posts, { foreignKey: 'post_id' });
Users.hasMany(CourseProgress, { foreignKey: 'user_id', as: 'courseProgress', onDelete: 'CASCADE' });
CourseProgress.belongsTo(Users, { foreignKey: 'user_id' });

Users.hasMany(KnowledgeGraphs, { foreignKey: 'creator_id', as: 'knowledgeGraphs', onDelete: 'CASCADE' });
KnowledgeGraphs.belongsTo(Users, { foreignKey: 'creator_id', as: 'creator' });

KnowledgeGraphs.hasMany(KnowledgeNodes, { foreignKey: 'graph_id', as: 'nodes', onDelete: 'CASCADE' });
KnowledgeNodes.belongsTo(KnowledgeGraphs, { foreignKey: 'graph_id' });

KnowledgeNodes.belongsTo(Posts, { foreignKey: 'post_id', as: 'lesson' });
Posts.hasMany(KnowledgeNodes, { foreignKey: 'post_id', as: 'knowledgeNodes' });

Users.hasMany(UserNodeProgress, { foreignKey: 'user_id', as: 'nodeProgress', onDelete: 'CASCADE' });
UserNodeProgress.belongsTo(Users, { foreignKey: 'user_id' });

KnowledgeNodes.hasMany(UserNodeProgress, { foreignKey: 'node_id', as: 'progress', onDelete: 'CASCADE' });
UserNodeProgress.belongsTo(KnowledgeNodes, { foreignKey: 'node_id' });

KnowledgeGraphs.hasMany(UserNodeProgress, { foreignKey: 'graph_id', as: 'allProgress', onDelete: 'CASCADE' });
UserNodeProgress.belongsTo(KnowledgeGraphs, { foreignKey: 'graph_id' });


Users.hasMany(LessonConversations, { foreignKey: 'user_id', as: 'lessonConversations', onDelete: 'CASCADE' });
LessonConversations.belongsTo(Users, { foreignKey: 'user_id' });
LessonConversations.belongsTo(Posts, { foreignKey: 'post_id', as: 'post' });

// Concept mastery associations
Concepts.belongsTo(FeedChannels, { foreignKey: 'channel_id', as: 'channel' });
FeedChannels.hasMany(Concepts, { foreignKey: 'channel_id', as: 'concepts' });

Concepts.belongsTo(KnowledgeNodes, { foreignKey: 'node_id', as: 'node' });
KnowledgeNodes.hasMany(Concepts, { foreignKey: 'node_id', as: 'concepts' });

LessonConcepts.belongsTo(Posts, { foreignKey: 'post_id', as: 'post' });
Posts.hasMany(LessonConcepts, { foreignKey: 'post_id', as: 'lessonConcepts', onDelete: 'CASCADE' });
LessonConcepts.belongsTo(Concepts, { foreignKey: 'concept_id', as: 'concept' });
Concepts.hasMany(LessonConcepts, { foreignKey: 'concept_id', as: 'lessonConcepts', onDelete: 'CASCADE' });

LessonSections.belongsTo(Posts, { foreignKey: 'post_id', as: 'post' });
Posts.hasMany(LessonSections, { foreignKey: 'post_id', as: 'lessonSections', onDelete: 'CASCADE' });
LessonSections.belongsTo(Concepts, { foreignKey: 'concept_id', as: 'concept' });

UserConceptMastery.belongsTo(Users, { foreignKey: 'user_id' });
Users.hasMany(UserConceptMastery, { foreignKey: 'user_id', as: 'conceptMastery', onDelete: 'CASCADE' });
UserConceptMastery.belongsTo(Concepts, { foreignKey: 'concept_id', as: 'concept' });
Concepts.hasMany(UserConceptMastery, { foreignKey: 'concept_id', as: 'mastery', onDelete: 'CASCADE' });

LessonScores.belongsTo(Posts, { foreignKey: 'post_id' });
Posts.hasMany(LessonScores, { foreignKey: 'post_id', as: 'lessonScores', onDelete: 'CASCADE' });
LessonScores.belongsTo(Users, { foreignKey: 'user_id' });
Users.hasMany(LessonScores, { foreignKey: 'user_id', as: 'lessonScores', onDelete: 'CASCADE' });

Users.hasMany(LearningInsights, { foreignKey: 'user_id', as: 'insights', onDelete: 'CASCADE' });
LearningInsights.belongsTo(Users, { foreignKey: 'user_id' });
LearningInsights.belongsTo(FeedChannels, { foreignKey: 'channel_id', as: 'topic' });
LearningInsights.belongsTo(Posts, { foreignKey: 'post_id', as: 'post' });

// Feed widget associations
FeedWidgets.belongsTo(Users, { foreignKey: 'user_id' });
Users.hasMany(FeedWidgets, { foreignKey: 'user_id', as: 'feedWidgets', onDelete: 'CASCADE' });
FeedWidgets.belongsTo(Posts, { foreignKey: 'source_post_id', as: 'sourcePost' });
FeedWidgets.belongsTo(Concepts, { foreignKey: 'concept_id', as: 'concept' });
FeedWidgets.belongsTo(FeedChannels, { foreignKey: 'channel_id', as: 'channel' });
FeedWidgets.belongsTo(Feeds, { foreignKey: 'feed_id', as: 'subject' });

WidgetResults.belongsTo(FeedWidgets, { foreignKey: 'widget_id', as: 'widget' });
FeedWidgets.hasMany(WidgetResults, { foreignKey: 'widget_id', as: 'results', onDelete: 'CASCADE' });
WidgetResults.belongsTo(Users, { foreignKey: 'user_id' });
WidgetResults.belongsTo(Concepts, { foreignKey: 'concept_id', as: 'concept' });

// Widget template associations
FeedWidgets.belongsTo(WidgetTemplates, { foreignKey: 'template_id', as: 'template' });
WidgetTemplates.hasMany(FeedWidgets, { foreignKey: 'template_id', as: 'widgets' });

// Widget bank associations
FeedWidgets.belongsTo(WidgetBank, { foreignKey: 'content_id', as: 'bankContent' });
WidgetBank.hasMany(FeedWidgets, { foreignKey: 'content_id', as: 'assignments' });

// XP associations
Users.hasMany(XPEvents, { foreignKey: 'user_id', as: 'xpEvents', onDelete: 'CASCADE' });
XPEvents.belongsTo(Users, { foreignKey: 'user_id' });
XPEvents.belongsTo(Feeds, { foreignKey: 'feed_id', as: 'subject' });
XPEvents.belongsTo(Posts, { foreignKey: 'post_id', as: 'post' });

// Subject prerequisite associations
Feeds.hasMany(SubjectPrerequisites, { foreignKey: 'subject_id', as: 'prerequisites', onDelete: 'CASCADE' });
Feeds.hasMany(SubjectPrerequisites, { foreignKey: 'prerequisite_id', as: 'isPrerequisiteFor', onDelete: 'CASCADE' });
SubjectPrerequisites.belongsTo(Feeds, { foreignKey: 'subject_id', as: 'subject' });
SubjectPrerequisites.belongsTo(Feeds, { foreignKey: 'prerequisite_id', as: 'prerequisiteSubject' });

Users.hasMany(UserSubjectXP, { foreignKey: 'user_id', as: 'subjectXP', onDelete: 'CASCADE' });
UserSubjectXP.belongsTo(Users, { foreignKey: 'user_id' });
UserSubjectXP.belongsTo(Feeds, { foreignKey: 'feed_id', as: 'subject' });
Feeds.hasMany(UserSubjectXP, { foreignKey: 'feed_id', as: 'userXP', onDelete: 'CASCADE' });

export {
    Chats,
    Concepts,
    ConnectRequests,
    Connections,
    CourseProgress,
    DeepFeeds,
    DeepFeedContent,
    Feedback,
    FeedChats,
    Feeds,
    FeedWidgets,
    WidgetBank,
    FeedChannels,
    FeedChannelMessages,
    FeedChannelViews,
    Followers,
    FollowRequests,
    KnowledgeGraphs,
    KnowledgeNodes,
    LearningInsights,
    LessonConcepts,
    LessonConversations,
    LessonScores,
    LessonSections,
    Messages,
    Posts,
    PostDrafts,
    PostVotes,
    Prompts,
    Reposts,
    SavedPosts,
    SavedPostChannels,
    SubjectPrerequisites,
    UserConceptMastery,
    UserLessonHistory,
    UserNodeProgress,
    Users,
    UserSubjectXP,
    ViewedPosts,
    WidgetResults,
    WidgetTemplates,
    XPEvents
}