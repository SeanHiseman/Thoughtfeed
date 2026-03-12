import api from '../api';
import React, { createContext, useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

export const AuthContext = createContext();

export const PublicAuthProvider = ({ children }) => {
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [user, setUser] = useState(null);
    const [viewer, setViewer] = useState(null);
    const [isLoading, setIsLoading] = useState(true);

    const contextValue = useMemo(() => {
        return { isAuthenticated, user, viewer, isLoading };
    }, [isAuthenticated, user, viewer, isLoading]);

    useEffect(() => {
        const checkAuthentication = async () => {
            console.log('[AUTH] checkAuthentication called');
            try {
                const response = await api.get('/check_authentication');
                console.log('[AUTH] check_authentication response:', response.status, JSON.stringify(response.data).substring(0, 200));
                const { authenticated, feeds, user, currentFeed } = response.data;
                if (authenticated && user) {
                    console.log('[AUTH] Authenticated as user:', user?.user_id);
                    setIsAuthenticated(true);
                    setUser(user);
                    if (feeds && currentFeed) {
                        const selectedFeed = feeds.find(feed => feed?.feed_id === currentFeed);
                        if (selectedFeed && (!viewer || viewer?.feed_id !== selectedFeed?.feed_id)) {
                            setViewer(selectedFeed);
                        }
                    }
                } else {
                    console.log('[AUTH] Not authenticated. authenticated:', authenticated, 'user:', !!user);
                    setIsAuthenticated(false);
                    setUser(null);
                    setViewer(null);
                }
            } catch (error) {
                console.error('[AUTH] check_authentication error:', error.response?.status, error.response?.data, error.message);
                setIsAuthenticated(false);
                setUser(null);
                setViewer(null);
            } finally {
                setIsLoading(false);
            }
        };
        checkAuthentication();
    }, []);

    return (
        <AuthContext.Provider value={contextValue}>
            {!isLoading && children}
        </AuthContext.Provider>
    );
};

export const ProtectedRoute = ({ children }) => {
    const { isAuthenticated, isLoading } = React.useContext(AuthContext);
    const navigate = useNavigate();
    
    useEffect(() => {
        if (!isLoading && !isAuthenticated) {
            navigate('/login', { 
                state: { from: window.location.pathname },
                replace: true 
            });
        }
    }, [isAuthenticated, isLoading, navigate]);
    
    if (isLoading) return <div>Loading...</div>;
    if (!isAuthenticated) return null;

    return children;
};