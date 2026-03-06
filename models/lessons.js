import { DataTypes, INTEGER, STRING } from 'sequelize';
import sequelize from '../databaseSetup.js';

const Lessons = sequelize.define('lessons', {
    lesson_id: { type: STRING(36), primaryKey: true },
    topic_id: { type: STRING(36), allowNull: false },
    title: { type: STRING(200), allowNull: false },
    lesson_content: { type: DataTypes.JSON, allowNull: false },
    view_count: { type: INTEGER, defaultValue: 0 },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'lessons',
    timestamps: false,
    indexes: [
        { name: 'idx_lesson_topic', fields: ['topic_id'] }
    ]
});

export { Lessons };
