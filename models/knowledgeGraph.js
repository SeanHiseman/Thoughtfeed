import { BOOLEAN, DataTypes, FLOAT, INTEGER, STRING, TEXT } from 'sequelize';
import sequelize from '../databaseSetup.js';

const KnowledgeGraphs = sequelize.define('knowledge_graphs', {
    graph_id: { type: STRING(36), primaryKey: true },
    title: { type: STRING(200), allowNull: false },
    description: { type: TEXT, allowNull: true },
    subject: { type: STRING(500), allowNull: false },
    creator_id: { type: STRING(36), allowNull: true },
    feed_id: { type: STRING(36), allowNull: true },
    node_count: { type: INTEGER, defaultValue: 0 },
    is_public: { type: BOOLEAN, defaultValue: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'knowledge_graphs',
    timestamps: false,
    indexes: [
        { name: 'idx_kg_creator', fields: ['creator_id'] },
        { name: 'idx_kg_public', fields: ['is_public'] },
        { name: 'idx_kg_feed', fields: ['feed_id'] }
    ]
});

const KnowledgeNodes = sequelize.define('knowledge_nodes', {
    node_id: { type: STRING(36), primaryKey: true },
    graph_id: { type: STRING(36), allowNull: false },
    title: { type: STRING(200), allowNull: false },
    description: { type: STRING(1000), allowNull: true },
    topic_id: { type: STRING(36), allowNull: true },
    post_id: { type: STRING(36), allowNull: true },
    lesson_id: { type: STRING(36), allowNull: true },
    position_x: { type: FLOAT, defaultValue: 0 },
    position_y: { type: FLOAT, defaultValue: 0 },
    depth: { type: INTEGER, defaultValue: 0 },
    prerequisites: { type: DataTypes.JSON, defaultValue: [] },
    is_generating: { type: BOOLEAN, defaultValue: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'knowledge_nodes',
    timestamps: false,
    indexes: [
        { name: 'idx_kn_graph', fields: ['graph_id'] },
        { name: 'idx_kn_topic', fields: ['topic_id'] },
        { name: 'idx_kn_post', fields: ['post_id'] },
        { name: 'idx_kn_lesson', fields: ['lesson_id'] }
    ]
});

const UserNodeProgress = sequelize.define('user_node_progress', {
    progress_id: { type: STRING(36), primaryKey: true },
    user_id: { type: STRING(36), allowNull: false },
    node_id: { type: STRING(36), allowNull: false },
    graph_id: { type: STRING(36), allowNull: false },
    status: { type: STRING(20), defaultValue: 'locked' },
    score: { type: FLOAT, allowNull: true },
    completed_at: { type: DataTypes.DATE(3), allowNull: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'user_node_progress',
    timestamps: false,
    indexes: [
        { unique: true, name: 'idx_unp_user_node', fields: ['user_id', 'node_id'] },
        { name: 'idx_unp_graph', fields: ['graph_id'] },
        { name: 'idx_unp_user_graph', fields: ['user_id', 'graph_id'] }
    ]
});

const UserLessonHistory = sequelize.define('user_lesson_history', {
    history_id: { type: STRING(36), primaryKey: true },
    user_id: { type: STRING(36), allowNull: false },
    post_id: { type: STRING(36), allowNull: false },
    node_id: { type: STRING(36), allowNull: true },
    graph_id: { type: STRING(36), allowNull: true },
    action: { type: STRING(20), allowNull: false, defaultValue: 'dismissed' },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'user_lesson_history',
    timestamps: false,
    indexes: [
        { name: 'idx_ulh_user', fields: ['user_id'] },
        { name: 'idx_ulh_user_post', fields: ['user_id', 'post_id'] },
        { name: 'idx_ulh_user_action', fields: ['user_id', 'action'] }
    ]
});

const SubjectPrerequisites = sequelize.define('subject_prerequisites', {
    prereq_id: { type: STRING(36), primaryKey: true },
    subject_id: { type: STRING(36), allowNull: false },
    prerequisite_id: { type: STRING(36), allowNull: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'subject_prerequisites',
    timestamps: false,
    indexes: [
        { unique: true, name: 'idx_sp_unique', fields: ['subject_id', 'prerequisite_id'] },
        { name: 'idx_sp_subject', fields: ['subject_id'] },
        { name: 'idx_sp_prereq', fields: ['prerequisite_id'] }
    ]
});

export { KnowledgeGraphs, KnowledgeNodes, SubjectPrerequisites, UserNodeProgress, UserLessonHistory };
