import { DataTypes, INTEGER, STRING } from 'sequelize';
import sequelize from '../databaseSetup.js';

const XPEvents = sequelize.define('xp_events', {
    xp_id: { type: STRING(36), primaryKey: true },
    user_id: { type: STRING(36), allowNull: false },
    feed_id: { type: STRING(36), allowNull: true },
    post_id: { type: STRING(36), allowNull: true },
    source: { type: STRING(30), allowNull: false }, // quiz_correct, quiz_attempt, written_answer
    xp_earned: { type: INTEGER, allowNull: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'xp_events',
    timestamps: false,
    indexes: [
        { name: 'idx_xpe_user', fields: ['user_id'] },
        { name: 'idx_xpe_user_feed', fields: ['user_id', 'feed_id'] },
        { name: 'idx_xpe_created', fields: ['created_at'] }
    ]
});

const UserSubjectXP = sequelize.define('user_subject_xp', {
    id: { type: STRING(36), primaryKey: true },
    user_id: { type: STRING(36), allowNull: false },
    feed_id: { type: STRING(36), allowNull: false },
    xp: { type: INTEGER, allowNull: false, defaultValue: 0 },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'user_subject_xp',
    timestamps: false,
    indexes: [
        { unique: true, name: 'idx_usxp_user_feed', fields: ['user_id', 'feed_id'] },
        { name: 'idx_usxp_user', fields: ['user_id'] }
    ]
});

export { UserSubjectXP, XPEvents };
