import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { useEffect } from 'react'
import './App.css'
import { AUTH_CHANGED_EVENT } from './api'
import { adoptGuestOrders } from './guestOrders'
import { startRealtime } from './realtime'
import MenuPage from './pages/MenuPage'
import SkillsPage from './pages/SkillsPage'
import SentProposalsPage from './pages/SentProposalsPage'
import ProjectsPage from './pages/ProjectsPage'
import FunPage from './pages/FunPage'
import LeaderboardPage from './pages/LeaderboardPage'
import BalancePage from './pages/BalancePage'
import HolesPage from './pages/HolesPage'
import SniperPage from './pages/SniperPage'
import TightropePage from './pages/TightropePage'
import ProfilePage from './pages/ProfilePage'
import SocialPage from './pages/SocialPage'
import SocialNewChatPage from './pages/SocialNewChatPage'
import SocialChatPage from './pages/SocialChatPage'
import GamePage from './pages/GamePage'
import DataPanelPage from './pages/DataPanelPage'
import AdminLayout from './pages/AdminLayout'
import OrdersPage from './pages/OrdersPage'
import AccountingPage from './pages/AccountingPage'
import AdminExpensesPage from './pages/AdminExpensesPage'
import AdminXpPage from './pages/AdminXpPage'
import AdminMissionsPage from './pages/AdminMissionsPage'
import QrPage from './pages/QrPage'
import AdminMenuPage from './pages/AdminMenuPage'
import RecommendationsPage from './pages/RecommendationsPage'
import AdminInventoryPage from './pages/AdminInventoryPage'
import AdminReportsPage from './pages/AdminReportsPage'
import AdminStaffPage from './pages/AdminStaffPage'
import AdminEmailsPage from './pages/AdminEmailsPage'
import AdminSkillsPage from './pages/AdminSkillsPage'
import AdminProjectsPage from './pages/AdminProjectsPage'
import AdminInvitesPage from './pages/AdminInvitesPage'
import AdminCampaignsPage from './pages/AdminCampaignsPage'
import AdminAccessPage from './pages/AdminAccessPage'
import PrivacyPage from './pages/PrivacyPage'
import UpdateBanner from './components/UpdateBanner'
import WinterTheme from './components/WinterTheme'

/** Old links to Doz's own page land on the game page (2026-11-25), where every two-player game now is. */
function DozRedirect() {
  const { peerId = '' } = useParams()
  return <Navigate to={`/play/${peerId}/doz`} replace />
}

/** A game page per person: moving to another person's games starts it afresh; another game with them does not. */
function KeyedGame() {
  const { peerId = '' } = useParams()
  return <GamePage key={peerId} />
}

/** Each chat is its own page: moving from one chat to another starts it afresh (from that chat's snapshot). */
function KeyedChat() {
  const { peerId = '' } = useParams()
  return <SocialChatPage key={peerId} />
}

export default function App() {
  useEffect(() => startRealtime(), [])
  // Orders placed as a guest on this device move to the account as soon as someone is signed in.
  useEffect(() => {
    adoptGuestOrders()
    window.addEventListener(AUTH_CHANGED_EVENT, adoptGuestOrders)
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, adoptGuestOrders)
  }, [])
  return (
    <HashRouter>
      <UpdateBanner />
      <WinterTheme />
      <Routes>
        <Route path="/" element={<MenuPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/skills" element={<SkillsPage />} />
        <Route path="/skills/proposals" element={<SentProposalsPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/fun" element={<FunPage />} />
        <Route path="/fun/balance" element={<BalancePage />} />
        <Route path="/fun/tightrope" element={<TightropePage />} />
        <Route path="/fun/holes" element={<HolesPage />} />
        <Route path="/fun/sniper" element={<SniperPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/fun/doz/:peerId" element={<DozRedirect />} />
        <Route path="/social" element={<SocialPage />} />
        <Route path="/social/new" element={<SocialNewChatPage />} />
        <Route path="/social/:peerId" element={<KeyedChat />} />
        <Route path="/play/:peerId/:kind" element={<KeyedGame />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        {/* The members' panel: its own page and sign-in, apart from the staff panel (2026-11-27). */}
        <Route path="/panel" element={<DataPanelPage />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<OrdersPage />} />
          <Route path="accounting" element={<AccountingPage />} />
          <Route path="expenses" element={<AdminExpensesPage />} />
          <Route path="xp" element={<AdminXpPage />} />
          <Route path="missions" element={<AdminMissionsPage />} />
          <Route path="menu" element={<AdminMenuPage />} />
          <Route path="recommendations" element={<RecommendationsPage />} />
          <Route path="inventory" element={<AdminInventoryPage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route path="staff" element={<AdminStaffPage />} />
          <Route path="emails" element={<AdminEmailsPage />} />
          <Route path="skills" element={<AdminSkillsPage />} />
          <Route path="projects" element={<AdminProjectsPage />} />
          <Route path="invites" element={<AdminInvitesPage />} />
          <Route path="campaigns" element={<AdminCampaignsPage />} />
          <Route path="access" element={<AdminAccessPage />} />
          <Route path="qr" element={<QrPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
