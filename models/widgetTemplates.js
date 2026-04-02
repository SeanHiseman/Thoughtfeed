import { DataTypes, STRING } from 'sequelize';
import sequelize from '../databaseSetup.js';

const WidgetTemplates = sequelize.define('widget_templates', {
    category: { type: STRING(30), allowNull: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    is_active: { type: DataTypes.BOOLEAN, defaultValue: true },
    template_data: { type: DataTypes.JSON, allowNull: false },
    template_id: { type: STRING(36), primaryKey: true },
    title: { type: STRING(200), allowNull: false },
    widget_type: { type: STRING(30), allowNull: false }
}, {
    tableName: 'widget_templates',
    timestamps: false,
    indexes: [
        { name: 'idx_wt_category_type', fields: ['category', 'widget_type'] }
    ]
});

export { WidgetTemplates };
