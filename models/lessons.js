import { DataTypes, STRING, TEXT } from 'sequelize';
import sequelize from '../databaseSetup.js';


const LessonConversations = sequelize.define('lesson_conversations', {
    conversation_id: { type: STRING(36), primaryKey: true },
    user_id: { type: STRING(36), allowNull: false },
    post_id: { type: STRING(36), allowNull: true },
    channel_id: { type: STRING(36), allowNull: true },
    messages: { type: TEXT('long'), allowNull: false },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'lesson_conversations',
    timestamps: false,
    indexes: [
        { name: 'idx_lc_user_post', fields: ['user_id', 'post_id'], unique: true }
    ]
});

const LearningInsights = sequelize.define('learning_insights', {
    insight_id: { type: STRING(36), primaryKey: true },
    user_id: { type: STRING(36), allowNull: false },
    post_id: { type: STRING(36), allowNull: true },
    feed_id: { type: STRING(36), allowNull: true },
    channel_id: { type: STRING(36), allowNull: true },
    summary: { type: TEXT, allowNull: false },
    section_title: { type: STRING(200), allowNull: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'learning_insights',
    timestamps: false,
    indexes: [
        { name: 'idx_li_user', fields: ['user_id'] },
        { name: 'idx_li_user_channel', fields: ['user_id', 'channel_id'] },
        { name: 'idx_li_user_post', fields: ['user_id', 'post_id'] }
    ]
});

export { LearningInsights, LessonConversations };
