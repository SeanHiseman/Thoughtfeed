import api from '../../../api';
import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';

const DEFAULT_LESSON_SETTINGS = { addToSubject: true, includeQuiz: true, includeVideo: true, includeWritten: true };

const getLessonSettings = () => {
    try {
        const user = JSON.parse(localStorage.getItem('user'));
        return { ...DEFAULT_LESSON_SETTINGS, ...(user?.lesson_settings || {}) };
    } catch { return DEFAULT_LESSON_SETTINGS; }
};

const LessonSettings = () => {
    const { user } = useOutletContext();
    const [lessonSettings, setLessonSettings] = useState(getLessonSettings);
    const [message, setMessage] = useState('');

    const updateSetting = async (key, value) => {
        const updated = { ...lessonSettings, [key]: value };
        setLessonSettings(updated);
        try {
            const stored = JSON.parse(localStorage.getItem('user')) || {};
            stored.lesson_settings = updated;
            localStorage.setItem('user', JSON.stringify(stored));
        } catch {}
        try {
            await api.post('/change_lesson_settings', { lessonSettings: updated });
            setMessage('Settings saved');
            setTimeout(() => setMessage(''), 3000);
        } catch {
            setMessage('Failed to save settings');
            setTimeout(() => setMessage(''), 3000);
        }
    };

    document.title = 'Lesson Settings';
    return (
        <div className="feed-settings">
            <div className="display-area">
                <p className="large-text">Lesson settings</p>
                <p className="medium-text faded-text">Choose what to include when creating lessons.</p>
                <div className="learn-content-types">
                    <div className="learn-setting-row">
                        <label>Quiz questions</label>
                        <button
                            type="button"
                            className={`learn-toggle ${lessonSettings.includeQuiz ? 'active' : ''}`}
                            onClick={() => updateSetting('includeQuiz', !lessonSettings.includeQuiz)}
                        >
                            {lessonSettings.includeQuiz ? 'On' : 'Off'}
                        </button>
                    </div>
                    <div className="learn-setting-row">
                        <label>Written answers</label>
                        <button
                            type="button"
                            className={`learn-toggle ${lessonSettings.includeWritten ? 'active' : ''}`}
                            onClick={() => updateSetting('includeWritten', !lessonSettings.includeWritten)}
                        >
                            {lessonSettings.includeWritten ? 'On' : 'Off'}
                        </button>
                    </div>
                    <div className="learn-setting-row">
                        <label>YouTube videos</label>
                        <button
                            type="button"
                            className={`learn-toggle ${(lessonSettings.includeVideo ?? true) ? 'active' : ''}`}
                            onClick={() => updateSetting('includeVideo', !(lessonSettings.includeVideo ?? true))}
                        >
                            {(lessonSettings.includeVideo ?? true) ? 'On' : 'Off'}
                        </button>
                    </div>
                    <div className="learn-setting-row learn-setting-divider">
                        <label>Public lessons</label>
                        <button
                            type="button"
                            className={`learn-toggle ${(lessonSettings.addToSubject ?? true) ? 'active' : ''}`}
                            onClick={() => updateSetting('addToSubject', !(lessonSettings.addToSubject ?? true))}
                        >
                            {(lessonSettings.addToSubject ?? true) ? 'On' : 'Off'}
                        </button>
                    </div>
                </div>
                {message && (
                    <p style={{ color: message.startsWith('Failed') ? 'var(--color-error)' : 'var(--color-success)' }}>
                        {message}
                    </p>
                )}
            </div>
        </div>
    );
};

export default LessonSettings;
