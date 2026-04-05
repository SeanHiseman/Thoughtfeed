import api from '../api';
import { AuthContext } from '../components/authContext';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import SwipeableAside from '../components/swipeableAside';
import { useContext, useEffect, useState } from 'react';

const calcProgress = (totalXp, xpForLevel, xpForNextLevel) => {
    const span = xpForNextLevel - xpForLevel;
    if (span <= 0) return 100;
    return Math.min(100, Math.round(((totalXp - xpForLevel) / span) * 100));
};

const ProgressPage = () => {
    const { username } = useParams();
    useContext(AuthContext);
    const { rightClasses, closeDrawers, mobileOpen } = useOutletContext();

    const computedRightClasses = [rightClasses, mobileOpen === 'right' ? 'open' : ''].filter(Boolean).join(' ');

    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const isOwnProfile = !username;

    useEffect(() => {
        setLoading(true);
        setError(null);
        setStats(null);
        const endpoint = isOwnProfile ? '/my_xp_stats' : `/xp_stats/${username}`;
        api.get(endpoint)
            .then(res => {
                if (res.data?.success) {
                    setStats(res.data);
                } else {
                    setError(res.data?.message || 'Could not load progress.');
                }
            })
            .catch(err => {
                setError(err?.response?.data?.message || err?.message || 'Could not load progress.');
            })
            .finally(() => setLoading(false));
    }, [username]);

    const renderContent = () => {
        if (loading) return <p className="faded-text small-text">Loading...</p>;
        if (error) return <p className="faded-text small-text">{error}</p>;
        if (!stats) return <p className="faded-text small-text">No data.</p>;

        const { totalXp, level, xpForLevel, xpForNextLevel, subjects } = stats;
        const progressPct = calcProgress(totalXp, xpForLevel, xpForNextLevel);
        const xpIntoLevel = totalXp - xpForLevel;
        const xpNeeded = xpForNextLevel - xpForLevel;

        return (
            <div className="progress-page">
                <div className="progress-header">
                    <h2 className="large-text bold">{isOwnProfile ? 'Your Progress' : `${username}'s Progress`}</h2>
                </div>
                <div className="progress-level-card">
                    <div className="progress-level-badge large">
                        <span className="progress-level-number">{level}</span>
                    </div>
                    <div className="progress-level-info">
                        <p className="bold">Level {level}</p>
                        <p className="small-text faded-text">{totalXp.toLocaleString()} total XP</p>
                        <div className="progress-xp-bar-wrap">
                            <div className="progress-xp-bar">
                                <div className="progress-xp-fill" style={{ width: `${progressPct}%` }} />
                            </div>
                            <p className="tiny-text faded-text">{xpIntoLevel.toLocaleString()} / {xpNeeded.toLocaleString()} XP to Level {level + 1}</p>
                        </div>
                    </div>
                </div>
                {subjects && subjects.length > 0 ? (
                    <div className="progress-subjects">
                        <h3 className="medium-text bold">Progress by Subject</h3>
                        <div className="progress-subject-list">
                            {subjects.map(s => (
                                <div key={s.feed_id} className="progress-subject-row">
                                    <Link to={`/s/${s.feed_name}/Main`} className="progress-subject-meta">
                                        <img
                                            className="progress-subject-photo"
                                            src={s.feed_photo || '/media/site_images/blank-profile.png'}
                                            onError={e => e.currentTarget.src = '/media/site_images/blank-profile.png'}
                                            alt={s.feed_name}
                                        />
                                        <span className="progress-subject-name">{s.feed_name}</span>
                                    </Link>
                                    <div className="progress-subject-xp">
                                        <span className="progress-xp-value bold">{s.xp.toLocaleString()}</span>
                                        <span className="faded-text small-text"> XP</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ) : (
                    <p className="faded-text small-text">
                        {isOwnProfile ? 'Complete lessons to start earning XP.' : 'No XP earned yet.'}
                    </p>
                )}
            </div>
        );
    };

    return (
        <><div className="standard-container">
            <div className="channel-feed">
                {renderContent()}
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === 'right'} onClose={closeDrawers}>
                <div className="channel-name-section">
                    <div className="channel-name">
                        <p className="large-text bold">Progress</p>
                    </div>
                </div>
            </SwipeableAside>
        </div></>
    );
};

export default ProgressPage;
