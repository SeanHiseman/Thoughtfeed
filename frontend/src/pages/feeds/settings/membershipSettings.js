import api from '../../../api';
import { AuthContext } from '../../../components/authContext';
import ConfirmModal from '../../../components/modals/confirmModal';
import { useContext, useEffect, useState } from 'react';
import { BookMarked, Check, Crown, FileText, Headphones, ImagePlus, Languages, Layers, MessageSquare, Palette, Paperclip } from 'lucide-react';
import { useOutletContext } from 'react-router-dom';
import '../../../css/membership.css';

const FEATURES = [
    { icon: <MessageSquare className="feature-icon" />, text: 'Chat with the lesson to resolve misunderstandings' },
    { icon: <ImagePlus className="feature-icon" />, text: 'Upload images of your working to lessons' },
    { icon: <Headphones className="feature-icon" />, text: 'Audio narration for every lesson' },
    { icon: <Layers className="feature-icon" />, text: 'Flashcard decks for every lesson' },
    { icon: <Languages className="feature-icon" />, text: 'Conversations for language learning' },
    { icon: <Paperclip className="feature-icon" />, text: 'Attach extra materials when creating lessons and subjects' },
    { icon: <Palette className="feature-icon" />, text: 'Custom colour themes' },
    { icon: <FileText className="feature-icon" />, text: 'Answer longer written questions' },
    { icon: <BookMarked className="feature-icon" />, text: 'Follow unlimited subjects' },
];

