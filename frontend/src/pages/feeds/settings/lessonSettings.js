import api from '../../../api';
import MembershipModal from '../../../components/modals/membershipModal';
import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';

const DEFAULT_LESSON_SETTINGS = { addToSubject: true, difficulty: 'intermediate', includeQuiz: true, includeVideo: true, includeVisuals: true, includeWritten: true };

const DIFFICULTY_OPTIONS = [
    { value: 'simple', label: 'Simple' },
    { value: 'intermediate', label: 'Intermediate' },
    { value: 'advanced', label: 'Advanced' },
];

const getLessonSettings = () => {
    try {
        const user = JSON.parse(localStorage.getItem('user'));
        return { ...DEFAULT_LESSON_SETTINGS, ...(user?.lesson_settings || {}) };
    } catch { return DEFAULT_LESSON_SETTINGS; }
};

const LessonSettings = () => {
    const { user } = useOutletContext();
    const hasMembership = user?.has_membership;
    const [lessonSettings, setLessonSettings] = useState(getLessonSettings);
    const [message, setMessage] = useState('');
    const [showMembershipModal, setShowMembershipModal] = useState(false);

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
            setMessage('');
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
                        <label>Difficulty</label>
                        <div className="learn-difficulty-options">
                            {DIFFICULTY_OPTIONS.map(opt => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    className={`learn-difficulty-btn ${(lessonSettings.difficulty || 'intermediate') === opt.value ? 'active' : ''}`}
                                    onClick={() => updateSetting('difficulty', opt.value)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>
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
                    <div className="learn-setting-row">
                        <label>Charts &amp; diagrams</label>
                        <button
                            type="button"
                            className={`learn-toggle ${hasMembership && lessonSettings.includeVisuals ? 'active' : ''}`}
                            onClick={() => {
                                if (!hasMembership) { setShowMembershipModal(true); return; }
                                updateSetting('includeVisuals', !lessonSettings.includeVisuals);
                            }}
                        >
                            {hasMembership && lessonSettings.includeVisuals ? 'On' : 'Off'}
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
            <MembershipModal
                isOpen={showMembershipModal}
                onClose={() => setShowMembershipModal(false)}
                message="Charts, diagrams, and interactive plots in lessons are a membership feature."
            />
        </div>
    );
};

export default LessonSettings;
