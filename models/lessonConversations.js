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

export { LessonConversations };