const MembershipSettings = () => {
    const [errorMessage, setErrorMessage] = useState('');
    const [loading, setLoading] = useState(false);
    const [selectedPlan, setSelectedPlan] = useState('monthly');
    const [showConfirm, setShowConfirm] = useState(false);
    const [subscriptionStatus, setSubscriptionStatus] = useState(null);
    const [successMessage, setSuccessMessage] = useState('');
    const { isAuthenticated } = useContext(AuthContext);
    const { user } = useOutletContext();

    useEffect(() => {
        document.title = 'Membership';
        if (user?.has_membership) fetchSubscriptionStatus();
        const params = new URLSearchParams(window.location.search);
        if (params.get('success') === 'true') {
            setSuccessMessage('Payment successful! Your membership is now active.');
        } else if (params.get('canceled') === 'true') {
            setErrorMessage('Payment was cancelled. You can try again anytime.');
        }
    }, [user]);

    const fetchSubscriptionStatus = async () => {
        if (!isAuthenticated) return;
        try {
            const response = await api.get('/subscription_status');
            setSubscriptionStatus(response.data);
        } catch (err) {
            setErrorMessage(err.response?.data?.message || 'Error fetching subscription status');
        }
    };

    const handleSubscribe = async (planType) => {
        if (!isAuthenticated) return;
        setLoading(true);
        setErrorMessage('');
        setSuccessMessage('');
        try {
            const response = await api.post('/create_checkout_session', { planType, userId: user?.user_id });
            if (response.data.url) {
                window.location.href = response.data.url;
            } else {
                setErrorMessage(response.data?.error || 'Failed to initiate payment. Please try again.');
            }
        } catch (err) {
            if (err.request && !err.response) {
                setErrorMessage('Network error. Please check your connection and try again.');
            } else {
                setErrorMessage(err.response?.data?.error || 'Failed to initiate payment. Please try again.');
            }
        } finally {
            setLoading(false);
        }
    };

    const proceedCancel = async () => {
        if (!isAuthenticated) return;
        setShowConfirm(false);
        setLoading(true);
        setErrorMessage('');
        try {
            const response = await api.post('/cancel_subscription', {});
            setSuccessMessage(response.data?.message || 'Subscription cancelled successfully.');
            fetchSubscriptionStatus();
        } catch (err) {
            if (err.request && !err.response) {
                setErrorMessage('Network error. Please try again.');
            } else {
                setErrorMessage(err.response?.data?.error || 'Failed to cancel membership. Please contact support.');
            }
        } finally {
            setLoading(false);
        }
    };

    if (user?.has_membership) {
        return (
            <div className="membership-container">
                <div className="membership-card">
                    <div className="crown-icon">
                        <Crown />
                    </div>
                    <h1 className="welcome-title">You have membership</h1>
                    <div className="status-card">
                        <p className="status-text">All premium features are unlocked</p>
                        {subscriptionStatus?.expires_at && (
                            <p className="expiry-text">
                                Expires: {new Date(subscriptionStatus.expires_at).toLocaleDateString()}
                            </p>
                        )}
                        {subscriptionStatus?.subscription?.cancel_at_period_end && (
                            <p className="cancel-notice">Your subscription will cancel at the end of the billing period</p>
                        )}
                    </div>
                    <div className="member-features-list">
                        {FEATURES.map((f, i) => (
                            <div key={i} className="member-feature-row">
                                <Check className="member-feature-check" />
                                <span>{f.text}</span>
                            </div>
                        ))}
                    </div>
                    <div className="action-buttons">
                        {!subscriptionStatus?.subscription?.cancel_at_period_end && (
                            <button onClick={() => setShowConfirm(true)} disabled={loading} className="cancel-button">
                                {loading ? 'Processing...' : 'Cancel Membership'}
                            </button>
                        )}
                    </div>
                    {errorMessage && <div className="error-message">{errorMessage}</div>}
                    {successMessage && <div className="success-message">{successMessage}</div>}
                </div>
                <ConfirmModal
                    isOpen={showConfirm}
                    onConfirm={proceedCancel}
                    onCancel={() => setShowConfirm(false)}
                    title="Cancel Membership?"
                    message="Are you sure you want to cancel your membership? You will lose access to all premium features."
                />
            </div>
        );
    }

    return (
        <div className="membership-container">
            <div className="header-section">
                <p className="main-title">Thoughtfeed Membership</p>
                <p className="main-subtitle">Unlock the full learning experience</p>
            </div>
            <div className="features-grid">
                {FEATURES.map((feature, i) => (
                    <div key={i} className="feature-card">
                        <div className="feature-content">
                            {feature.icon}
                            <p className="feature-text">{feature.text}</p>
                        </div>
                    </div>
                ))}
            </div>
            <div className="plans-container">
                <div className={`plan-card monthly-plan ${selectedPlan === 'monthly' ? 'selected' : ''}`}>
                    <div className="plan-content">
                        <h3 className="plan-title">Monthly</h3>
                        <div className="plan-price">
                            <span className="price-amount">£9</span>
                            <span className="price-period">/month</span>
                        </div>
                        <p className="plan-description">Full access, cancel anytime</p>
                        <button
                            onClick={() => { setSelectedPlan('monthly'); handleSubscribe('monthly'); }}
                            disabled={loading}
                            className="plan-button monthly-button"
                        >
                            {loading && selectedPlan === 'monthly' ? 'Processing...' : 'Get Monthly'}
                        </button>
                    </div>
                </div>
                <div className={`plan-card yearly-plan ${selectedPlan === 'yearly' ? 'selected' : ''}`}>
                    <div className="save-badge">Save 20%</div>
                    <div className="plan-content">
                        <h3 className="plan-title">Yearly</h3>
                        <div className="plan-price">
                            <span className="price-amount">£90</span>
                            <span className="price-period">/year</span>
                        </div>
                        <p className="plan-description">Best value</p>
                        <button
                            onClick={() => { setSelectedPlan('yearly'); handleSubscribe('yearly'); }}
                            disabled={loading}
                            className="plan-button yearly-button"
                        >
                            {loading && selectedPlan === 'yearly' ? 'Processing...' : 'Get Yearly'}
                        </button>
                    </div>
                </div>
            </div>
            <div className="trust-indicators">
                <div className="trust-item">
                    <Check className="trust-icon" />
                    <span>Secure payment via Stripe</span>
                </div>
                <div className="trust-item">
                    <Check className="trust-icon" />
                    <span>Cancel anytime</span>
                </div>
            </div>
            {errorMessage && <div className="error-toast">{errorMessage}</div>}
            {successMessage && <div className="success-toast">{successMessage}</div>}
        </div>
    );
};

export default MembershipSettings;
