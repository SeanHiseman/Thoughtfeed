import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../components/authContext';
import { SocketContext } from '../socketProvider';
import { ThemeProvider as CustomThemeProvider } from '../themeProvider';

const mockSocket = {
  on: jest.fn(),
  emit: jest.fn(),
  off: jest.fn(),
  disconnect: jest.fn(),
  connected: false
};

const mockAuthValue = {
  isAuthenticated: false,
  isLoading: false,
  user: null,
  viewer: null,
  setUser: jest.fn()
};

const mockAuthenticatedValue = {
  isAuthenticated: true,
  isLoading: false,
  user: {
    user_id: 'test-user-id',
    feed_name: 'testuser',
    email: 'test@test.com',
    viewer_id: 'test-feed-id',
    has_membership: false,
    has_onboarded: true,
    theme: null
  },
  viewer: {
    feed_id: 'test-feed-id',
    feed_name: 'testuser'
  },
  setUser: jest.fn()
};

export function renderWithProviders(ui, {
  initialRoute = '/',
  authenticated = false,
  authOverrides = {}
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });

  const authValue = authenticated
    ? { ...mockAuthenticatedValue, ...authOverrides }
    : { ...mockAuthValue, ...authOverrides };

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <SocketContext.Provider value={mockSocket}>
          <MemoryRouter initialEntries={[initialRoute]}>
            {ui}
          </MemoryRouter>
        </SocketContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

export { mockSocket, mockAuthValue, mockAuthenticatedValue };
