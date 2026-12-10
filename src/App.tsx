import React, { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { LandingPage } from './pages/LandingPage';
import { BrowsePage } from './pages/BrowsePage';
import { SkillsPage } from './pages/SkillsPage';
import { ResourcesPage } from './pages/ResourcesPage';
import { ListingDetailPage } from './pages/ListingDetailPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExchangesPage } from './pages/ExchangesPage';
import { MessagesPage } from './pages/MessagesPage';
import { PostListingPage } from './pages/PostListingPage';
import { AuthPage } from './pages/AuthPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { HandoverPage } from './pages/HandoverPage';
import { SosFeedPage } from './pages/SosFeedPage';
import { SosSprintPage } from './pages/SosSprintPage';
import { WalletPage } from './pages/WalletPage';
import { CalendarPage } from './pages/CalendarPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { DisputesPage } from './pages/DisputesPage';
import { ImpactPage } from './pages/ImpactPage';
import { AdminPage } from './pages/AdminPage';

function AppRoutes() {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname]);

  return (
    <div key={location.pathname} className="page-transition">
      <Routes location={location}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/browse" element={<BrowsePage />} />
        <Route path="/skills" element={<SkillsPage />} />
        <Route path="/resources" element={<ResourcesPage />} />
        <Route path="/listings/:id" element={<ListingDetailPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/exchanges" element={<ExchangesPage />} />
        <Route path="/handover/verify" element={<HandoverPage />} />
        <Route path="/handover/:requestId" element={<HandoverPage />} />
        <Route path="/sos" element={<SosFeedPage />} />
        <Route path="/sos/:id" element={<SosSprintPage />} />
        <Route path="/wallet" element={<WalletPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/disputes" element={<DisputesPage />} />
        <Route path="/impact" element={<ImpactPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/post" element={<PostListingPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
            <Navbar />
            <main style={{ flex: 1 }}>
              <AppRoutes />
            </main>
            <Footer />
          </div>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
