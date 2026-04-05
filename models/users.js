import { BOOLEAN, DATE, FLOAT, JSON, STRING, DataTypes, INTEGER, TEXT } from 'sequelize';
import cron from 'node-cron';
import sequelize from '../databaseSetup.js';

const Feedback = sequelize.define('Feedback', {
	id: { type: STRING(36), primaryKey: true, defaultValue: DataTypes.UUIDV4, },
	user_id: { type: STRING(36), allowNull: true },
	message: { type: DataTypes.TEXT, allowNull: false },
	is_resolved: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    is_deletion: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, {
	tableName: 'feedback',
    timestamps: false,
	indexes: [
		{ name: 'idx_feedback_user_id', fields: ['user_id'] },
		{ name: 'idx_feedback_created_at', fields: ['created_at'] },
		{ name: 'idx_feedback_is_resolved', fields: ['is_resolved'] },
        { name: 'idx_feedback_is_deletion', fields: ['is_deletion'] },
	],
}); 

const Users = sequelize.define('users', {
    user_id: { type: STRING(36), primaryKey: true },
    username: { type: STRING(120), allowNull: false },
    password: { type: STRING(120), allowNull: false },
    email: { type: STRING(120), allowNull: false, unique: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    last_active_at: { type: DataTypes.DATE(3), allowNull: true, defaultValue: null },
    has_membership: { type: BOOLEAN, defaultValue: false }, 
    stripe_subscription_id: { type: STRING(255), allowNull: true }, 
    subscription_expires_at: { type: DataTypes.DATE(3), allowNull: true },
    theme: { type: STRING(1000), allowNull: true, defaultValue: '{"border":"#3e3f41","dark":"#232527","darkest":"#0f0f0f","light":"#737484",lightest:"#dddddd"}' },
    usage_count: { type: INTEGER, allowNull: false, defaultValue: 0 }, 
    storage_count: { type: FLOAT, allowNull: false, defaultValue: 0 }, 
    email_verified: { type: DataTypes.BOOLEAN, defaultValue: false},
    verification_token: { type: DataTypes.TEXT, allowNull: true},
    verification_token_expires: { type: DataTypes.DATE(3), allowNull: true },
    reset_token: { type: DataTypes.TEXT, allowNull: true },
    reset_token_expires: { type: DataTypes.DATE(3), allowNull: true },
    google_id: { type: STRING(255), unique: true, allowNull: true },
    has_onboarded: { type: BOOLEAN, defaultValue: false },
    lesson_settings: { type: DataTypes.JSON, allowNull: true, defaultValue: { difficulty: 'Intermediate', lessonLength: 'Medium', sectionLength: 'Medium', courseLength: 'Medium', includeQuiz: true, includeWritten: true } },
    level: { type: INTEGER, allowNull: false, defaultValue: 1 },
    bluesky_did: { type: STRING(255), unique: true, allowNull: true },
    site_role: { type: STRING(10), allowNull: true, defaultValue: null },
    total_xp: { type: INTEGER, allowNull: false, defaultValue: 0 }
}, { tableName: 'users', timestamps: false });

cron.schedule('0 0 * * 0', async () => { //Resets usage count every Sunday night
    await Users.update({ usage_count: 0 }, { where: {} });
    await Users.update({ storage_count: 0 }, { where: {} });
});

export {
    Feedback,
    Users,
}