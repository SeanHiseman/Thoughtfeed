import { BOOLEAN, DataTypes, FLOAT, INTEGER, STRING, TEXT } from 'sequelize';
import sequelize from '../databaseSetup.js';

const Concepts = sequelize.define('concepts', {
    concept_id: { type: STRING(36), primaryKey: true },
    name: { type: STRING(200), allowNull: false },
    slug: { type: STRING(200), allowNull: false },
    channel_id: { type: STRING(36), allowNull: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'concepts',
    timestamps: false,
    indexes: [
        { unique: true, name: 'idx_concept_slug_channel', fields: ['slug', 'channel_id'] },
        { name: 'idx_concept_channel', fields: ['channel_id'] }
    ]
});

const LessonConcepts = sequelize.define('lesson_concepts', {
    id: { type: STRING(36), primaryKey: true },
    post_id: { type: STRING(36), allowNull: false },
    concept_id: { type: STRING(36), allowNull: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'lesson_concepts',
    timestamps: false,
    indexes: [
        { unique: true, name: 'idx_lc_post_concept', fields: ['post_id', 'concept_id'] },
        { name: 'idx_lc_concept', fields: ['concept_id'] }
    ]
});

const UserConceptMastery = sequelize.define('user_concept_mastery', {
    mastery_id: { type: STRING(36), primaryKey: true },
    user_id: { type: STRING(36), allowNull: false },
    concept_id: { type: STRING(36), allowNull: false },
    mastery: { type: FLOAT, allowNull: false, defaultValue: 0 },
    attempts: { type: INTEGER, defaultValue: 0 },
    last_tested_at: { type: DataTypes.DATE(3), allowNull: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'user_concept_mastery',
    timestamps: false,
    indexes: [
        { unique: true, name: 'idx_ucm_user_concept', fields: ['user_id', 'concept_id'] },
        { name: 'idx_ucm_user', fields: ['user_id'] }
    ]
});

const LessonScores = sequelize.define('lesson_scores', {
    score_id: { type: STRING(36), primaryKey: true },
    post_id: { type: STRING(36), allowNull: false },
    user_id: { type: STRING(36), allowNull: false },
    score: { type: INTEGER, allowNull: false },
    total: { type: INTEGER, allowNull: false },
    completed_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'lesson_scores',
    timestamps: false,
    indexes: [
        { unique: true, name: 'idx_ls_post_user', fields: ['post_id', 'user_id'] }
    ]
});

export { Concepts, LessonConcepts, UserConceptMastery, LessonScores };
