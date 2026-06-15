import { DataTypes, FLOAT, INTEGER, JSON as JSON_TYPE, STRING } from 'sequelize';
import sequelize from '../databaseSetup.js';

// Shared pre-generated widget content, reused across users
const WidgetBank = sequelize.define('widget_bank', {
    bank_id: { type: STRING(36), primaryKey: true },
    channel_id: { type: STRING(36), allowNull: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    feed_id: { type: STRING(36), allowNull: true },
    source_post_id: { type: STRING(36), allowNull: true },
    template_id: { type: STRING(36), allowNull: true },
    use_count: { type: INTEGER, defaultValue: 0 },
    widget_data: { type: DataTypes.JSON, allowNull: false },
    widget_type: { type: STRING(30), allowNull: false }
}, {
    tableName: 'widget_bank',
    timestamps: false,
    indexes: [
        { name: 'idx_wb_feed_type', fields: ['feed_id', 'widget_type'] },
        { name: 'idx_wb_template', fields: ['template_id', 'feed_id'] },
        { name: 'idx_wb_post', fields: ['source_post_id'] }
    ]
});

const FeedWidgets = sequelize.define('feed_widgets', {
    channel_id: { type: STRING(36), allowNull: true },
    completed_at: { type: DataTypes.DATE(3), allowNull: true },
    concept_id: { type: STRING(36), allowNull: true },
    content_id: { type: STRING(36), allowNull: true },   // FK to widget_bank
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    feed_id: { type: STRING(36), allowNull: true },
    next_review_at: { type: DataTypes.DATE(3), allowNull: true },   // earliest re-serve time after a wrong answer
    score: { type: FLOAT, allowNull: true },
    source_post_id: { type: STRING(36), allowNull: true },
    status: { type: STRING(20), defaultValue: 'pending' },
    template_id: { type: STRING(36), allowNull: true },
    user_id: { type: STRING(36), allowNull: false },
    widget_data: { type: DataTypes.JSON, allowNull: false },
    widget_id: { type: STRING(36), primaryKey: true },
    widget_type: { type: STRING(30), allowNull: false }
}, {
    tableName: 'feed_widgets',
    timestamps: false,
    indexes: [
        { name: 'idx_fw_concept', fields: ['concept_id'] },
        { name: 'idx_fw_user_status', fields: ['user_id', 'status'] },
        { name: 'idx_fw_user_type', fields: ['user_id', 'widget_type'] }
    ]
});

const WidgetResults = sequelize.define('widget_results', {
    concept_id: { type: STRING(36), allowNull: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    details: { type: DataTypes.JSON, allowNull: true },
    result_id: { type: STRING(36), primaryKey: true },
    score: { type: FLOAT, allowNull: true },
    user_id: { type: STRING(36), allowNull: false },
    widget_id: { type: STRING(36), allowNull: false }
}, {
    tableName: 'widget_results',
    timestamps: false,
    indexes: [
        { name: 'idx_wr_user_concept', fields: ['user_id', 'concept_id'] }
    ]
});

export { FeedWidgets, WidgetBank, WidgetResults };
