import { useEffect, useRef, useState } from 'react';

const XPToast = () => {
    const [toasts, setToasts] = useState([]);
    const nextId = useRef(0);

    useEffect(() => {
        const handler = (e) => {
            const amount = e.detail?.amount;
            if (!amount) return;
            const id = nextId.current++;
            setToasts(prev => [...prev, { id, amount }]);
            setTimeout(() => {
                setToasts(prev => prev.filter(t => t.id !== id));
            }, 2000);
        };
        window.addEventListener('xpEarned', handler);
        return () => window.removeEventListener('xpEarned', handler);
    }, []);

    if (!toasts.length) return null;

    return (
        <div className="xp-toast-container">
            {toasts.map(t => (
                <div key={t.id} className="xp-toast">
                    +{t.amount} XP
                </div>
            ))}
        </div>
    );
};

export default XPToast;
