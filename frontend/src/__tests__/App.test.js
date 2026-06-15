import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('axios');
jest.mock('socket.io-client');
jest.mock('mermaid', () => ({ initialize: jest.fn(), render: jest.fn() }));
jest.mock('katex', () => ({ renderToString: jest.fn(() => '') }));

import Login from '../pages/site_entrance/login';
import Join from '../pages/site_entrance/join';
import ForgotPassword from '../pages/site_entrance/forgotPassword';
import ResetPassword from '../pages/site_entrance/resetPassword';
import EmailVerification from '../pages/site_entrance/verification';
import WelcomeHome from '../pages/welcome/welcomeHome';
import Licenses from '../pages/welcome/licenses';
import Security from '../pages/welcome/security';
import Tos from '../pages/welcome/tos';
import NotFound from '../notFound';
import { renderWithProviders } from './testUtils';

const TestWrapper = ({ children, route = '/' }) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        {children}
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('Login page', () => {
  test('renders without crashing', () => {
    const { container } = render(
      <TestWrapper>
        <Login />
      </TestWrapper>
    );
    expect(container).toBeTruthy();
  });
});

describe('Join page', () => {
  test('renders without crashing', () => {
    const { container } = render(
      <TestWrapper>
        <Join />
      </TestWrapper>
    );
    expect(container).toBeTruthy();
  });
});

describe('ForgotPassword page', () => {
  test('renders without crashing', () => {
    const { container } = render(
      <TestWrapper>
        <ForgotPassword />
      </TestWrapper>
    );
    expect(container).toBeTruthy();
  });
});

describe('ResetPassword page', () => {
  test('renders without crashing', () => {
    const { container } = render(
      <TestWrapper>
        <ResetPassword />
      </TestWrapper>
    );
    expect(container).toBeTruthy();
  });
});

describe('EmailVerification page', () => {
  test('renders without crashing', () => {
    const { container } = render(
      <TestWrapper>
        <EmailVerification />
      </TestWrapper>
    );
    expect(container).toBeTruthy();
  });
});

describe('NotFound page', () => {
  test('renders without crashing', () => {
    const { container } = render(
      <TestWrapper>
        <NotFound />
      </TestWrapper>
    );
    expect(container).toBeTruthy();
  });
});

describe('Tos page', () => {
  test('renders terms of service heading', () => {
    render(
      <TestWrapper>
        <Tos />
      </TestWrapper>
    );
    expect(screen.getByText('Terms of Service')).toBeInTheDocument();
  });
});

describe('Security page', () => {
  test('renders security heading', () => {
    render(
      <TestWrapper>
        <Security />
      </TestWrapper>
    );
    expect(screen.getByText('Security')).toBeInTheDocument();
  });
});

describe('Licenses page', () => {
  test('renders licenses heading', () => {
    render(
      <TestWrapper>
        <Licenses />
      </TestWrapper>
    );
    expect(screen.getByText('Licenses')).toBeInTheDocument();
  });
});
